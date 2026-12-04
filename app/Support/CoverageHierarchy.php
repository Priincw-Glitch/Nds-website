<?php

namespace App\Support;

use App\Models\CoveragePolicy;
use App\Models\IndonesiaDistrict;
use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\VillageHamlet;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

/**
 * Aturan status jangkauan wilayah bertingkat.
 *
 * Status efektif sebuah wilayah ditentukan dari:
 * 1. pengaturan langsung wilayah itu, atau pengaturan induk terdekat;
 * 2. pengecualian (pengaturan langsung) pada wilayah turunannya.
 *
 * Bila seluruh bagian wilayah memiliki status yang sama, wilayah tampil hijau
 * (terjangkau) atau merah (belum terjangkau). Bila ada perbedaan, wilayah
 * tampil kuning (sebagian). Status tidak pernah diduplikasi ke semua turunan:
 * yang disimpan hanya pengaturan langsung, sisanya dihitung saat dibaca.
 */
class CoverageHierarchy
{
    public const LEVEL_PROVINCE = 'province';
    public const LEVEL_REGENCY = 'regency';
    public const LEVEL_DISTRICT = 'district';
    public const LEVEL_VILLAGE = 'village';

    public const STATUS_REACHABLE = CoveragePolicy::STATUS_REACHABLE;
    public const STATUS_NOT_REACHABLE = CoveragePolicy::STATUS_NOT_REACHABLE;
    public const STATUS_PARTIAL = CoveragePolicy::STATUS_PARTIAL;

    /** @var array<string, int> */
    private const CODE_LENGTHS = [
        self::LEVEL_PROVINCE => 2,
        self::LEVEL_REGENCY => 4,
        self::LEVEL_DISTRICT => 6,
        self::LEVEL_VILLAGE => 10,
    ];

    /** @var array<string, string> */
    private const LEVEL_LABELS = [
        self::LEVEL_PROVINCE => 'Provinsi',
        self::LEVEL_REGENCY => 'Kabupaten/Kota',
        self::LEVEL_DISTRICT => 'Kecamatan',
        self::LEVEL_VILLAGE => 'Desa/Kelurahan',
    ];

    /** @var array<string, string> */
    private const CHILD_LEVELS = [
        self::LEVEL_PROVINCE => self::LEVEL_REGENCY,
        self::LEVEL_REGENCY => self::LEVEL_DISTRICT,
        self::LEVEL_DISTRICT => self::LEVEL_VILLAGE,
    ];

    /**
     * Cache hasil warisan dalam satu request (dipakai saat menghitung banyak
     * wilayah anak tanpa query berulang).
     *
     * @var array<string, string|null>
     */
    private static array $inheritedMemo = [];

    /**
     * Cache status efektif per wilayah dalam satu request. Satu peta dapat
     * meminta status wilayah induk beberapa kali (badge, tooltip, statistik).
     *
     * @var array<string, string|null>
     */
    private static array $resolveMemo = [];

    public static function childLevel(string $level): ?string
    {
        return self::CHILD_LEVELS[$level] ?? null;
    }

    public static function levelForCode(string $code): ?string
    {
        $code = self::digits($code);

        return match (strlen($code)) {
            2 => self::LEVEL_PROVINCE,
            4 => self::LEVEL_REGENCY,
            6 => self::LEVEL_DISTRICT,
            10 => self::LEVEL_VILLAGE,
            default => null,
        };
    }

    public static function codeMatchesLevel(string $level, string $code): bool
    {
        $code = self::digits($code);
        $expected = self::CODE_LENGTHS[$level] ?? null;

        return $expected !== null && strlen($code) === $expected;
    }

    public static function levelLabel(string $level): string
    {
        return self::LEVEL_LABELS[$level] ?? ucfirst($level);
    }

