<?php

namespace App\Support;

use App\Models\IndonesiaVillage;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Sumber tunggal geometri batas administratif desa/kelurahan: dataset batas
 * desa Badan Informasi Geospasial (BIG) yang dipublikasikan sebagai layanan
 * ArcGIS REST. Tidak ada polygon yang digambar sendiri — bila desa tidak ada
 * pada dataset BIG, hasilnya `available: false` dan peta berjalan tanpa batas.
 *
 * Permintaan dikirim dari server (CSP situs hanya mengizinkan `connect-src`
 * ke origin sendiri), disederhanakan di sisi BIG agar payload peta ringan, dan
 * disimpan di cache per wilayah karena batas administratif jarang berubah.
 *
 * Selain batas satu desa, kelas ini juga mengambil polygon seluruh wilayah
 * anak (kabupaten/kota dalam provinsi, kecamatan dalam kabupaten, desa dalam
 * kecamatan) untuk peta jangkauan bertingkat di Admin Panel dan halaman publik.
 */
class VillageBoundary
{
    public const SOURCE = 'Badan Informasi Geospasial (BIG)';

    public const ATTRIBUTION = 'Sumber: Badan Informasi Geospasial (BIG)';

    /**
     * Cache proses dalam satu request agar validasi beberapa marker tidak
     * memanggil cache store berulang kali.
     *
     * @var array<string, array<string, mixed>|null>
     */
    private static array $memo = [];

    /**
     * Ambil batas desa. Null berarti layanan BIG tidak dapat dihubungi
     * (pemanggil sebaiknya menjawab 502), berbeda dengan `available: false`
     * yang berarti BIG tidak memiliki batas untuk desa tersebut.
     *
     * @return array<string, mixed>|null
     */
    public static function forVillage(IndonesiaVillage $village): ?array
    {
        $code = (string) $village->code;

        if ($code === '') {
            return null;
        }

        if (array_key_exists($code, self::$memo)) {
            return self::$memo[$code];
        }

        $cacheKey = "coverage:boundary:big:v1:{$code}";
        $cached = Cache::get($cacheKey);

        if (is_array($cached)) {
            $cached['cached'] = true;

            return self::$memo[$code] = $cached;
        }

        $result = self::fetch($village);

        if ($result === null) {
            return self::$memo[$code] = null;
        }

        // Batas desa hampir tidak berubah: hasil tersedia di-cache lama. Desa
        // yang belum ada di dataset BIG di-cache singkat karena bisa menyusul.
        Cache::put(
            $cacheKey,
            $result,
            $result['available'] ? now()->addDays(30) : now()->addHours(6)
        );

        return self::$memo[$code] = $result;
    }

    /**
     * Geometri batas yang sudah tersimpan di cache, tanpa memanggil BIG.
     * Dipakai validasi saat menyimpan marker agar penyimpanan tidak menunggu
     * permintaan jaringan; peta Admin sudah memuat batas lebih dulu sehingga
     * cache untuk desa yang sedang diedit umumnya tersedia.
     *
     * @return array<string, mixed>|null
     */
    public static function cachedGeometryFor(string $villageCode): ?array
    {
        $cached = Cache::get("coverage:boundary:big:v1:{$villageCode}");

        if (! is_array($cached) || ($cached['available'] ?? false) !== true) {
            return null;
        }

        $geometry = $cached['geojson'] ?? null;

        return is_array($geometry) ? $geometry : null;
    }

    /**
     * Batas seluruh wilayah anak dari BIG untuk peta administratif bertingkat.
     *
     * - province → polygon kabupaten/kota (34 untuk Sumatera Utara)
     * - regency  → polygon kecamatan
     * - district → polygon desa/kelurahan
     *
     * Null berarti layanan BIG gagal dihubungi; `available: false` berarti BIG
     * tidak memiliki data batas untuk wilayah tersebut. Tidak ada polygon
     * perkiraan yang dibuat saat data tidak tersedia.
     *
     * @return array<string, mixed>|null
     */
    public static function childrenFor(string $level, string $code): ?array
    {
        $config = self::CHILD_LAYERS[$level] ?? null;

        if ($config === null) {
            return null;
        }

        $code = self::digits($code);
        $expectedLength = ['province' => 2, 'regency' => 4, 'district' => 6][$level] ?? 0;

        if (strlen($code) !== $expectedLength) {
            return null;
        }

        $cacheKey = "coverage:boundary:big:children:v1:{$level}:{$code}";
        $cached = Cache::get($cacheKey);

        if (is_array($cached)) {
            $cached['cached'] = true;

            return $cached;
        }

        $result = self::fetchChildren($level, $code, $config);

        if ($result === null) {
            return null;
        }

        Cache::put(
            $cacheKey,
            $result,
            $result['available'] ? now()->addDays(30) : now()->addHours(6)
        );

        return $result;
    }

