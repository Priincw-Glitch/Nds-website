<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\IndonesiaDistrict;
use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\Service;
use App\Models\ServiceCoverage;
use App\Models\VillageHamlet;
use App\Support\CoverageHierarchy;
use App\Support\VillageBoundary;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

class CoverageAdminController extends Controller
{
    public function index(Request $request): Response|JsonResponse
    {
        $query = ServiceCoverage::with(['service', 'village:code,name']);

        if ($request->filled('q')) {
            $query->searchLocation($request->input('q'));
        }

        if ($request->filled('status')) {
            $query->where('status', $request->input('status'));
        }

        if ($request->filled('village_code')) {
            $query->where('village_code', $request->string('village_code')->toString());
        }

        // Panel kontekstual Admin memuat cakupan satu desa tanpa memuat ulang
        // halaman. Data dan validasi tetap memakai query halaman ini.
        if ($request->wantsJson()) {
            return response()->json([
                'coverages' => $request->filled('village_code')
                    ? $query->orderBy('area_name')->get()
                    : [],
            ]);
        }

        $coverages = $query->orderBy('city')->orderBy('area_name')->paginate(15)->withQueryString();

        return Inertia::render('Admin/Coverages/Index', [
            'coverages' => $coverages,
            'services'  => Service::published()->get(['id', 'name']),
            'filters'   => $request->only(['q', 'status']),
            'managedVillages' => $this->queryManagedVillages(),
            'initialVillageCode' => $request->query('village_code'),
        ]);
    }

    /* ------------------------------------------------------------------
     |  Referensi wilayah Indonesia (dropdown bersambung)
     ------------------------------------------------------------------ */

    public function provinces(): JsonResponse
    {
        return response()->json(
            IndonesiaProvince::orderBy('name')->get(['code', 'name'])
        );
    }

    public function regencies(string $provinceCode): JsonResponse
    {
        abort_unless(IndonesiaProvince::where('code', $provinceCode)->exists(), 404);

        return response()->json(
            IndonesiaRegency::where('province_code', $provinceCode)
                ->orderBy('name')
                ->get(['code', 'name'])
                ->map(fn (IndonesiaRegency $regency) => [
                    'code' => $regency->code,
                    'name' => $regency->name,
                    'type' => $regency->type,
                ])
        );
    }

    public function districts(string $regencyCode): JsonResponse
    {
        abort_unless(IndonesiaRegency::where('code', $regencyCode)->exists(), 404);

        return response()->json(
            IndonesiaDistrict::where('regency_code', $regencyCode)
                ->orderBy('name')
                ->get(['code', 'name'])
        );
    }

    public function villages(string $districtCode): JsonResponse
    {
        abort_unless(IndonesiaDistrict::where('code', $districtCode)->exists(), 404);

        return response()->json(
            IndonesiaVillage::where('district_code', $districtCode)
                ->where('is_active', true)
                ->orderBy('name')
                ->get(['code', 'name', 'type'])
        );
    }

    /* ------------------------------------------------------------------
     |  CRUD Dusun & Marker Peta per Desa
     ------------------------------------------------------------------ */