    /**
     * Informasi wilayah resmi. Kode menjadi identitas, nama hanya untuk
     * tampilan; wilayah yang tidak ada di master tidak pernah dibuat-buat.
     *
     * @return array{level: string, code: string, name: string, type: string|null, label: string}|null
     */
    public static function region(string $level, string $code): ?array
    {
        $code = self::digits($code);

        $row = match ($level) {
            self::LEVEL_PROVINCE => IndonesiaProvince::find($code),
            self::LEVEL_REGENCY => IndonesiaRegency::find($code),
            self::LEVEL_DISTRICT => IndonesiaDistrict::find($code),
            self::LEVEL_VILLAGE => IndonesiaVillage::find($code),
            default => null,
        };

        if (! $row) {
            return null;
        }

        return [
            'level' => $level,
            'code' => (string) $row->code,
            'name' => (string) $row->name,
            'type' => $row->type ?? null,
            'label' => self::levelLabel($level),
        ];
    }

    /**
     * Rantai wilayah dari induk tertinggi sampai wilayah itu sendiri.
     *
     * @return array<int, array{level: string, code: string, name: string}>
     */
    public static function breadcrumb(string $level, string $code): array
    {
        $code = self::digits($code);
        $crumbs = [];

        foreach (array_reverse(self::ancestors($level, $code)) as [$ancestorLevel, $ancestorCode]) {
            $region = self::region($ancestorLevel, $ancestorCode);

            if ($region) {
                $crumbs[] = [
                    'level' => $ancestorLevel,
                    'code' => $ancestorCode,
                    'name' => $region['name'],
                ];
            }
        }

        return $crumbs;
    }

    /**
     * Wilayah anak langsung menurut master wilayah resmi, bukan hasil tebakan
     * dari polygon BIG. Polygon dengan kode yang cocok akan ditempelkan nanti;
     * anak tanpa polygon tetap tampil di daftar dengan penanda batas belum ada.
     *
     * @return Collection<int, array<string, mixed>>
     */
    public static function children(string $level, string $code): Collection
    {
        $code = self::digits($code);

        return match ($level) {
            self::LEVEL_PROVINCE => IndonesiaRegency::where('province_code', $code)
                ->orderBy('name')
                ->get(['code', 'name', 'type'])
                ->map(fn (IndonesiaRegency $row) => [
                    'level' => self::LEVEL_REGENCY,
                    'code' => (string) $row->code,
                    'name' => (string) $row->name,
                    'type' => $row->type,
                ]),
            self::LEVEL_REGENCY => IndonesiaDistrict::where('regency_code', $code)
                ->orderBy('name')
                ->get(['code', 'name', 'type'])
                ->map(fn (IndonesiaDistrict $row) => [
                    'level' => self::LEVEL_DISTRICT,
                    'code' => (string) $row->code,
                    'name' => (string) $row->name,
                    'type' => $row->type,
                ]),
            self::LEVEL_DISTRICT => IndonesiaVillage::where('district_code', $code)
                ->where('is_active', true)
                ->orderBy('name')
                ->get(['code', 'name', 'type'])
                ->map(fn (IndonesiaVillage $row) => [
                    'level' => self::LEVEL_VILLAGE,
                    'code' => (string) $row->code,
                    'name' => (string) $row->name,
                    'type' => $row->type,
                ]),
            self::LEVEL_VILLAGE => VillageHamlet::where('village_code', $code)
                ->active()
                ->orderBy('name')
                ->get(['id', 'village_code', 'name', 'status', 'latitude', 'longitude'])
                ->map(fn (VillageHamlet $hamlet) => [
                    'level' => 'hamlet',
                    'id' => $hamlet->id,
                    'code' => (string) $hamlet->id,
                    'name' => (string) $hamlet->name,
                    'type' => 'dusun',
                    'status' => $hamlet->status,
                    'latitude' => $hamlet->latitude,
                    'longitude' => $hamlet->longitude,
                ]),
            default => collect(),
        };
    }

    /**
     * Status warisan dari pengaturan langsung wilayah itu atau induk terdekat.
     * Null berarti belum ada pengaturan sama sekali.
     */
    public static function inheritedStatus(string $level, string $code): ?string
    {
        $code = self::digits($code);
        $memoKey = "{$level}:{$code}";

        if (array_key_exists($memoKey, self::$inheritedMemo)) {
            return self::$inheritedMemo[$memoKey];
        }

        $codes = array_column(self::ancestors($level, $code), 1);

        if ($codes === []) {
            return self::$inheritedMemo[$memoKey] = null;
        }

        $policies = CoveragePolicy::whereIn('region_code', $codes)->get();

        foreach (self::ancestors($level, $code) as [$ancestorLevel, $ancestorCode]) {
            $match = $policies->first(
                fn (CoveragePolicy $policy) => $policy->level === $ancestorLevel
                    && $policy->region_code === $ancestorCode
            );

            if ($match) {
                return self::$inheritedMemo[$memoKey] = $match->status;
            }
        }

        return self::$inheritedMemo[$memoKey] = null;
    }

