<?php

namespace App\Http\Controllers;

use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\ServiceCoverage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CoverageController extends Controller
{
    /**
     * Pengecekan cakupan jangkauan layanan NDS berbasis data wilayah terverifikasi.
     */
    public function check(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'location'      => 'required_without:location_code|nullable|string|min:2|max:100',
            'location_code' => 'nullable|digits:10',
            'service'       => 'nullable|string|max:100',
        ]);

        $queryTerm = trim((string) ($validated['location'] ?? ''));
        $serviceTerm = trim($validated['service'] ?? '');
        $village = null;

        // Pilihan dari autocomplete membawa kode desa. Identitas wilayah tidak
        // boleh ditebak dari nama karena banyak desa bernama sama.
        if (!empty($validated['location_code'])) {
            $village = IndonesiaVillage::with(['district.regency.province'])
                ->where('is_active', true)
                ->find($validated['location_code']);

            if ($village) {
                $queryTerm = $village->name;
            } else {
                // Kode tidak dikenal tidak boleh jatuh ke pencarian teks kosong
                // yang bisa mengembalikan cakupan wilayah lain.
                return response()->json($this->unverifiedResult(
                    $queryTerm ?: 'Wilayah tidak dikenal',
                    $serviceTerm
                ));
            }
        }

        if ($village) {
            $coverageQuery = ServiceCoverage::active()
                ->with('village:code,name')
                ->where('village_code', $village->code);
        } else {
            // Pencarian teks tetap tersedia untuk area lama yang belum dipetakan.
            $coverageQuery = ServiceCoverage::active()
                ->with('village:code,name')
                ->searchLocation($queryTerm);
        }

        // Jika ada layanan spesifik, utamakan yang sesuai layanan tersebut atau berlaku umum
        if (!empty($serviceTerm)) {
            $matched = (clone $coverageQuery)
                ->where(function ($q) use ($serviceTerm) {
                    $q->where('service_name', 'LIKE', "%{$serviceTerm}%")
                      ->orWhereNull('service_name')
                      ->orWhere('service_name', 'LIKE', '%Semua%');
                })
                ->first();

            if ($matched) {
                return $this->formatResult($matched, true);
            }
        }

        // Cari kecocokan umum wilayah jika tidak ada kecocokan spesifik layanan
        $coverage = $coverageQuery->first();

        if ($coverage) {
            return $this->formatResult($coverage, true);
        }

        // Bila tidak ada dalam database terverifikasi, jangan tampilkan data palsu.
        // Untuk desa yang dipilih, hierarki resmi tetap ditampilkan agar pengunjung
        // tahu wilayah mana yang diperiksa.
        return response()->json($this->unverifiedResult($queryTerm, $serviceTerm, $village));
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
            ? "Desa/Kelurahan {$village->name}, Kecamatan {$district?->name}, {$regency?->name}, {$province?->name} belum tersedia dalam daftar cakupan layanan NDS. Silakan hubungi tim kami untuk informasi ketersediaan di wilayah ini."
            : "Wilayah \"{$location}\" belum tersedia dalam daftar cakupan layanan NDS. Silakan hubungi tim kami untuk mendapatkan informasi lebih lanjut mengenai ketersediaan layanan di lokasi Anda.";

        return [
            'found'       => false,
            'status'      => 'unverified',
            'location'    => $village?->name ?? $location,
            'service'     => $serviceTerm ?: 'Layanan NDS',
            'title'       => 'Perlu Konfirmasi Teknis',
            'message'     => $message,
            'area_name'   => $village?->name,
            'district'    => $district?->name,
            'city'        => $regency?->name,
            'province'    => $province?->name,
            'village_code' => $village?->code,
            'hierarchy'   => $hierarchy,
            'is_verified' => false,
        ];
    }

    /**
     * Saran lokasi untuk autocomplete search bar kota. Sumbernya dua data yang
     * sudah ada di project: cakupan terverifikasi (diprioritaskan, dengan
     * statusnya) dan referensi wilayah Indonesia (indonesia_regencies).
     * Tidak ada daftar kota buatan di frontend.
     */
    public function suggestions(Request $request): JsonResponse
    {
        $query = trim((string) $request->query('q', ''));

        // Satu karakter sudah cukup: pengunjung yang baru mengetik "b" tetap
        // melihat wilayah yang relevan, lalu daftar menyempit saat mengetik.
        if (mb_strlen($query) < 1) {
            return response()->json(['suggestions' => []]);
        }

        $query = mb_substr($query, 0, 60);
        $escaped = $this->escapeLike($query);

        // 1) Cakupan aktif yang cocok dengan area, kota, kecamatan, atau provinsi.
        //    Label memakai nama area karena itulah yang dicek backend, sehingga
        //    area seperti "Bok Serong" muncul apa adanya di daftar saran.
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

            // Satu area bisa punya beberapa baris layanan; tampilkan sekali saja.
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
                'city'     => $coverage->city,
                'district' => $coverage->district,
                'province' => $coverage->province,
                'covered'  => $coverage->status,
            ];

            if (count($items) >= 5) {
                break;
            }
        }

        // 2) Desa/kelurahan dari master wilayah, lengkap dengan hierarki agar
        //    nama yang sama di kecamatan berbeda bisa dibedakan. Hanya kolom
        //    yang ditampilkan yang diambil, maksimal 7 baris ke frontend.
        if (count($items) < 7) {
            $villageBase = IndonesiaVillage::with([
                'district:code,name,regency_code',
                'district.regency:code,name,province_code',
                'district.regency.province:code,name',
            ])
                ->where('is_active', true)
                ->select(['code', 'district_code', 'name']);

            // Prefix memakai index nama (cepat). Infiks hanya dicari bila hasil
            // awal belum cukup, sehingga ketikan umum tidak memindai 83 ribu
            // baris setiap kali.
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
                    'city'     => $village->district?->regency?->name,
                    'district' => $village->district?->name,
                    'province' => $village->district?->regency?->province?->name,
                    'covered'  => null,
                ];
            }
        }

        // Tandai desa yang sudah masuk cakupan meskipun Admin memakai nama
        // kawasan khusus, karena nama kawasan tidak selalu memuat nama desa.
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

            foreach ($items as &$item) {
                if (!empty($item['code']) && isset($coveredByCode[$item['code']])) {
                    $item['covered'] = $coveredByCode[$item['code']];
                }
            }
            unset($item);
        }

        // 3) Bila masih ada ruang, lengkapi dengan nama kota/kabupaten.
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
                ->get(['name', 'province_code']);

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
                    'code'     => null,
                    'city'     => null,
                    'district' => null,
                    'province' => $provinceNames[$regency->province_code] ?? null,
                    'covered'  => null,
                ];
            }
        }

        return response()->json(['suggestions' => array_slice($items, 0, 7)]);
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
     * Format respon hasil pengecekan cakupan yang terverifikasi
     */
    private function formatResult(ServiceCoverage $coverage, bool $isVerified): JsonResponse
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

        return response()->json([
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
        ]);
    }
}