    /**
     * Batas satu wilayah (provinsi/kabupaten/kecamatan/desa) dalam format PUM.
     */
    public static function pumCodeFor(string $level, string $code): ?string
    {
        $code = self::digits($code);

        return match ($level) {
            'province' => strlen($code) === 2 ? $code : null,
            'regency' => strlen($code) === 4
                ? substr($code, 0, 2).'.'.substr($code, 2, 2)
                : null,
            'district' => strlen($code) === 6
                ? substr($code, 0, 2).'.'.substr($code, 2, 2).'.'.substr($code, 4, 2)
                : null,
            'village' => self::pumCode($code),
            default => null,
        };
    }

    /**
     * @param  array{service: string, where_field: string, code_field: string, name_field: string, child_level: string, child_length: int, precision: int, offset: string}  $config
     * @return array<string, mixed>|null
     */
    private static function fetchChildren(string $level, string $code, array $config): ?array
    {
        $pumCode = self::pumCodeFor($level, $code);

        if ($pumCode === null) {
            return null;
        }

        try {
            $response = Http::withHeaders([
                'User-Agent' => 'NDS-Website/1.0 ('.config('app.url').')',
                'Accept' => 'application/json',
            ])
                ->connectTimeout(6)
                ->timeout(30)
                ->get($config['service'], [
                    'where' => "{$config['where_field']}='{$pumCode}'",
                    'outFields' => "{$config['code_field']},{$config['name_field']}",
                    'returnGeometry' => 'true',
                    'outSR' => '4326',
                    'geometryPrecision' => (string) $config['precision'],
                    // Wilayah anak ditampilkan sebagai overview, bukan untuk
                    // mengukur jarak: simplifikasi wajar menjaga payload tetap
                    // ringan saat provinsi berisi puluhan polygon.
                    'maxAllowableOffset' => $config['offset'],
                    'f' => 'geojson',
                ]);
        } catch (Throwable) {
            return null;
        }

        if (! $response->successful()) {
            return null;
        }

        $payload = $response->json();

        if (! is_array($payload) || isset($payload['error'])) {
            return null;
        }

        $features = is_array($payload['features'] ?? null) ? $payload['features'] : [];
        $grouped = [];
        $pointCount = 0;

        foreach ($features as $feature) {
            if (! is_array($feature)) {
                continue;
            }

            $properties = is_array($feature['properties'] ?? null) ? $feature['properties'] : [];
            $childCode = self::digits((string) (self::property($properties, $config['code_field']) ?? ''));

            if (strlen($childCode) !== $config['child_length']) {
                continue;
            }

            $geometry = $feature['geometry'] ?? null;

            if (! is_array($geometry)) {
                continue;
            }

            $polygons = self::polygons($geometry);

            if ($polygons === []) {
                continue;
            }

            $name = trim((string) (self::property($properties, $config['name_field']) ?? ''));
            $grouped[$childCode] ??= [
                'code' => $childCode,
                'name' => $name !== '' ? $name : $childCode,
                'polygons' => [],
            ];

            foreach ($polygons as $polygon) {
                $grouped[$childCode]['polygons'][] = $polygon;
                $pointCount += count($polygon[0]);
            }
        }

        if ($grouped === []) {
            return [
                'available' => false,
                'level' => $level,
                'code' => $code,
                'child_level' => $config['child_level'],
                'pum_code' => $pumCode,
                'geojson' => null,
                'bounds' => null,
                'child_count' => 0,
                'point_count' => 0,
                'source' => self::SOURCE,
                'attribution' => self::ATTRIBUTION,
                'message' => 'Batas wilayah anak untuk wilayah ini belum tersedia pada dataset Badan Informasi Geospasial (BIG).',
                'cached' => false,
            ];
        }

        $geoJsonFeatures = [];
        $allPolygons = [];

        foreach ($grouped as $child) {
            $allPolygons = [...$allPolygons, ...$child['polygons']];
            $geoJsonFeatures[] = [
                'type' => 'Feature',
                'properties' => [
                    'code' => $child['code'],
                    'name' => $child['name'],
                    'level' => $config['child_level'],
                    'parent_level' => $level,
                    'parent_code' => $code,
                    'pum_code' => self::pumCodeFor($config['child_level'], $child['code']),
                ],
                'geometry' => self::toGeoJson($child['polygons']),
            ];
        }

        return [
            'available' => true,
            'level' => $level,
            'code' => $code,
            'child_level' => $config['child_level'],
            'pum_code' => $pumCode,
            'geojson' => [
                'type' => 'FeatureCollection',
                'features' => $geoJsonFeatures,
            ],
            'bounds' => self::bounds($allPolygons),
            'child_count' => count($geoJsonFeatures),
            'point_count' => $pointCount,
            'source' => self::SOURCE,
            'attribution' => self::ATTRIBUTION,
            'message' => 'Batas wilayah dari Badan Informasi Geospasial (BIG).',
            'cached' => false,
        ];
    }