    /**
     * Status efektif satu wilayah, memperhitungkan pengecualian di turunannya.
     */
    public static function resolve(string $level, string $code): ?string
    {
        $code = self::digits($code);
        $memoKey = "{$level}:{$code}";

        if (array_key_exists($memoKey, self::$resolveMemo)) {
            return self::$resolveMemo[$memoKey];
        }

        $base = self::inheritedStatus($level, $code);

        return self::$resolveMemo[$memoKey] = self::compute(
            $level,
            $base,
            $code,
            self::policiesUnder($code),
            self::hamletsUnder($code),
            $level === self::LEVEL_VILLAGE ? collect() : self::villagesUnder($code)
        );
    }

    /**
     * Status efektif seluruh wilayah anak dalam satu query batch.
     *
     * @return array<string, string|null> kode anak => status
     */
    public static function statusesForChildren(string $level, string $code): array
    {
        $code = self::digits($code);
        $parentBase = self::inheritedStatus($level, $code);
        $policies = self::policiesUnder($code);
        $hamlets = self::hamletsUnder($code);
        $villages = $level === self::LEVEL_VILLAGE ? collect() : self::villagesUnder($code);
        $children = self::children($level, $code);
        $statuses = [];

        // Kelompokkan desa sekali per tingkat agar setiap anak tidak memindai
        // seluruh desa di bawah induknya (provinsi bisa ribuan desa).
        $groupedVillages = null;
        if ($villages->isNotEmpty() && $children->isNotEmpty()) {
            $childLength = strlen((string) $children->first()['code']);
            $groupedVillages = $villages->groupBy(
                fn (IndonesiaVillage $village) => substr((string) $village->code, 0, $childLength)
            );
        }

        foreach ($children as $child) {
            $childLevel = $child['level'] === 'hamlet'
                ? 'hamlet'
                : (string) $child['level'];

            if ($childLevel === 'hamlet') {
                $statuses[$child['code']] = $child['status'] ?? $parentBase;
                continue;
            }

            $childCode = (string) $child['code'];
            $ownPolicy = $policies->get($childCode);
            $base = $ownPolicy?->status ?? $parentBase;

            $statuses[$childCode] = self::compute(
                $childLevel,
                $base,
                $childCode,
                $policies,
                $hamlets,
                $groupedVillages?->get($childCode) ?? $villages
            );
        }

        return $statuses;
    }

    /**
     * Status efektif dusun: pengaturan langsungnya, atau status desa.
     */
    public static function hamletStatus(VillageHamlet $hamlet, ?string $villageBase): ?string
    {
        return $hamlet->status ?? $villageBase;
    }

    public static function statusLabel(?string $status): string
    {
        return match ($status) {
            self::STATUS_REACHABLE => 'Terjangkau',
            self::STATUS_NOT_REACHABLE => 'Belum Terjangkau',
            self::STATUS_PARTIAL => 'Sebagian Terjangkau',
            default => 'Belum Ada Pengaturan',
        };
    }

    /**
     * Status ringkas untuk badge dan warna peta.
     *
     * @return array{status: string|null, label: string, tone: string}
     */
    public static function statusMeta(?string $status): array
    {
        return [
            'status' => $status,
            'label' => self::statusLabel($status),
            'tone' => match ($status) {
                self::STATUS_REACHABLE => 'green',
                self::STATUS_NOT_REACHABLE => 'red',
                self::STATUS_PARTIAL => 'yellow',
                default => 'neutral',
            },
        ];
    }

