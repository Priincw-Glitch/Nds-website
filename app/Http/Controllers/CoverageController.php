<?php

namespace App\Http\Controllers;

use App\Models\IndonesiaDistrict;
use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\ServiceCoverage;
use App\Models\VillageHamlet;
use App\Support\CoverageHierarchy;
use App\Support\VillageBoundary;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

class CoverageController extends Controller
{
    /**
     * Pengecekan cakupan jangkauan layanan NDS berbasis data wilayah terverifikasi
     * dan daftar dusun per desa.
     */
    public function check(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'location'      => 'required_without:location_code|nullable|string|min:2|max:100',
            'location_code' => 'nullable|digits:10',
            'service'       => 'nullable|string|max:100',
        ]);

        try {
            return $this->resolveCheck($validated);
        } catch (Throwable $error) {
            return $this->coverageFailure($error, 'coverage.check', [
                'location_code' => $validated['location_code'] ?? null,
            ]);
        }
    }

    /**
     * Inti pengecekan dipisah dari handler agar kegagalan database atau layanan
     * eksternal ditangani seragam, tanpa mengubah respons validasi (422).
     *
     * @param  array<string, mixed>  $validated
     */
    private function resolveCheck(array $validated): JsonResponse
    {
        $queryTerm = trim((string) ($validated['location'] ?? ''));
        $serviceTerm = trim((string) ($validated['service'] ?? ''));

        // 1. Jika pengunjung memilih desa dari autocomplete (membawa kode 10 digit),
        //    identifikasi desa secara presisi beserta seluruh data dusunnya.
        if (!empty($validated['location_code'])) {
            $village = IndonesiaVillage::with(['district.regency.province'])
                ->where('is_active', true)
                ->find($validated['location_code']);

            if (!$village) {
                return response()->json($this->unverifiedResult(
                    $queryTerm ?: 'Wilayah tidak dikenal',
                    $serviceTerm
                ));
            }

            return response()->json(
                $this->buildVillageCoverageResponse($village, $serviceTerm)
            );
        }

        // 2. Pencarian teks: prioritaskan area cakupan terverifikasi yang ada
        //    (menjaga kompatibilitas area lama tanpa village_code seperti SCBD/BSD).
        $coverageQuery = ServiceCoverage::active()
            ->with(['village.district.regency.province'])
            ->searchLocation($queryTerm);

        $matchedCoverage = null;
        if (!empty($serviceTerm)) {
            $matchedCoverage = (clone $coverageQuery)
                ->where(function ($q) use ($serviceTerm) {
                    $q->where('service_name', 'LIKE', "%{$serviceTerm}%")
                        ->orWhereNull('service_name')
                        ->orWhere('service_name', 'LIKE', '%Semua%');
                })
                ->first();
        }
        $matchedCoverage ??= $coverageQuery->first();

        if ($matchedCoverage) {
            if ($matchedCoverage->village && $matchedCoverage->village->is_active) {
                return response()->json(
                    $this->buildVillageCoverageResponse($matchedCoverage->village, $serviceTerm)
                );
            }

            return response()->json($this->formatResult($matchedCoverage, true));
        }

        // 3. Jika belum ada di service_coverages, cari desa di master wilayah
        //    agar pencarian nama desa langsung (mis. "Bakaran Batu") tetap
        //    menampilkan desa beserta dusunnya atau opsi disambiguasi.
        $escaped = $this->escapeLike($queryTerm);
        $villageBase = IndonesiaVillage::with(['district.regency.province'])
            ->where('is_active', true);

        $exactVillages = (clone $villageBase)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($queryTerm)])
            ->orderBy('name')
            ->limit(10)
            ->get();

        $villages = $exactVillages->isNotEmpty()
            ? $exactVillages
            : (clone $villageBase)
                ->where('name', 'like', $escaped . '%')
                ->orderBy('name')
                ->limit(10)
                ->get();

        if ($villages->count() === 1) {
            return response()->json(
                $this->buildVillageCoverageResponse($villages->first(), $serviceTerm)
            );
        }

        if ($villages->count() > 1) {
            $villageSummaryMap = $this->summarizeHamletsByVillage($villages->pluck('code'));

            return response()->json([
                'found' => false,
                'status' => 'ambiguous',
                'title' => 'Pilih Desa / Kelurahan',
                'service' => $serviceTerm ?: 'Layanan NDS',
                'message' => "Ditemukan {$villages->count()} desa/kelurahan bernama \"{$queryTerm}\". Pilih desa yang sesuai untuk melihat peta jangkauan dusun.",
                'matching_villages' => $villages->map(function (IndonesiaVillage $v) use ($villageSummaryMap) {
                    $summary = $villageSummaryMap[$v->code] ?? null;

                    return [
                        'code' => $v->code,
                        'name' => $v->name,
                        'type' => $v->type,
                        'district' => $v->district?->name,
                        'city' => $v->district?->regency?->name,
                        'province' => $v->district?->regency?->province?->name,
                        'hamlet_summary' => $summary,
                    ];
                })->values(),
                'hamlets' => [],
                'hamlet_summary' => null,
                'is_verified' => false,
            ]);
        }

        return response()->json($this->unverifiedResult($queryTerm, $serviceTerm));
    }

    /**
     * Endpoint read-only untuk memuat detail jangkauan dusun satu desa berdasarkan kode.
     */
    public function showVillage(Request $request, string $villageCode): JsonResponse
    {
        $village = IndonesiaVillage::with(['district.regency.province'])
            ->where('is_active', true)
            ->find($villageCode);

        if (!$village) {
            return response()->json(['message' => 'Desa/kelurahan tidak ditemukan.'], 404);
        }

        $serviceTerm = trim((string) $request->query('service', ''));

        return response()->json(
            $this->buildVillageCoverageResponse($village, $serviceTerm)
        );
    }

    /**
     * Batas administratif desa dari BIG untuk peta publik Cek Jangkauan.
     * Endpoint ini read-only dan tanpa data pribadi; hasilnya di-cache per desa
     * oleh VillageBoundary sehingga permintaan berulang tidak membebani layanan.
     */
    public function villageBoundary(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'village_code' => 'required|digits:10',
        ]);

        $village = IndonesiaVillage::where('is_active', true)->find($validated['village_code']);

        if (! $village) {
            return response()->json([
                'available' => false,
                'village_code' => $validated['village_code'],
                'message' => 'Desa/kelurahan tidak ditemukan pada data wilayah.',
            ], 404);
        }

        $result = VillageBoundary::forVillage($village);

        if ($result === null) {
            return response()->json([
                'available' => false,
                'village_code' => $village->code,
                'source' => VillageBoundary::SOURCE,
                'attribution' => VillageBoundary::ATTRIBUTION,
                'message' => 'Layanan batas wilayah BIG tidak merespons. Peta tetap dapat dipakai tanpa batas desa; coba lagi nanti.',
            ], 502);
        }

        return response()->json($result);
    }

    /**
     * Jangkauan satu wilayah administratif beserta polygon anaknya dari BIG.
     * Read-only: pengunjung tidak dapat mengubah status apa pun.
     */
    public function region(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'level' => 'required|in:province,regency,district,village',
            'code' => 'required|string|max:16',
        ]);

        $level = $validated['level'];
        $code = preg_replace('/\D+/', '', $validated['code']) ?? '';

        if (! CoverageHierarchy::codeMatchesLevel($level, $code)) {
            return response()->json(['message' => 'Kode wilayah tidak sesuai tingkat wilayah.'], 422);
        }

        try {
            $data = CoverageHierarchy::mapData($level, $code);
        } catch (Throwable $error) {
            return $this->coverageFailure($error, 'coverage.region', [
                'level' => $level,
                'region_code' => $code,
            ]);
        }

        if ($data === null) {
            return response()->json(['message' => 'Wilayah tidak ditemukan pada data wilayah NDS.'], 404);
        }

        return response()->json([
            ...$data,
            'found' => true,
            'read_only' => true,
        ]);
    }

    /**
     * Respons aman saat sumber data jangkauan gagal dibaca. Pengunjung menerima
     * pesan server (bukan pesan koneksi internet), sementara detail teknis hanya
     * masuk log dengan referensi singkat agar mudah ditelusuri.
     *
     * @param  array<string, mixed>  $context
     */
    private function coverageFailure(Throwable $error, string $endpoint, array $context = []): JsonResponse
    {
        $reference = strtoupper(bin2hex(random_bytes(4)));

        Log::error('Cek jangkauan gagal diproses.', [
            'reference' => $reference,
            'endpoint' => $endpoint,
            'exception' => $error::class,
            'message' => mb_substr($error->getMessage(), 0, 300),
        ]);

        return response()->json([
            'message' => 'Layanan cek jangkauan sedang tidak dapat diproses karena kendala pada server NDS. Silakan coba beberapa saat lagi.',
            'error_code' => 'coverage_unavailable',
            'reference' => $reference,
        ], 503);
    }

    /**
     * Cari pusat desa di OpenStreetMap/Nominatim untuk memusatkan peta publik.
     * Permintaan dilakukan dari server agar tidak melanggar CSP `connect-src`
     * di browser, sekaligus memberi User-Agent yang jelas sesuai kebijakan
     * Nominatim dan menyimpan hasilnya di cache. Koordinat ini hanya dipakai
     * untuk memusatkan tampilan peta, bukan sebagai marker dusun.
     */
    public function geocode(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name'     => 'nullable|string|max:120',
            'district' => 'nullable|string|max:120',
            'city'     => 'nullable|string|max:120',
            'province' => 'nullable|string|max:120',
        ]);

        $parts = array_values(array_filter([
            trim((string) ($validated['name'] ?? '')),
            trim((string) ($validated['district'] ?? '')),
            trim((string) ($validated['city'] ?? '')),
            trim((string) ($validated['province'] ?? '')),
        ]));

        $queries = array_values(array_filter([
            implode(', ', array_merge($parts, ['Indonesia'])),
            implode(', ', array_merge(
                array_slice($parts, 1),
                ['Indonesia']
            )),
        ], fn (string $query) => $query !== 'Indonesia'));

        if (empty($queries)) {
            return response()->json(['found' => false], 422);
        }

        foreach ($queries as $index => $query) {
            $found = $this->geocodeQuery($query);
            if ($found) {
                return response()->json([
                    'found' => true,
                    'lat'   => $found['lat'],
                    'lng'   => $found['lng'],
                    'zoom'  => $index === 0 ? 15 : 13,
                ]);
            }
        }

        return response()->json(['found' => false]);
    }

    /**
     * Ambil satu hasil teratas dari Nominatim. Hasil positif di-cache lama
     * karena koordinat pusat desa jarang berubah; kegagalan tidak di-cache
     * agar gangguan jaringan sementara bisa dicoba lagi.
     *
     * @return array{lat: float, lng: float}|null
     */
    private function geocodeQuery(string $query): ?array
    {
        $cacheKey = 'coverage:geocode:' . md5(mb_strtolower($query));
        $cached = Cache::get($cacheKey);

        if (is_array($cached) && isset($cached['lat'], $cached['lng'])) {
            return ['lat' => (float) $cached['lat'], 'lng' => (float) $cached['lng']];
        }

        try {
            $response = Http::withHeaders([
                'User-Agent' => 'NDS-Website-Coverage/1.0 (' . config('app.url') . ')',
                'Accept'     => 'application/json',
                'Referer'    => config('app.url'),
            ])
                ->connectTimeout(4)
                ->timeout(8)
                ->get('https://nominatim.openstreetmap.org/search', [
                    'format'       => 'json',
                    'limit'        => 1,
                    'countrycodes' => 'id',
                    'q'            => $query,
                ]);
        } catch (Throwable) {
            return null;
        }

        if (!$response->successful()) {
            return null;
        }

        $list = $response->json();
        if (!is_array($list) || empty($list[0]['lat']) || empty($list[0]['lon'])) {
            return null;
        }

        $lat = (float) $list[0]['lat'];
        $lng = (float) $list[0]['lon'];

        if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
            return null;
        }

        $result = ['lat' => $lat, 'lng' => $lng];
        Cache::put($cacheKey, $result, now()->addDays(30));

        return $result;
    }

    /**
     * Bangun payload lengkap satu desa: metadata hierarki wilayah, daftar dusun
     * berkoordinat/tidak berkoordinat, ringkasan terjangkau/belum, dan status
     * cakupan layanan yang ada.
     *
     * @return array<string, mixed>
     */
    private function buildVillageCoverageResponse(IndonesiaVillage $village, string $serviceTerm): array
    {
        $villageBase = CoverageHierarchy::inheritedStatus('village', (string) $village->code);
        $cacheKey = CoverageHierarchy::villageCacheKey((string) $village->code);

        $cached = Cache::remember($cacheKey, 300, function () use ($village, $villageBase) {
            $hamlets = VillageHamlet::active()
                ->where('village_code', $village->code)
                ->orderBy('name')
                ->get();

            $coverages = ServiceCoverage::active()
                ->where('village_code', $village->code)
                ->get();

            return [
                'summary' => VillageHamlet::summarize($hamlets, $villageBase),
                'hamlets' => $hamlets->map(
                    fn (VillageHamlet $hamlet) => $hamlet->toMapPayload($villageBase)
                )->values()->all(),
                'coverages' => $coverages,
                'hierarchy_status' => CoverageHierarchy::resolve('village', (string) $village->code),
                'base_status' => $villageBase,
            ];
        });

        /** @var array<string, mixed> $summary */
        $summary = $cached['summary'];
        /** @var array<int, array<string, mixed>> $hamlets */
        $hamlets = $cached['hamlets'];
        /** @var Collection<int, ServiceCoverage> $coverages */
        $coverages = $cached['coverages'];

        $matchedCoverage = $this->pickMatchingCoverage($coverages, $serviceTerm);

        $district = $village->district;
        $regency = $district?->regency;
        $province = $regency?->province;

        $villageMeta = [
            'code' => $village->code,
            'name' => $village->name,
            'type' => $village->type,
            'district' => $district?->name,
            'city' => $regency?->name,
            'province' => $province?->name,
        ];

        $hierarchy = trim(implode(', ', array_filter([
            $village->name,
            $district?->name,
            $regency?->name,
            $province?->name,
        ])));

        $hierarchyStatus = $cached['hierarchy_status'] ?? null;

        // Status dari pengaturan wilayah (desa/induk) atau pengecualian dusun
        // selalu didahulukan, sehingga halaman publik sama dengan Admin Panel.
        if ($hierarchyStatus !== null) {
            $status = $hierarchyStatus === CoverageHierarchy::STATUS_NOT_REACHABLE
                ? 'unavailable'
                : 'available';
            $label = CoverageHierarchy::statusLabel($hierarchyStatus);
            $total = (int) ($summary['total'] ?? 0);
            $reachable = (int) ($summary['reachable'] ?? 0);

            $message = match ($hierarchyStatus) {
                CoverageHierarchy::STATUS_REACHABLE => $total > 0
                    ? "Seluruh {$total} dusun di {$village->name}, Kecamatan {$district?->name} masuk dalam jangkauan layanan NDS."
                    : "Desa/Kelurahan {$village->name}, Kecamatan {$district?->name}, {$regency?->name} masuk dalam jangkauan layanan NDS.",
                CoverageHierarchy::STATUS_PARTIAL => $total > 0
                    ? "{$reachable} dari {$total} dusun di {$village->name}, Kecamatan {$district?->name} terjangkau layanan NDS; sebagian wilayah belum terjangkau."
                    : "Sebagian wilayah {$village->name}, Kecamatan {$district?->name} sudah terjangkau layanan NDS, sebagian lainnya belum.",
                default => $total > 0
                    ? "Seluruh {$total} dusun di {$village->name}, Kecamatan {$district?->name} belum masuk dalam jangkauan layanan NDS."
                    : "Desa/Kelurahan {$village->name}, Kecamatan {$district?->name}, {$regency?->name} belum masuk dalam jangkauan layanan NDS.",
            };

            return [
                'found' => true,
                'status' => $status,
                'status_label' => $label,
                'title' => $label,
                'hierarchy_status' => $hierarchyStatus,
                'area_name' => $matchedCoverage?->area_name ?: $village->name,
                'village_name' => $village->name,
                'city' => $regency?->name,
                'district' => $district?->name,
                'province' => $province?->name,
                'village_code' => $village->code,
                'hierarchy' => $hierarchy,
                'service_name' => $matchedCoverage?->service_name ?: ($serviceTerm ?: 'Semua Layanan NDS'),
                'notes' => $matchedCoverage?->notes,
                'message' => $message,
                'is_verified' => true,
                'village' => $villageMeta,
                'hamlet_summary' => $summary,
                'hamlets' => $hamlets,
            ];
        }

        // Jika desa sudah memiliki data dusun, status desa dihitung dari kondisi dusunnya.
        if (($summary['total'] ?? 0) > 0) {
            $overallStatus = $summary['overall_status'];
            $status = match ($overallStatus) {
                'all_reachable', 'partially_reachable' => 'available',
                default => 'unavailable',
            };

            $message = match ($overallStatus) {
                'all_reachable' => "Seluruh {$summary['total']} dusun terdata di {$village->name}, Kecamatan {$district?->name} sudah masuk dalam jangkauan layanan NDS.",
                'partially_reachable' => "{$summary['reachable']} dari {$summary['total']} dusun terdata di {$village->name}, Kecamatan {$district?->name} sudah terjangkau layanan NDS, dan {$summary['not_reachable']} dusun belum terjangkau.",
                default => "Seluruh {$summary['total']} dusun terdata di {$village->name}, Kecamatan {$district?->name} saat ini belum masuk dalam jangkauan layanan NDS.",
            };

            return [
                'found' => true,
                'status' => $status,
                'status_label' => $summary['overall_label'],
                'title' => $summary['overall_label'],
                'area_name' => $matchedCoverage?->area_name ?: $village->name,
                'village_name' => $village->name,
                'city' => $regency?->name,
                'district' => $district?->name,
                'province' => $province?->name,
                'village_code' => $village->code,
                'hierarchy' => $hierarchy,
                'service_name' => $matchedCoverage?->service_name ?: ($serviceTerm ?: 'Semua Layanan NDS'),
                'notes' => $matchedCoverage?->notes,
                'message' => $message,
                'is_verified' => true,
                'village' => $villageMeta,
                'hamlet_summary' => $summary,
                'hamlets' => $hamlets,
            ];
        }

        // Desa belum memiliki data dusun: gunakan status cakupan desa jika ada,
        // atau kembalikan status belum terverifikasi dengan info hierarki resmi.
        if ($matchedCoverage) {
            $base = $this->formatResult($matchedCoverage, true);
            $base['village'] = $villageMeta;
            $base['hierarchy'] = $hierarchy;
            $base['hamlet_summary'] = $summary;
            $base['hamlets'] = [];

            return $base;
        }

        $unverified = $this->unverifiedResult($village->name, $serviceTerm, $village);
        $unverified['village'] = $villageMeta;
        $unverified['hamlet_summary'] = $summary;
        $unverified['hamlets'] = [];

        return $unverified;
    }

    /**
     * @param  Collection<int, ServiceCoverage>  $coverages
     */
    private function pickMatchingCoverage(Collection $coverages, string $serviceTerm): ?ServiceCoverage
    {
        if ($coverages->isEmpty()) {
            return null;
        }

        if ($serviceTerm !== '') {
            $needle = mb_strtolower($serviceTerm);
            $matched = $coverages->first(function (ServiceCoverage $coverage) use ($needle) {
                $svcName = mb_strtolower((string) $coverage->service_name);

                return $svcName === ''
                    || str_contains($svcName, $needle)
                    || str_contains($svcName, 'semua');
            });

            if ($matched) {
                return $matched;
            }
        }

        return $coverages->first();
    }

    /**
     * @return array<string, mixed>
     */
    private function unverifiedResult(string $location, string $serviceTerm, ?IndonesiaVillage $village = null): array
    {
        $district = $village?->district;
        $regency = $district?->regency;
        $province = $regency?->province;

        $hierarchy = $village
            ? trim(implode(', ', array_filter([
                $village->name,
                $district?->name,
                $regency?->name,
                $province?->name,
            ])))
            : $location;

        $message = $village
            ? "Desa/Kelurahan {$village->name}, Kecamatan {$district?->name}, {$regency?->name}, {$province?->name} belum memiliki data jangkauan maupun daftar dusun terverifikasi NDS. Silakan hubungi tim kami untuk informasi ketersediaan di wilayah ini."
            : "Wilayah \"{$location}\" belum tersedia dalam daftar cakupan layanan NDS. Silakan hubungi tim kami untuk mendapatkan informasi lebih lanjut mengenai ketersediaan layanan di lokasi Anda.";

        return [
            'found'       => false,
            'status'      => 'unverified',
            'location'    => $village?->name ?? $location,
            'service'     => $serviceTerm ?: 'Layanan NDS',
            'title'       => 'Perlu Konfirmasi Teknis',
            'message'     => $message,
            'area_name'   => $village?->name,
            'village_name' => $village?->name,
            'district'    => $district?->name,
            'city'        => $regency?->name,
            'province'    => $province?->name,
            'village_code' => $village?->code,
            'hierarchy'   => $hierarchy,
            'is_verified' => false,
            'hamlet_summary' => $village ? [
                'total' => 0,
                'reachable' => 0,
                'not_reachable' => 0,
                'mapped' => 0,
                'unmapped' => 0,
                'overall_status' => 'no_data',
                'overall_label' => 'Belum Ada Data Dusun',
            ] : null,
            'hamlets' => [],
        ];
    }

    /**
     * Saran lokasi untuk autocomplete search bar desa/wilayah.
     */
    public function suggestions(Request $request): JsonResponse
    {
        $query = trim((string) $request->query('q', ''));

        if (mb_strlen($query) < 1) {
            return response()->json(['suggestions' => []]);
        }

        $query = mb_substr($query, 0, 60);
        $escaped = $this->escapeLike($query);

        // 1) Cakupan aktif yang cocok dengan area, kota, kecamatan, atau provinsi.
        $coverageHits = ServiceCoverage::active()
            ->with('village:code,name')
            ->where(function ($builder) use ($escaped) {
                $builder->where('area_name', 'like', "%{$escaped}%")
                    ->orWhere('city', 'like', "%{$escaped}%")
                    ->orWhere('district', 'like', "%{$escaped}%")
                    ->orWhere('province', 'like', "%{$escaped}%");
            })
            ->orderByRaw(
                "CASE
                    WHEN area_name LIKE ? THEN 0
                    WHEN city LIKE ? THEN 1
                    ELSE 2
                END, area_name",
                [$escaped . '%', $escaped . '%']
            )
            ->limit(12)
            ->get(['area_name', 'city', 'district', 'province', 'status', 'village_code']);

        $items = [];
        $seenCoverageAreas = [];
        $seenVillageCodes = [];

        foreach ($coverageHits as $coverage) {
            $key = mb_strtolower(implode('|', [
                $coverage->area_name,
                $coverage->city,
                $coverage->district,
                $coverage->village_code,
            ]));

            if (isset($seenCoverageAreas[$key])) {
                continue;
            }
            $seenCoverageAreas[$key] = true;

            if ($coverage->village_code) {
                $seenVillageCodes[$coverage->village_code] = true;
            }

            $items[] = [
                'label'    => $coverage->area_name,
                'code'     => $coverage->village_code,
                'level'    => $coverage->village_code ? 'village' : null,
                'city'     => $coverage->city,
                'district' => $coverage->district,
                'province' => $coverage->province,
                'covered'  => $coverage->status,
                'hamlet_summary' => null,
            ];

            if (count($items) >= 5) {
                break;
            }
        }

        // 2) Dusun dari data yang dikelola Admin. Kode yang dikirim adalah kode
        //    desa induk agar pemilihan saran langsung membuka peta desa dan
        //    menyorot dusun tersebut.
        if (count($items) < 7) {
            $hamletHits = VillageHamlet::query()
                ->active()
                ->with([
                    'village:code,name,district_code',
                    'village.district:code,name,regency_code',
                    'village.district.regency:code,name,province_code',
                    'village.district.regency.province:code,name',
                ])
                ->where('name', 'like', $escaped . '%')
                ->orderBy('name')
                ->limit(10)
                ->get(['id', 'village_code', 'name', 'status']);

            foreach ($hamletHits as $hamlet) {
                if (count($items) >= 7) {
                    break;
                }

                $parentVillage = $hamlet->village;
                if (! $parentVillage) {
                    continue;
                }

                $items[] = [
                    'label' => $hamlet->name,
                    'code' => (string) $parentVillage->code,
                    'level' => 'hamlet',
                    'hamlet_id' => $hamlet->id,
                    'city' => $parentVillage->district?->regency?->name,
                    'district' => $parentVillage->district?->name,
                    'province' => $parentVillage->district?->regency?->province?->name,
                    'covered' => match ($hamlet->status) {
                        VillageHamlet::STATUS_REACHABLE => 'available',
                        VillageHamlet::STATUS_NOT_REACHABLE => 'unavailable',
                        default => null,
                    },
                    'hamlet_summary' => null,
                ];
            }
        }

        // 3) Desa/kelurahan dari master wilayah, lengkap dengan hierarki agar
        //    nama yang sama di kecamatan berbeda bisa dibedakan.
        if (count($items) < 7) {
            $villageBase = IndonesiaVillage::with([
                'district:code,name,regency_code',
                'district.regency:code,name,province_code',
                'district.regency.province:code,name',
            ])
                ->where('is_active', true)
                ->select(['code', 'district_code', 'name']);

            $villages = (clone $villageBase)
                ->where('name', 'like', $escaped . '%')
                ->orderBy('name')
                ->limit(15)
                ->get();

            if ($villages->count() < 15) {
                $villages = $villages->concat(
                    (clone $villageBase)
                        ->where('name', 'like', '%' . $escaped . '%')
                        ->where('name', 'not like', $escaped . '%')
                        ->orderBy('name')
                        ->limit(15 - $villages->count())
                        ->get()
                );
            }

            foreach ($villages as $village) {
                if (count($items) >= 7) {
                    break;
                }
                if (isset($seenVillageCodes[$village->code])) {
                    continue;
                }
                $seenVillageCodes[$village->code] = true;

                $items[] = [
                    'label'    => $village->name,
                    'code'     => $village->code,
                    'level'    => 'village',
                    'city'     => $village->district?->regency?->name,
                    'district' => $village->district?->name,
                    'province' => $village->district?->regency?->province?->name,
                    'covered'  => null,
                    'hamlet_summary' => null,
                ];
            }
        }

        // Tandai desa yang sudah memiliki ServiceCoverage atau data dusun aktif.
        $villageCodes = collect($items)
            ->pluck('code')
            ->filter()
            ->unique()
            ->values();

        if ($villageCodes->isNotEmpty()) {
            $statusRank = ['available' => 0, 'development' => 1, 'unavailable' => 2];
            $coveredByCode = ServiceCoverage::active()
                ->whereIn('village_code', $villageCodes)
                ->get(['village_code', 'status'])
                ->groupBy('village_code')
                ->map(fn ($rows) => $rows->sortBy(
                    fn ($row) => $statusRank[$row->status] ?? 3
                )->first()->status);

            $hamletSummaries = $this->summarizeHamletsByVillage($villageCodes);

            foreach ($items as &$item) {
                // Saran dusun sudah membawa status dusun sendiri; jangan ditimpa
                // ringkasan desa agar badge-nya tidak menyesatkan.
                if (($item['level'] ?? null) === 'hamlet') {
                    continue;
                }

                $code = $item['code'] ?? null;
                if (!$code) {
                    continue;
                }

                if (isset($coveredByCode[$code])) {
                    $item['covered'] = $coveredByCode[$code];
                }

                if (isset($hamletSummaries[$code])) {
                    $summary = $hamletSummaries[$code];
                    $item['hamlet_summary'] = $summary;
                    if ($item['covered'] === null && $summary['total'] > 0) {
                        $item['covered'] = $summary['reachable'] > 0 ? 'available' : 'unavailable';
                    }
                }
            }
            unset($item);
        }

        // 4) Kabupaten/kota, kecamatan, lalu provinsi. Kode resmi ikut dikirim
        //    agar pengunjung bisa membuka peta administratif tingkat tersebut.
        if (count($items) < 7) {
            $regencies = IndonesiaRegency::where('name', 'like', "%{$escaped}%")
                ->orderByRaw(
                    "CASE
                        WHEN name LIKE ? THEN 0
                        WHEN name LIKE ? THEN 1
                        ELSE 2
                    END, name",
                    [$escaped . '%', '% ' . $escaped . '%']
                )
                ->limit(10)
                ->get(['code', 'name', 'province_code']);

            $provinceNames = IndonesiaProvince::whereIn(
                'code',
                $regencies->pluck('province_code')->unique()
            )->pluck('name', 'code');

            foreach ($regencies as $regency) {
                if (count($items) >= 7) {
                    break;
                }

                $items[] = [
                    'label'    => $regency->name,
                    'code'     => $regency->code,
                    'level'    => 'regency',
                    'city'     => $regency->name,
                    'district' => null,
                    'province' => $provinceNames[$regency->province_code] ?? null,
                    'covered'  => null,
                    'hamlet_summary' => null,
                ];
            }
        }

        if (count($items) < 7) {
            $districts = IndonesiaDistrict::with([
                'regency:code,name,province_code',
                'regency.province:code,name',
            ])
                ->where('name', 'like', "%{$escaped}%")
                ->orderBy('name')
                ->limit(10)
                ->get(['code', 'regency_code', 'name']);

            foreach ($districts as $district) {
                if (count($items) >= 7) {
                    break;
                }

                $items[] = [
                    'label'    => $district->name,
                    'code'     => $district->code,
                    'level'    => 'district',
                    'city'     => $district->regency?->name,
                    'district' => $district->name,
                    'province' => $district->regency?->province?->name,
                    'covered'  => null,
                    'hamlet_summary' => null,
                ];
            }
        }

        if (count($items) < 7) {
            $provinces = IndonesiaProvince::where('name', 'like', "%{$escaped}%")
                ->orderBy('name')
                ->limit(10)
                ->get(['code', 'name']);

            foreach ($provinces as $province) {
                if (count($items) >= 7) {
                    break;
                }

                $items[] = [
                    'label'    => $province->name,
                    'code'     => $province->code,
                    'level'    => 'province',
                    'city'     => null,
                    'district' => null,
                    'province' => $province->name,
                    'covered'  => null,
                    'hamlet_summary' => null,
                ];
            }
        }

        return response()->json(['suggestions' => array_slice($items, 0, 7)]);
    }

    /**
     * @param  Collection<int, string>  $villageCodes
     * @return array<string, array<string, mixed>>
     */
    private function summarizeHamletsByVillage(Collection $villageCodes): array
    {
        if ($villageCodes->isEmpty()) {
            return [];
        }

        return VillageHamlet::active()
            ->whereIn('village_code', $villageCodes)
            ->get(['id', 'village_code', 'status', 'latitude', 'longitude', 'is_active'])
            ->groupBy('village_code')
            ->map(fn (Collection $rows) => VillageHamlet::summarize($rows))
            ->all();
    }

    /**
     * Netralkan wildcard LIKE dari input pengunjung agar "%" atau "_" tidak
     * memperlebar pencarian ke seluruh tabel.
     */
    private function escapeLike(string $value): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $value);
    }

    /**
     * Format respon hasil pengecekan cakupan yang terverifikasi (untuk area non-dusun / legacy).
     *
     * @return array<string, mixed>
     */
    private function formatResult(ServiceCoverage $coverage, bool $isVerified): array
    {
        $statusLabels = [
            'available'   => 'Layanan Tersedia',
            'development' => 'Dalam Tahap Pengembangan',
            'unavailable' => 'Belum Tersedia',
        ];

        $statusMessages = [
            'available'   => "Layanan NDS siap dipasang dan dihubungkan di area {$coverage->area_name}, {$coverage->city}.",
            'development' => "Area {$coverage->area_name}, {$coverage->city} saat ini sedang dalam proses perluasan infrastruktur jaringan NDS.",
            'unavailable' => "Area {$coverage->area_name}, {$coverage->city} saat ini belum terjangkau jalur utama kabel/infrastruktur reguler kami.",
        ];

        return [
            'found'        => true,
            'status'       => $coverage->status,
            'status_label' => $statusLabels[$coverage->status] ?? 'Terkonfirmasi',
            'title'        => $statusLabels[$coverage->status] ?? 'Status Cakupan',
            'area_name'    => $coverage->area_name,
            'village_name' => $coverage->village?->name,
            'city'         => $coverage->city,
            'district'     => $coverage->district,
            'province'     => $coverage->province,
            'village_code' => $coverage->village_code,
            'service_name' => $coverage->service_name ?: 'Semua Layanan NDS',
            'notes'        => $coverage->notes,
            'message'      => $statusMessages[$coverage->status] ?? '',
            'is_verified'  => $isVerified,
            'hamlet_summary' => null,
            'hamlets'      => [],
        ];
    }
}