    /**
     * Endpoint BIG untuk polygon anak per tingkat wilayah.
     *
     * BATAS_WILAYAH/13 dipakai untuk kabupaten/kota karena layanan
     * BATAS_KABKOTA_AR menolak query atribut, sedangkan kecamatan dan desa
     * memakai layanan khusus terbaru edisi Juni 2026.
     *
     * @var array<string, array{service: string, where_field: string, code_field: string, name_field: string, child_level: string, child_length: int, precision: int, offset: string}>
     */
    private const CHILD_LAYERS = [
        'province' => [
            'service' => 'https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer/13/query',
            'where_field' => 'kdppum',
            'code_field' => 'kdpkab',
            'name_field' => 'namobj',
            'child_level' => 'regency',
            'child_length' => 4,
            'precision' => 5,
            'offset' => '0.0012',
        ],
        'regency' => [
            'service' => 'https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_KECAMATAN_AR/MapServer/0/query',
            'where_field' => 'KDPKAB',
            'code_field' => 'KDCPUM',
            'name_field' => 'NAMOBJ',
            'child_level' => 'district',
            'child_length' => 6,
            'precision' => 5,
            'offset' => '0.0008',
        ],
        'district' => [
            'service' => 'https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_DESAKEL_AR/MapServer/0/query',
            'where_field' => 'KDCPUM',
            'code_field' => 'KDEPUM',
            'name_field' => 'NAMOBJ',
            'child_level' => 'village',
            'child_length' => 10,
            'precision' => 6,
            'offset' => '0.0004',
        ],
    ];

    /**
     * Ambil nilai atribut tanpa bergantung pada kapitalisasi: layanan ArcGIS
     * mengembalikan nama field GeoJSON dalam huruf kecil, sedangkan layanan
     * lain mengembalikan huruf besar.
     */
    private static function property(?array $properties, string $key): ?string
    {
        if ($properties === null) {
            return null;
        }

        foreach ([$key, strtolower($key), strtoupper($key)] as $candidate) {
            if (array_key_exists($candidate, $properties)) {
                $value = $properties[$candidate];

                return is_scalar($value) ? (string) $value : null;
            }
        }

        return null;
    }

    private static function digits(string $value): string
    {
        return preg_replace('/\D+/', '', $value) ?? '';
    }

    /**
     * Apakah titik (lat, lng) berada di dalam geometri desa. Lubang (mis. enclave
     * atau area tidak terdefinisi) dihormati.
     *
     * @param  array<string, mixed>  $geometry
     */
    public static function contains(array $geometry, float $lat, float $lng): bool
    {
        foreach (self::polygons($geometry) as [$outer, $holes]) {
            if (! self::pointInRing($lat, $lng, $outer)) {
                continue;
            }

            $insideHole = false;
            foreach ($holes as $hole) {
                if (self::pointInRing($lat, $lng, $hole)) {
                    $insideHole = true;
                    break;
                }
            }

            if (! $insideHole) {
                return true;
            }
        }

        return false;
    }