    /**
     * Data peta satu wilayah: anak-anaknya, status efektif tiap anak, dan
     * polygon BIG yang sudah diberi status. Dipakai bersama oleh Admin Panel
     * dan halaman publik agar keduanya menampilkan hasil yang sama.
     *
     * @return array<string, mixed>|null
     */
    public static function mapData(string $level, string $code): ?array
    {
        $code = self::digits($code);
        $region = self::region($level, $code);

        if ($region === null) {
            return null;
        }

        $statuses = self::statusesForChildren($level, $code);
        $children = self::children($level, $code)
            ->map(function (array $child) use ($statuses) {
                $key = (string) $child['code'];
                $status = $statuses[$key] ?? ($child['status'] ?? null);

                return [
                    ...$child,
                    'status' => $status,
                    'direct_status' => $child['level'] === 'hamlet' ? ($child['status'] ?? null) : null,
                    'status_label' => self::statusLabel($status),
                    'tone' => self::statusMeta($status)['tone'],
                ];
            })
            ->values()
            ->all();

        if ($level === self::LEVEL_VILLAGE) {
            $village = IndonesiaVillage::find($code);
            $boundary = $village ? VillageBoundary::forVillage($village) : null;
            $features = [];

            if (is_array($boundary) && ($boundary['available'] ?? false) && is_array($boundary['geojson'] ?? null)) {
                $villageStatus = self::resolve($level, $code);
                $features[] = [
                    'type' => 'Feature',
                    'properties' => [
                        'code' => $code,
                        'name' => $region['name'],
                        'level' => self::LEVEL_VILLAGE,
                        'status' => $villageStatus,
                        'status_label' => self::statusLabel($villageStatus),
                        'tone' => self::statusMeta($villageStatus)['tone'],
                    ],
                    'geometry' => $boundary['geojson'],
                ];
            }

            $geojson = [
                'type' => 'FeatureCollection',
                'features' => $features,
            ];
        } else {
            $boundary = VillageBoundary::childrenFor($level, $code);
            $features = is_array($boundary['geojson']['features'] ?? null)
                ? $boundary['geojson']['features']
                : [];

            foreach ($features as &$feature) {
                $featureCode = (string) ($feature['properties']['code'] ?? '');
                $status = $statuses[$featureCode] ?? null;
                $feature['properties']['status'] = $status;
                $feature['properties']['status_label'] = self::statusLabel($status);
                $feature['properties']['tone'] = self::statusMeta($status)['tone'];
            }
            unset($feature);

            $geojson = [
                'type' => 'FeatureCollection',
                'features' => $features,
            ];
        }

        $bounds = is_array($boundary['bounds'] ?? null) ? $boundary['bounds'] : null;
        $available = (bool) ($boundary['available'] ?? false);
        $polygonCodes = array_values(array_filter(array_map(
            fn (array $feature) => (string) ($feature['properties']['code'] ?? ''),
            $geojson['features']
        )));

        return [
            'region' => $region,
            'level' => $level,
            'code' => $code,
            'child_level' => self::childLevel($level),
            'breadcrumb' => self::breadcrumb($level, $code),
            'effective_status' => self::resolve($level, $code),
            'status_meta' => self::statusMeta(self::resolve($level, $code)),
            'children' => array_map(function (array $child) use ($polygonCodes) {
                if ($child['level'] === 'hamlet') {
                    return $child + ['has_polygon' => false];
                }

                return $child + ['has_polygon' => in_array((string) $child['code'], $polygonCodes, true)];
            }, $children),
            'stats' => self::stats(array_column($children, 'status')),
            'boundary' => [
                'available' => $available,
                'bounds' => $bounds,
                'message' => $boundary['message'] ?? 'Batas wilayah dari Badan Informasi Geospasial (BIG) belum tersedia.',
                'source' => VillageBoundary::SOURCE,
                'attribution' => VillageBoundary::ATTRIBUTION,
                'child_count' => count($children),
                'polygon_count' => count($geojson['features']),
            ],
            'geojson' => $geojson,
            'attribution' => VillageBoundary::ATTRIBUTION,
        ];
    }

