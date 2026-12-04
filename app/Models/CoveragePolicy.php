<?php

namespace App\Models;

use App\Support\CoverageHierarchy;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Cache;

/**
 * Pengaturan jangkauan langsung untuk satu wilayah administratif.
 *
 * Baris hanya dibuat saat admin memilih status eksplisit. Wilayah tanpa baris
 * mewarisi status induk terdekat, sehingga perubahan status provinsi otomatis
 * berlaku ke seluruh wilayah di bawahnya tanpa menduplikasi data.
 */
class CoveragePolicy extends Model
{
    public const LEVEL_PROVINCE = 'province';
    public const LEVEL_REGENCY = 'regency';
    public const LEVEL_DISTRICT = 'district';
    public const LEVEL_VILLAGE = 'village';

    public const STATUS_REACHABLE = 'reachable';
    public const STATUS_NOT_REACHABLE = 'not_reachable';
    public const STATUS_PARTIAL = 'partial';

    public const VERSION_CACHE_KEY = 'coverage:policy:version';

    protected $fillable = [
        'level',
        'region_code',
        'status',
        'notes',
    ];

    protected static function booted(): void
    {
        $invalidate = function (): void {
            CoverageHierarchy::flushMemo();
            Cache::forget('home_data');
            Cache::forever(
                self::VERSION_CACHE_KEY,
                now()->format('YmdHisv').'-'.bin2hex(random_bytes(3))
            );
        };

        static::saved($invalidate);
        static::deleted($invalidate);
    }
}