    /**
     * Kode desa NDS (10 digit, mis. 1101012001) menjadi format PUM BIG
     * (provinsi.kabupaten.kecamatan.desa = 2.2.2.4, mis. 11.01.01.2001).
     */
    public static function pumCode(string $villageCode): ?string
    {
        if (! preg_match('/^\d{10}$/', $villageCode)) {
            return null;
        }

        return substr($villageCode, 0, 2)
            .'.'.substr($villageCode, 2, 2)
            .'.'.substr($villageCode, 4, 2)
            .'.'.substr($villageCode, 6, 4);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function fetch(IndonesiaVillage $village): ?array
    {
        $pumCode = self::pumCode((string) $village->code);

        if ($pumCode === null) {
            return null;
        }

        try {
            $response = Http::withHeaders([
                'User-Agent' => 'NDS-Website/1.0 ('.config('app.url').')',
                'Accept' => 'application/json',
            ])
                ->connectTimeout(6)
                ->timeout(20)
                ->get(self::endpoint(), [
                    // Kode PUM adalah kunci paling presisi: satu desa = satu
                    // kode, sehingga batas desa bernama sama tidak tertukar.
                    'where' => "KDEPUM='{$pumCode}'",
                    'outFields' => 'NAMOBJ,KDEPUM,WADMKD,WADMKC,WADMKK,WADMPR,TIPADM,LUASWH',
                    'returnGeometry' => 'true',
                    'outSR' => '4326',
                    'geometryPrecision' => '6',
                    // ~11 meter: cukup detail untuk batas desa 1:10.000, tetapi
                    // memangkas jumlah verteks agar payload peta tidak membengkak.
                    'maxAllowableOffset' => '0.0001',
                    'f' => 'geojson',
                ]);
        } catch (Throwable) {
            return null;
        }

        if (! $response->successful()) {
            return null;
        }

        $payload = $response->json();

        if (! is_array($payload) || isset($payload['error'])) {
            return null;
        }

        $features = is_array($payload['features'] ?? null) ? $payload['features'] : [];

        $polygons = [];
        $properties = null;
        $pointCount = 0;

        foreach ($features as $feature) {
            if (! is_array($feature)) {
                continue;
            }

            $featureProperties = $feature['properties'] ?? null;

            // Pastikan fitur benar-benar milik kode desa yang diminta.
            $featureCode = self::property($featureProperties, 'KDEPUM');

            if ($featureCode !== null && self::digits((string) $featureCode) !== self::digits($pumCode)) {
                continue;
            }

            $geometry = $feature['geometry'] ?? null;

            if (! is_array($geometry)) {
                continue;
            }

            foreach (self::polygons($geometry) as [$outer, $holes]) {
                $polygons[] = [$outer, $holes];
                $pointCount += count($outer);
            }

            $properties ??= is_array($featureProperties) ? $featureProperties : null;
        }

        if ($polygons === []) {
            return self::unavailable($village, $pumCode, 'Batas administratif desa ini belum tersedia pada dataset batas desa Badan Informasi Geospasial (BIG). Marker dusun tetap dapat dipasang, tetapi validasi di dalam batas desa belum dapat dilakukan.');
        }

        $bounds = self::bounds($polygons);

        if ($bounds === null) {
            return self::unavailable($village, $pumCode, 'Geometri batas desa dari BIG tidak dapat dibaca. Marker dusun tetap dapat dipasang tanpa validasi batas desa.');
        }

        // Desa di Indonesia membentang beberapa kilometer. Geometri lebih luas
        // dari ~2 derajat hampir pasti bukan batas satu desa.
        if (($bounds['north'] - $bounds['south']) > 2 || ($bounds['east'] - $bounds['west']) > 2) {
            return self::unavailable($village, $pumCode, 'Geometri batas desa dari BIG tidak sesuai ukuran desa sehingga tidak ditampilkan. Marker dusun tetap dapat dipasang tanpa validasi batas desa.');
        }

        $name = trim((string) (
            self::property($properties, 'WADMKD')
            ?? self::property($properties, 'NAMOBJ')
            ?? $village->name
        ));
        $hierarchy = array_values(array_filter([
            $name,
            self::property($properties, 'WADMKC'),
            self::property($properties, 'WADMKK'),
            self::property($properties, 'WADMPR'),
        ], fn ($value) => is_string($value) && trim($value) !== ''));

        return [
            'available' => true,
            'village_code' => $village->code,
            'village_name' => $village->name,
            'name' => $name !== '' ? $name : $village->name,
            'display_name' => implode(', ', $hierarchy),
            'pum_code' => $pumCode,
            'admin_level' => 7,
            'geojson' => $polygons === [] ? null : self::toGeoJson($polygons),
            'bounds' => $bounds,
            'point_count' => $pointCount,
            'source' => self::SOURCE,
            'attribution' => self::ATTRIBUTION,
            'message' => 'Batas administratif desa dari Badan Informasi Geospasial (BIG). Marker dusun divalidasi agar berada di dalam area hijau.',
            'cached' => false,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private static function unavailable(IndonesiaVillage $village, string $pumCode, string $message): array
    {
        return [
            'available' => false,
            'village_code' => $village->code,
            'village_name' => $village->name,
            'pum_code' => $pumCode,
            'geojson' => null,
            'bounds' => null,
            'source' => self::SOURCE,
            'attribution' => self::ATTRIBUTION,
            'message' => $message,
            'cached' => false,
        ];
    }

    private static function endpoint(): string
    {
        return (string) config(
            'services.big.boundary_url',
            'https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_DESAKEL_AR/MapServer/0/query'
        );
    }

    /**
     * Normalisasi geometri ArcGIS/GeoJSON menjadi daftar poligon berisi cincin
     * luar dan lubang, dengan koordinat 2 dimensi [lng, lat] (BIG mengirim Z=0).
     *
     * @param  array<string, mixed>  $geometry
     * @return array<int, array{0: array<int, array{0: float, 1: float}>, 1: array<int, array<int, array{0: float, 1: float}>>}>
     */
    private static function polygons(array $geometry): array
    {
        $type = $geometry['type'] ?? null;
        $coordinates = $geometry['coordinates'] ?? null;

        if (! is_array($coordinates)) {
            return [];
        }

        $rawPolygons = match ($type) {
            'Polygon' => [$coordinates],
            'MultiPolygon' => $coordinates,
            default => [],
        };

        $result = [];

        foreach ($rawPolygons as $polygon) {
            if (! is_array($polygon) || $polygon === []) {
                continue;
            }

            $outer = self::ring($polygon[0] ?? null);

            if ($outer === null) {
                continue;
            }

            $holes = [];

            foreach (array_slice($polygon, 1) as $hole) {
                $normalized = self::ring($hole);

                if ($normalized !== null) {
                    $holes[] = $normalized;
                }
            }

            $result[] = [$outer, $holes];
        }

        return $result;
    }

    /**
     * @return array<int, array{0: float, 1: float}>|null
     */
    private static function ring(mixed $ring): ?array
    {
        if (! is_array($ring)) {
            return null;
        }

        $points = [];

        foreach ($ring as $point) {
            if (! is_array($point) || count($point) < 2) {
                continue;
            }

            $lng = (float) $point[0];
            $lat = (float) $point[1];

            if (! is_finite($lng) || ! is_finite($lat)) {
                continue;
            }

            if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
                continue;
            }

            $points[] = [round($lng, 6), round($lat, 6)];
        }

        return count($points) >= 3 ? $points : null;
    }

    /**
     * @param  array<int, array{0: array<int, array{0: float, 1: float}>, 1: array<int, array<int, array{0: float, 1: float}>>}>  $polygons
     * @return array<string, mixed>
     */
    private static function toGeoJson(array $polygons): array
    {
        if (count($polygons) === 1) {
            [$outer, $holes] = $polygons[0];

            return [
                'type' => 'Polygon',
                'coordinates' => [$outer, ...$holes],
            ];
        }

        return [
            'type' => 'MultiPolygon',
            'coordinates' => array_map(
                fn (array $polygon) => [$polygon[0], ...$polygon[1]],
                $polygons
            ),
        ];
    }

    /**
     * @param  array<int, array{0: array<int, array{0: float, 1: float}>, 1: array<int, array<int, array{0: float, 1: float}>>}>  $polygons
     * @return array{north: float, south: float, east: float, west: float}|null
     */
    private static function bounds(array $polygons): ?array
    {
        $north = $south = $east = $west = null;

        foreach ($polygons as [$outer, $holes]) {
            foreach ([$outer, ...$holes] as $ring) {
                foreach ($ring as [$lng, $lat]) {
                    $north = $north === null ? $lat : max($north, $lat);
                    $south = $south === null ? $lat : min($south, $lat);
                    $east = $east === null ? $lng : max($east, $lng);
                    $west = $west === null ? $lng : min($west, $lng);
                }
            }
        }

        if ($north === null || $south === null || $east === null || $west === null) {
            return null;
        }

        return compact('north', 'south', 'east', 'west');
    }

    /**
     * @param  array<int, array{0: float, 1: float}>  $ring
     */
    private static function pointInRing(float $lat, float $lng, array $ring): bool
    {
        $inside = false;
        $count = count($ring);

        for ($i = 0, $j = $count - 1; $i < $count; $j = $i++) {
            [$xi, $yi] = $ring[$i];
            [$xj, $yj] = $ring[$j];

            if (($yi > $lat) === ($yj > $lat)) {
                continue;
            }

            $intersectLng = (($xj - $xi) * ($lat - $yi)) / ($yj - $yi) + $xi;

            if ($lng < $intersectLng) {
                $inside = ! $inside;
            }
        }

        return $inside;
    }

    /**
     * Bersihkan memo proses (dipakai pada test).
     */
    public static function flushMemo(): void
    {
        self::$memo = [];
    }
}