    /**
     * @param  array<int, string|null>  $statuses
     * @return array<string, int>
     */
    public static function stats(array $statuses): array
    {
        $stats = [
            'total' => count($statuses),
            self::STATUS_REACHABLE => 0,
            self::STATUS_NOT_REACHABLE => 0,
            self::STATUS_PARTIAL => 0,
            'unset' => 0,
        ];

        foreach ($statuses as $status) {
            if ($status === null || $status === '') {
                $stats['unset']++;
            } elseif (isset($stats[$status])) {
                $stats[$status]++;
            }
        }

        return $stats;
    }

    /**
     * Versi cache publik. Menaikkan versi membuat cache lama otomatis tidak
     * dipakai lagi, tanpa perlu menghapus ribuan kunci satu per satu.
     */
    public static function cacheVersion(): string
    {
        return (string) Cache::get(CoveragePolicy::VERSION_CACHE_KEY, '0');
    }

    public static function villageCacheKey(string $villageCode): string
    {
        return "coverage:village:{$villageCode}:v".self::cacheVersion();
    }

    /**
     * @return array<int, array{0: string, 1: string}> terdekat lebih dulu
     */
    public static function ancestors(string $level, string $code): array
    {
        $code = self::digits($code);
        $order = [self::LEVEL_VILLAGE, self::LEVEL_DISTRICT, self::LEVEL_REGENCY, self::LEVEL_PROVINCE];
        $start = array_search($level, $order, true);

        if ($start === false || ! self::codeMatchesLevel($level, $code)) {
            return [];
        }

        $chain = [];

        foreach (array_slice($order, $start) as $ancestorLevel) {
            $length = self::CODE_LENGTHS[$ancestorLevel];
            $ancestorCode = substr($code, 0, $length);

            if (strlen($ancestorCode) === $length) {
                $chain[] = [$ancestorLevel, $ancestorCode];
            }
        }

        return $chain;
    }

    /**
     * Hitung status dari basis warisan + pengaturan di bawahnya.
     *
     * @param  Collection<string, CoveragePolicy>  $policies  seluruh policy di bawah prefix
     * @param  Collection<int, VillageHamlet>  $hamlets  dusun aktif di bawah prefix
     */
    private static function compute(
        string $level,
        ?string $base,
        string $prefix,
        Collection $policies,
        Collection $hamlets,
        Collection $villages
    ): ?string {
        if ($level === self::LEVEL_VILLAGE) {
            $rows = $hamlets->filter(
                fn (VillageHamlet $hamlet) => str_starts_with((string) $hamlet->village_code, $prefix)
            );

            if ($rows->isEmpty()) {
                return $base;
            }

            $effective = $rows->map(fn (VillageHamlet $hamlet) => $hamlet->status ?? $base);

            if ($effective->contains(null)) {
                // Sebagian dusun belum punya status dan desa juga belum punya
                // pengaturan: cakupan belum bisa disimpulkan.
                $known = $effective->filter()->unique()->values();

                return $known->isEmpty() ? null : self::STATUS_PARTIAL;
            }

            // Status langsung desa juga ikut dibandingkan: desa yang ditandai
            // belum terjangkau tetapi memiliki dusun pengecualian terjangkau
            // adalah cakupan sebagian, bukan salah satu status ekstrem.
            $distinct = $effective
                ->push($base)
                ->filter()
                ->unique()
                ->values();

            return $distinct->count() === 1
                ? (string) $distinct->first()
                : self::STATUS_PARTIAL;
        }

        return self::aggregateDescendants($prefix, $base, $policies, $hamlets, $villages);
    }