    /**
     * Reverse geocoding untuk membantu Admin mengisi nama dusun dari titik peta.
     *
     * Nominatim membatasi pemakaian publik maksimal 1 permintaan/detik. Permintaan
     * tidak dikirim langsung dari browser (CSP dan kebijakan User-Agent), tetapi
     * lewat endpoint Admin ini yang menyimpan hasil per koordinat di cache,
     * membatasi laju permintaan keluar, dan hanya menerima koordinat valid.
     *
     * Hasil reverse geocoding tidak pernah mengubah desa induk. Frontend hanya
     * memakai nama wilayah sebagai isian atau saran kolom nama dusun.
     */
    public function reverseGeocode(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'lat' => 'required|numeric|between:-90,90',
            'lng' => 'required|numeric|between:-180,180',
        ]);

        $lat = round((float) $validated['lat'], 5);
        $lng = round((float) $validated['lng'], 5);

        if (abs($lat) < 0.000001 && abs($lng) < 0.000001) {
            return response()->json([
                'found' => false,
                'message' => 'Koordinat (0, 0) tidak valid. Klik lokasi dusun pada peta.',
            ], 422);
        }

        $cacheKey = 'coverage:reverse:' . md5($lat . ',' . $lng);
        $cached = Cache::get($cacheKey);

        if (is_array($cached)) {
            return response()->json($cached + ['cached' => true]);
        }

        // Satu permintaan keluar per detik, sesuai kebijakan Nominatim.
        $rateKey = 'coverage:nominatim:reverse';

        if (RateLimiter::tooManyAttempts($rateKey, 1)) {
            $retryAfter = max(1, RateLimiter::availableIn($rateKey));

            return response()
                ->json([
                    'found' => false,
                    'throttled' => true,
                    'retry_after' => $retryAfter,
                    'message' => "Pencarian nama dibatasi sementara. Coba lagi dalam {$retryAfter} detik.",
                ], 429)
                ->header('Retry-After', (string) $retryAfter);
        }

        // Hit dicatat sebelum request keluar agar permintaan bersamaan tidak
        // ikut lolos saat Nominatim masih memproses permintaan pertama.
        RateLimiter::hit($rateKey, 1);

        $result = $this->fetchReverseGeocode($lat, $lng);

        if ($result === null) {
            return response()->json([
                'found' => false,
                'message' => 'Layanan nama wilayah tidak merespons. Isi nama dusun manual atau coba lagi.',
            ], 502);
        }

        // Hasil positif jarang berubah. Hasil kosong disimpan lebih singkat agar
        // titik yang belum terpetakan bisa dicoba lagi tanpa membebani Nominatim.
        Cache::put(
            $cacheKey,
            $result,
            $result['found'] ? now()->addDays(30) : now()->addHours(6)
        );

        return response()->json($result);
    }

    /**
     * Ambil satu hasil reverse geocoding Nominatim untuk koordinat tertentu.
     *
     * @return array<string, mixed>|null Null bila layanan gagal dihubungi.
     */
    private function fetchReverseGeocode(float $lat, float $lng): ?array
    {
        try {
            $response = Http::withHeaders([
                'User-Agent' => 'NDS-Website-Admin/1.0 (' . config('app.url') . ')',
                'Accept' => 'application/json',
                'Referer' => config('app.url'),
            ])
                ->connectTimeout(4)
                ->timeout(8)
                ->get('https://nominatim.openstreetmap.org/reverse', [
                    'format' => 'jsonv2',
                    'lat' => $lat,
                    'lon' => $lng,
                    'zoom' => 18,
                    'addressdetails' => 1,
                    'namedetails' => 1,
                    'accept-language' => 'id',
                ]);
        } catch (Throwable) {
            return null;
        }

        if (! $response->successful()) {
            return null;
        }

        $data = $response->json();

        if (! is_array($data) || empty($data['lat']) || empty($data['lon'])) {
            return [
                'found' => false,
                'name' => null,
                'suggestion' => null,
                'suggestion_context' => null,
                'confidence' => 'none',
                'match_type' => null,
                'match_label' => null,
                'display_name' => null,
                'address' => [],
                'lat' => $lat,
                'lng' => $lng,
                'message' => 'Tidak ada nama wilayah yang ditemukan di sekitar titik ini. Isi nama dusun manual.',
            ];
        }

        return $this->formatReverseGeocodeResult($data, $lat, $lng);
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private function formatReverseGeocodeResult(array $data, float $lat, float $lng): array
    {
        $address = is_array($data['address'] ?? null) ? $data['address'] : [];
        $type = mb_strtolower(trim((string) ($data['type'] ?? '')));

        // Nama level dusun/lingkungan lebih dipercaya daripada nama desa. Nama
        // desa atau jalan tetap dipakai sebagai saran area terdekat, bukan
        // sebagai nama dusun yang dianggap pasti.
        $preciseFields = ['hamlet', 'neighbourhood', 'quarter', 'isolated_dwelling'];
        $precise = $this->firstAddressField($address, $preciseFields);

        if (! $precise && in_array($type, $preciseFields, true)) {
            $placeName = trim((string) ($data['name'] ?? ''));
            if ($placeName !== '') {
                $precise = ['value' => $placeName, 'field' => $type];
            }
        }

        $fallbackFields = [
            'village', 'suburb', 'town', 'city_district', 'municipality',
            'county', 'road', 'residential', 'pedestrian', 'path',
        ];
        $fallback = $precise ?? $this->firstAddressField($address, $fallbackFields);

        if (! $fallback && in_array($type, ['village', 'suburb', 'town', 'city_district', 'municipality', 'county'], true)) {
            $placeName = trim((string) ($data['name'] ?? ''));
            if ($placeName !== '') {
                $fallback = ['value' => $placeName, 'field' => $type];
            }
        }

        $selected = $precise ?? $fallback;
        $matchType = $selected['field'] ?? null;
        $suggestion = $selected['value'] ?? null;
        $confidence = $precise ? 'detected' : ($suggestion ? 'suggestion' : 'none');

        $labels = [
            'hamlet' => 'Dusun',
            'neighbourhood' => 'Lingkungan',
            'quarter' => 'Kawasan',
            'isolated_dwelling' => 'Permukiman',
            'village' => 'Desa/Kelurahan',
            'suburb' => 'Kawasan',
            'town' => 'Kota',
            'city_district' => 'Kecamatan',
            'municipality' => 'Kabupaten/Kota',
            'county' => 'Kabupaten',
            'road' => 'Jalan',
            'residential' => 'Permukiman',
            'pedestrian' => 'Jalan',
            'path' => 'Jalan',
        ];

        $contextParts = array_values(array_unique(array_filter([
            $suggestion,
            $address['village'] ?? null,
            $address['suburb'] ?? null,
            $address['city_district'] ?? null,
            $address['city'] ?? $address['town'] ?? null,
        ], fn ($value) => is_string($value) && trim($value) !== '')));

        $contextParts = array_map(fn (string $value) => trim($value), $contextParts);
        $suggestionContext = implode(', ', array_slice($contextParts, 0, 3));

        $addressOut = [];
        foreach ([
            'hamlet', 'neighbourhood', 'quarter', 'isolated_dwelling',
            'village', 'suburb', 'town', 'city_district', 'city',
            'municipality', 'county', 'state', 'road', 'residential',
            'postcode', 'country',
        ] as $field) {
            $value = $address[$field] ?? null;
            if (is_string($value) && trim($value) !== '') {
                $addressOut[$field] = trim($value);
            }
        }

        if ($confidence === 'detected') {
            $message = 'Nama dusun terdeteksi dari OpenStreetMap. Periksa dan sesuaikan bila perlu.';
        } elseif ($confidence === 'suggestion') {
            $message = "Nama dusun tidak tersedia. Saran area terdekat: {$suggestionContext}. Bukan nama dusun pasti.";
        } else {
            $message = 'Tidak ada nama wilayah yang ditemukan di sekitar titik ini. Isi nama dusun manual.';
        }

        return [
            'found' => $confidence !== 'none',
            'name' => $precise['value'] ?? null,
            'suggestion' => $suggestion,
            'suggestion_context' => $suggestionContext ?: null,
            'confidence' => $confidence,
            'match_type' => $matchType,
            'match_label' => $matchType ? ($labels[$matchType] ?? 'Wilayah') : null,
            'display_name' => isset($data['display_name']) && is_string($data['display_name'])
                ? trim($data['display_name'])
                : null,
            'address' => $addressOut,
            'lat' => (float) ($data['lat'] ?? $lat),
            'lng' => (float) ($data['lon'] ?? $lng),
            'message' => $message,
        ];
    }

    /* ------------------------------------------------------------------
     |  Batas Administratif Desa (geometri BIG)
     ------------------------------------------------------------------ */

    /**
     * Ambil batas administratif desa/kelurahan dari dataset batas desa BIG.
     *
     * Geometri berasal dari layanan ArcGIS REST milik Badan Informasi
     * Geospasial (BIG), dicocokkan lewat kode PUM desa sehingga batas desa
     * bernama sama tidak tertukar. Permintaan dikirim dari server (CSP situs
     * hanya mengizinkan koneksi ke origin sendiri), disederhanakan di sisi
     * BIG, dan disimpan di cache per desa.
     */
    public function villageBoundary(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'village_code' => 'required|string|digits:10',
        ]);

        $village = IndonesiaVillage::with(['district.regency.province'])
            ->where('is_active', true)
            ->find($validated['village_code']);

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
     * @param  array<string, mixed>  $address
     * @param  array<int, string>  $fields
     * @return array{value: string, field: string}|null
     */
    private function firstAddressField(array $address, array $fields): ?array
    {
        foreach ($fields as $field) {
            $value = $address[$field] ?? null;
            if (is_string($value) && trim($value) !== '') {
                return ['value' => trim($value), 'field' => $field];
            }
        }

        return null;
    }

    public function hamletVillages(): JsonResponse
    {
        return response()->json([
            'villages' => $this->queryManagedVillages(),
        ]);
    }

    public function hamlets(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'village_code' => 'required|digits:10|exists:indonesia_villages,code',
        ]);

        return response()->json(
            $this->villageHamletPayload($validated['village_code'])
        );
    }

    public function storeHamlet(Request $request): JsonResponse|RedirectResponse
    {
        $data = $this->validateHamlet($request);

        $hamlet = VillageHamlet::create($data);

        ActivityLog::log(
            'hamlet_created',
            "Admin menambahkan dusun \"{$hamlet->name}\" pada desa {$hamlet->village_code}",
            $hamlet
        );

        if ($request->expectsJson()) {
            return response()->json([
                'message' => 'Data dusun berhasil ditambahkan.',
                'hamlet' => $hamlet->toMapPayload(),
                'managed_villages' => $this->queryManagedVillages(),
                ...$this->villageHamletPayload($hamlet->village_code),
            ], 201);
        }

        return redirect()
            ->route('admin.coverages.index', ['village_code' => $hamlet->village_code])
            ->with('success', 'Data dusun berhasil ditambahkan.');
    }

    public function updateHamlet(Request $request, VillageHamlet $hamlet): JsonResponse|RedirectResponse
    {
        $data = $this->validateHamlet($request, $hamlet);

        // Kepemilikan dusun terhadap desa tidak boleh dipindah secara diam-diam.
        if ($data['village_code'] !== $hamlet->village_code) {
            throw ValidationException::withMessages([
                'village_code' => 'Dusun tidak dapat dipindahkan ke desa lain.',
            ]);
        }

        $hamlet->update($data);

        ActivityLog::log(
            'hamlet_updated',
            "Admin memperbarui dusun \"{$hamlet->name}\" pada desa {$hamlet->village_code}",
            $hamlet
        );

        if ($request->expectsJson()) {
            return response()->json([
                'message' => 'Data dusun berhasil diperbarui.',
                'hamlet' => $hamlet->fresh()->toMapPayload(),
                'managed_villages' => $this->queryManagedVillages(),
                ...$this->villageHamletPayload($hamlet->village_code),
            ]);
        }

        return redirect()
            ->route('admin.coverages.index', ['village_code' => $hamlet->village_code])
            ->with('success', 'Data dusun berhasil diperbarui.');
    }

    public function toggleHamletStatus(Request $request, VillageHamlet $hamlet): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'village_code' => 'nullable|digits:10',
            'status' => 'nullable|in:reachable,not_reachable',
            'latitude' => 'nullable|numeric|between:-90,90|required_with:longitude',
            'longitude' => 'nullable|numeric|between:-180,180|required_with:latitude',
        ]);

        if (!empty($validated['village_code']) && $validated['village_code'] !== $hamlet->village_code) {
            throw ValidationException::withMessages([
                'village_code' => 'Dusun tidak terdaftar pada desa yang dipilih.',
            ]);
        }

        $updates = [];
        if (array_key_exists('status', $validated)) {
            // null berarti dusun kembali mengikuti status desa.
            $updates['status'] = $validated['status'];
        } else {
            $updates['status'] = $hamlet->isReachable()
                ? VillageHamlet::STATUS_NOT_REACHABLE
                : VillageHamlet::STATUS_REACHABLE;
        }

        if (array_key_exists('latitude', $validated) && array_key_exists('longitude', $validated)) {
            $this->assertValidCoordinates($validated['latitude'], $validated['longitude']);
            $this->assertInsideVillageBoundary(
                $hamlet->village,
                $validated['latitude'],
                $validated['longitude']
            );
            $updates['latitude'] = $validated['latitude'];
            $updates['longitude'] = $validated['longitude'];
        }

        $hamlet->update($updates);

        ActivityLog::log(
            'hamlet_updated',
            "Admin mengubah status/posisi dusun \"{$hamlet->name}\" menjadi {$hamlet->status}",
            $hamlet
        );

        if ($request->expectsJson()) {
            return response()->json([
                'message' => 'Status jangkauan dusun berhasil diperbarui.',
                'hamlet' => $hamlet->fresh()->toMapPayload(),
                'managed_villages' => $this->queryManagedVillages(),
                ...$this->villageHamletPayload($hamlet->village_code),
            ]);
        }

        return redirect()
            ->route('admin.coverages.index', ['village_code' => $hamlet->village_code])
            ->with('success', 'Status jangkauan dusun berhasil diperbarui.');
    }

    public function destroyHamlet(Request $request, VillageHamlet $hamlet): JsonResponse|RedirectResponse
    {
        if ($request->filled('village_code') && $request->input('village_code') !== $hamlet->village_code) {
            throw ValidationException::withMessages([
                'village_code' => 'Dusun tidak terdaftar pada desa yang dipilih.',
            ]);
        }

        $villageCode = $hamlet->village_code;
        $hamletName = $hamlet->name;

        DB::transaction(function () use ($hamlet, $hamletName, $villageCode): void {
            ActivityLog::log(
                'hamlet_deleted',
                "Admin menghapus dusun \"{$hamletName}\" dari desa {$villageCode}",
                $hamlet
            );

            // Hapus hanya baris dusun; master desa dan data cakupan wilayah tetap dipertahankan.
            $hamlet->delete();
        });

        if ($request->expectsJson()) {
            return response()->json([
                'message' => 'Data dusun berhasil dihapus.',
                'managed_villages' => $this->queryManagedVillages(),
                ...$this->villageHamletPayload($villageCode),
            ]);
        }

        return redirect()
            ->route('admin.coverages.index', ['village_code' => $villageCode])
            ->with('success', 'Data dusun berhasil dihapus.');
    }

    /* ------------------------------------------------------------------
     |  CRUD Cakupan Wilayah
     ------------------------------------------------------------------ */

    public function store(Request $request): RedirectResponse
    {
        $data = $this->validateCoverage($request);

        ServiceCoverage::create($data);

        return redirect()->route('admin.coverages.index')->with('success', 'Data cakupan wilayah berhasil ditambahkan.');
    }

    public function update(Request $request, ServiceCoverage $coverage): RedirectResponse
    {
        $data = $this->validateCoverage($request);

        // Status aktif hanya diubah bila dikirim, agar data lama tidak ikut aktif kembali.
        if ($request->has('is_active')) {
            $data['is_active'] = $request->boolean('is_active');
        } else {
            unset($data['is_active']);
        }

        $coverage->update($data);

        return redirect()->route('admin.coverages.index')->with('success', 'Data cakupan wilayah berhasil diperbarui.');
    }

    public function destroy(ServiceCoverage $coverage): RedirectResponse
    {
        $coverage->delete();

        return redirect()->route('admin.coverages.index')->with('success', 'Data cakupan wilayah berhasil dihapus.');
    }

    /**
     * Validasi form + relasi wilayah. Nama provinsi/kota/kecamatan diambil
     * dari tabel referensi (otoritatif) — tidak dipercaya dari frontend —
     * sehingga kolom nama lama tetap terisi dan pencarian LIKE di Cek
     * Jangkauan publik tetap bekerja.
     */
    private function validateCoverage(Request $request): array
    {
        $data = $request->validate([
            'area_name'     => 'nullable|string|max:255',
            'province_code' => 'required|digits:2|exists:indonesia_provinces,code',
            'regency_code'  => 'required|digits:4|exists:indonesia_regencies,code',
            'district_code' => 'required|digits:6|exists:indonesia_districts,code',
            'village_code'  => 'required|digits:10|exists:indonesia_villages,code',
            'service_id'    => 'nullable|exists:services,id',
            'service_name'  => 'nullable|string|max:255',
            'status'        => 'required|in:available,development,unavailable',
            'notes'         => 'nullable|string|max:1000',
            'is_active'     => 'boolean',
        ]);

        $regency  = IndonesiaRegency::find($data['regency_code']);
        $district = IndonesiaDistrict::find($data['district_code']);
        $village  = IndonesiaVillage::find($data['village_code']);

        // Relasi wilayah divalidasi di backend: kecamatan harus milik
        // kota/kabupaten yang dipilih, kota/kabupaten milik provinsinya.
        if ($regency->province_code !== $data['province_code']) {
            throw ValidationException::withMessages([
                'regency_code' => 'Kota/Kabupaten yang dipilih tidak berada di provinsi tersebut.',
            ]);
        }
        if ($district->regency_code !== $data['regency_code']) {
            throw ValidationException::withMessages([
                'district_code' => 'Kecamatan yang dipilih tidak berada di kota/kabupaten tersebut.',
            ]);
        }
        if ($village->district_code !== $data['district_code']) {
            throw ValidationException::withMessages([
                'village_code' => 'Desa/Kelurahan yang dipilih tidak berada di kecamatan tersebut.',
            ]);
        }

        $data['province'] = IndonesiaProvince::find($data['province_code'])->name;
        $data['city']     = $regency->name;
        $data['district'] = $district->name;
        $data['area_name'] = trim((string) ($data['area_name'] ?? '')) ?: $village->name;

        // Jika service_id dipilih dan service_name kosong, otomatis isi nama service
        if (!empty($data['service_id']) && empty($data['service_name'])) {
            $service = Service::find($data['service_id']);
            if ($service) {
                $data['service_name'] = $service->name;
            }
        }

        return $data;
    }

    /**
     * @return array<string, mixed>
     */
    private function validateHamlet(Request $request, ?VillageHamlet $existing = null): array
    {
        $data = $request->validate([
            'province_code' => 'nullable|digits:2|exists:indonesia_provinces,code',
            'regency_code'  => 'nullable|digits:4|exists:indonesia_regencies,code',
            'district_code' => 'nullable|digits:6|exists:indonesia_districts,code',
            'village_code'  => 'required|digits:10|exists:indonesia_villages,code',
            'service_coverage_id' => 'nullable|integer|exists:service_coverages,id',
            'name'          => 'required|string|min:2|max:150',
            'status'        => 'nullable|in:reachable,not_reachable',
            'latitude'      => 'nullable|numeric|between:-90,90|required_with:longitude',
            'longitude'     => 'nullable|numeric|between:-180,180|required_with:latitude',
            'notes'         => 'nullable|string|max:1000',
            'is_active'     => 'nullable|boolean',
        ]);

        $village = IndonesiaVillage::with(['district.regency.province'])->findOrFail($data['village_code']);
        $district = $village->district;
        $regency = $district?->regency;

        if (!empty($data['district_code']) && $village->district_code !== $data['district_code']) {
            throw ValidationException::withMessages([
                'village_code' => 'Desa/Kelurahan yang dipilih tidak berada di kecamatan tersebut.',
            ]);
        }
        if (!empty($data['regency_code']) && $district?->regency_code !== $data['regency_code']) {
            throw ValidationException::withMessages([
                'district_code' => 'Kecamatan yang dipilih tidak berada di kota/kabupaten tersebut.',
            ]);
        }
        if (!empty($data['province_code']) && $regency?->province_code !== $data['province_code']) {
            throw ValidationException::withMessages([
                'regency_code' => 'Kota/Kabupaten yang dipilih tidak berada di provinsi tersebut.',
            ]);
        }

        if (!empty($data['service_coverage_id'])) {
            $coverage = ServiceCoverage::find($data['service_coverage_id']);
            if ($coverage && $coverage->village_code && $coverage->village_code !== $village->code) {
                throw ValidationException::withMessages([
                    'service_coverage_id' => 'Data cakupan yang ditautkan bukan milik desa ini.',
                ]);
            }
        }

        $cleanName = trim($data['name']);
        $duplicateQuery = VillageHamlet::where('village_code', $village->code)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($cleanName)]);

        if ($existing) {
            $duplicateQuery->where('id', '!=', $existing->id);
        }

        if ($duplicateQuery->exists()) {
            throw ValidationException::withMessages([
                'name' => 'Nama dusun tersebut sudah terdaftar pada desa ini.',
            ]);
        }

        $latitude = $data['latitude'] ?? null;
        $longitude = $data['longitude'] ?? null;

        if ($latitude !== null && $longitude !== null) {
            $this->assertValidCoordinates($latitude, $longitude);

            // Marker baru atau koordinat yang dipindah wajib berada di dalam
            // batas desa menurut BIG. Bila batas belum tersedia, penyimpanan
            // tetap diizinkan agar data dusun tidak terhambat.
            $coordinatesChanged = $existing === null
                || (float) $existing->latitude !== (float) $latitude
                || (float) $existing->longitude !== (float) $longitude;

            if ($coordinatesChanged) {
                $this->assertInsideVillageBoundary($village, $latitude, $longitude);
            }

            $latitude = round((float) $latitude, 7);
            $longitude = round((float) $longitude, 7);
        } else {
            $latitude = null;
            $longitude = null;
        }

        return [
            'village_code' => $village->code,
            'service_coverage_id' => $data['service_coverage_id'] ?? null,
            'name' => $cleanName,
            'status' => $data['status'] ?? null,
            'latitude' => $latitude,
            'longitude' => $longitude,
            'notes' => isset($data['notes']) ? trim((string) $data['notes']) ?: null : null,
            'is_active' => array_key_exists('is_active', $data) ? (bool) $data['is_active'] : true,
        ];
    }

    private function assertValidCoordinates(mixed $latitude, mixed $longitude): void
    {
        if ($latitude === null || $longitude === null) {
            return;
        }

        $lat = (float) $latitude;
        $lng = (float) $longitude;

        if (abs($lat) < 0.000001 && abs($lng) < 0.000001) {
            throw ValidationException::withMessages([
                'latitude' => 'Koordinat (0, 0) tidak valid. Klik lokasi dusun pada peta atau kosongkan koordinat.',
            ]);
        }
    }

    /**
     * Tolak koordinat marker yang berada di luar polygon batas desa BIG.
     * Validasi dilewati bila BIG belum memiliki batas untuk desa tersebut.
     */
    private function assertInsideVillageBoundary(?IndonesiaVillage $village, mixed $latitude, mixed $longitude): void
    {
        if (! $village || $latitude === null || $longitude === null) {
            return;
        }

        $geometry = VillageBoundary::cachedGeometryFor((string) $village->code);

        if ($geometry === null) {
            return;
        }

        if (! VillageBoundary::contains($geometry, (float) $latitude, (float) $longitude)) {
            throw ValidationException::withMessages([
                'latitude' => 'Titik marker berada di luar batas administratif desa menurut BIG. Geser pin ke dalam area hijau pada peta.',
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function villageHamletPayload(string $villageCode): array
    {
        $village = IndonesiaVillage::with(['district.regency.province'])->findOrFail($villageCode);
        $hamlets = VillageHamlet::where('village_code', $villageCode)
            ->orderBy('name')
            ->get();

        $activeHamlets = $hamlets->where('is_active', true)->values();
        $villageBase = CoverageHierarchy::inheritedStatus('village', $villageCode);
        $effectiveStatus = CoverageHierarchy::resolve('village', $villageCode);

        return [
            'village' => [
                'code' => $village->code,
                'name' => $village->name,
                'type' => $village->type,
                'district_code' => $village->district?->code,
                'district' => $village->district?->name,
                'regency_code' => $village->district?->regency?->code,
                'city' => $village->district?->regency?->name,
                'province_code' => $village->district?->regency?->province?->code,
                'province' => $village->district?->regency?->province?->name,
            ],
            'hamlets' => $hamlets->map(
                fn (VillageHamlet $hamlet) => $hamlet->toMapPayload($villageBase)
            )->values()->all(),
            'summary' => VillageHamlet::summarize($activeHamlets, $villageBase),
            'hierarchy_status' => $effectiveStatus,
            'hierarchy_status_meta' => CoverageHierarchy::statusMeta($effectiveStatus),
            'base_status' => $villageBase,
        ];
    }

    /**
     * Daftar desa yang sudah memiliki data dusun untuk akses cepat di Admin Panel.
     *
     * @return array<int, array<string, mixed>>
     */
    private function queryManagedVillages(): array
    {
        $grouped = VillageHamlet::query()
            ->select('village_code')
            // Ringkasan cepat mengikuti aturan yang sama dengan halaman publik:
            // hanya dusun aktif yang dihitung sebagai total maupun titik peta.
            ->selectRaw('SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) as total_count')
            ->selectRaw("SUM(CASE WHEN is_active = 1 AND status = 'reachable' THEN 1 ELSE 0 END) as reachable_count")
            ->selectRaw("SUM(CASE WHEN is_active = 1 AND status = 'not_reachable' THEN 1 ELSE 0 END) as not_reachable_count")
            ->selectRaw('SUM(CASE WHEN is_active = 1 AND latitude IS NOT NULL AND longitude IS NOT NULL THEN 1 ELSE 0 END) as mapped_count')
            ->groupBy('village_code')
            ->get()
            ->keyBy('village_code');

        if ($grouped->isEmpty()) {
            return [];
        }

        return IndonesiaVillage::with(['district.regency.province'])
            ->whereIn('code', $grouped->keys())
            ->orderBy('name')
            ->get()
            ->map(function (IndonesiaVillage $village) use ($grouped) {
                $stats = $grouped->get($village->code);
                $reachable = (int) ($stats->reachable_count ?? 0);
                $notReachable = (int) ($stats->not_reachable_count ?? 0);
                $totalCount = (int) ($stats->total_count ?? 0);
                $unknown = max(0, $totalCount - $reachable - $notReachable);

                $overallStatus = match (true) {
                    $totalCount === 0 => 'no_data',
                    $unknown === 0 && $reachable === $totalCount => 'all_reachable',
                    $unknown === 0 && $notReachable === $totalCount => 'none_reachable',
                    $reachable > 0 || $unknown > 0 => 'partially_reachable',
                    default => 'none_reachable',
                };

                return [
                    'code' => $village->code,
                    'name' => $village->name,
                    'type' => $village->type,
                    'district_code' => $village->district?->code,
                    'district' => $village->district?->name,
                    'regency_code' => $village->district?->regency?->code,
                    'city' => $village->district?->regency?->name,
                    'province_code' => $village->district?->regency?->province?->code,
                    'province' => $village->district?->regency?->province?->name,
                    'total' => $totalCount,
                    'reachable' => $reachable,
                    'not_reachable' => $notReachable,
                    'unknown' => $unknown,
                    'mapped' => (int) ($stats->mapped_count ?? 0),
                    'overall_status' => $overallStatus,
                ];
            })
            ->values()
            ->all();
    }
}