    /**
     * Agregasi status wilayah induk dari status efektif setiap desa di
     * bawahnya, bukan dari nilai policy mentah. Dengan begitu override yang
     * dikembalikan ke status induk tidak salah dianggap "sebagian".
     *
     * Desa yang belum memiliki data membuat wilayah induk tetap "sebagian":
     * data yang belum tersedia tidak boleh diklaim terjangkau maupun tidak.
     */
    private static function aggregateDescendants(
        string $prefix,
        ?string $base,
        Collection $policies,
        Collection $hamlets,
        Collection $villages
    ): ?string {
        $rows = $villages->filter(
            fn (IndonesiaVillage $village) => str_starts_with((string) $village->code, $prefix)
        );

        if ($rows->isNotEmpty()) {
            $statuses = $rows->map(
                fn (IndonesiaVillage $village) => self::villageEffectiveStatus(
                    (string) $village->code,
                    $base,
                    $policies,
                    $hamlets
                )
            );

            return self::aggregateStatuses($statuses);
        }

        // Wilayah tanpa desa pada master: warisi basis induk bila ada. Tanpa
        // basis, status hanya dapat disimpulkan dari pengaturan yang tersedia.
        if ($base !== null) {
            return $base;
        }

        $known = $policies
            ->filter(fn (CoveragePolicy $policy) => strlen((string) $policy->region_code) > strlen($prefix)
                && str_starts_with((string) $policy->region_code, $prefix))
            ->pluck('status')
            ->merge(
                $hamlets
                    ->filter(fn (VillageHamlet $hamlet) => str_starts_with((string) $hamlet->village_code, $prefix))
                    ->pluck('status')
                    ->filter()
            )
            ->filter()
            ->unique();

        return self::aggregateStatuses($known);
    }

    /**
     * @param  Collection<int, string|null>  $statuses
     */
    private static function aggregateStatuses(Collection $statuses): ?string
    {
        $statuses = $statuses->values();

        if ($statuses->isEmpty()) {
            return null;
        }

        $known = $statuses->filter(fn (?string $status) => $status !== null && $status !== '');

        if ($known->isEmpty()) {
            return null;
        }

        $distinct = $known->unique();

        if ($distinct->count() > 1) {
            return self::STATUS_PARTIAL;
        }

        // Masih ada wilayah turunan tanpa data: jangan klaim hijau/merah penuh.
        if ($known->count() !== $statuses->count()) {
            return self::STATUS_PARTIAL;
        }

        return (string) $distinct->first();
    }

    /**
     * Status efektif satu desa dari policy terdekat dan pengecualian dusun.
     */
    private static function villageEffectiveStatus(
        string $villageCode,
        ?string $base,
        Collection $policies,
        Collection $hamlets
    ): ?string {
        $inherited = $base;

        foreach ([10 => $villageCode, 6 => substr($villageCode, 0, 6), 4 => substr($villageCode, 0, 4), 2 => substr($villageCode, 0, 2)] as $code) {
            $policy = $policies->get($code);

            if ($policy) {
                $inherited = $policy->status;
                break;
            }
        }

        $rows = $hamlets->filter(
            fn (VillageHamlet $hamlet) => (string) $hamlet->village_code === $villageCode
        );

        if ($rows->isEmpty()) {
            return $inherited;
        }

        $effective = $rows->map(fn (VillageHamlet $hamlet) => $hamlet->status ?? $inherited);

        if ($effective->contains(null)) {
            $known = $effective->filter()->unique();

            return $known->isEmpty() ? null : self::STATUS_PARTIAL;
        }

        $distinct = $effective
            ->push($inherited)
            ->filter()
            ->unique();

        return $distinct->count() === 1
            ? (string) $distinct->first()
            : self::STATUS_PARTIAL;
    }

    /**
     * @return Collection<int, IndonesiaVillage>
     */
    private static function villagesUnder(string $prefix): Collection
    {
        return IndonesiaVillage::query()
            ->where('is_active', true)
            ->where('district_code', 'like', $prefix.'%')
            ->get(['code', 'district_code']);
    }

    /**
     * @return Collection<string, CoveragePolicy>
     */
    private static function policiesUnder(string $prefix): Collection
    {
        return CoveragePolicy::where('region_code', 'like', $prefix.'%')
            ->get()
            ->keyBy('region_code');
    }

    /**
     * @return Collection<int, VillageHamlet>
     */
    private static function hamletsUnder(string $prefix): Collection
    {
        return VillageHamlet::query()
            ->active()
            ->where('village_code', 'like', $prefix.'%')
            ->get(['id', 'village_code', 'status', 'name', 'latitude', 'longitude']);
    }

    public static function flushMemo(): void
    {
        self::$inheritedMemo = [];
        self::$resolveMemo = [];
    }

    private static function digits(string $value): string
    {
        return preg_replace('/\D+/', '', $value) ?? '';
    }
}
