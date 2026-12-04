<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use App\Support\CoverageHierarchy;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

class VillageHamlet extends Model
{
    use HasFactory;

    public const STATUS_REACHABLE = 'reachable';
    public const STATUS_NOT_REACHABLE = 'not_reachable';

    protected $fillable = [
        'village_code',
        'service_coverage_id',
        'name',
        'latitude',
        'longitude',
        'status',
        'notes',
        'is_active',
    ];

    protected $casts = [
        'latitude' => 'float',
        'longitude' => 'float',
        'is_active' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::saved(function (self $hamlet): void {
            self::flushCacheForVillage($hamlet->village_code);
            $originalCode = $hamlet->getOriginal('village_code');
            if ($originalCode && $originalCode !== $hamlet->village_code) {
                self::flushCacheForVillage($originalCode);
            }
        });

        static::deleted(function (self $hamlet): void {
            self::flushCacheForVillage($hamlet->village_code);
        });
    }

    public static function flushCacheForVillage(?string $villageCode = null): void
    {
        CoverageHierarchy::flushMemo();
        Cache::forget('home_data');
        if ($villageCode) {
            Cache::forget("coverage:village:{$villageCode}");
            Cache::forget(CoverageHierarchy::villageCacheKey($villageCode));
        }
    }

    public function village(): BelongsTo
    {
        return $this->belongsTo(IndonesiaVillage::class, 'village_code', 'code');
    }

    public function serviceCoverage(): BelongsTo
    {
        return $this->belongsTo(ServiceCoverage::class, 'service_coverage_id');
    }

    public function scopeActive($query)
    {
        return $query->where('is_active', true);
    }

    public function isReachable(): bool
    {
        return $this->status === self::STATUS_REACHABLE;
    }

    /**
     * Status yang dipakai peta: pengaturan langsung, atau status desa bila
     * dusun dibiarkan mewarisi.
     */
    public function effectiveStatus(?string $villageStatus = null): ?string
    {
        return $this->status ?? $villageStatus;
    }

    public function hasValidCoordinates(): bool
    {
        if ($this->latitude === null || $this->longitude === null) {
            return false;
        }

        if (!is_finite($this->latitude) || !is_finite($this->longitude)) {
            return false;
        }

        if ($this->latitude < -90 || $this->latitude > 90) {
            return false;
        }

        if ($this->longitude < -180 || $this->longitude > 180) {
            return false;
        }

        // Koordinat (0, 0) berada di Samudra Atlantik dan menandakan input kosong.
        if (abs($this->latitude) < 0.000001 && abs($this->longitude) < 0.000001) {
            return false;
        }

        return true;
    }

    /**
     * Ringkasan status jangkauan dusun untuk satu desa. Status dusun yang null
     * mengikuti `$villageStatus` (status warisan desa), sehingga perubahan
     * status desa langsung terlihat tanpa menulis ulang setiap dusun.
     *
     * @param  Collection<int, self>  $hamlets
     * @return array<string, mixed>
     */
    public static function summarize(Collection $hamlets, ?string $villageStatus = null): array
    {
        $total = $hamlets->count();
        $reachable = $hamlets->filter(
            fn (self $hamlet) => $hamlet->effectiveStatus($villageStatus) === self::STATUS_REACHABLE
        )->count();
        $notReachable = $hamlets->filter(
            fn (self $hamlet) => $hamlet->effectiveStatus($villageStatus) === self::STATUS_NOT_REACHABLE
        )->count();
        $unknown = $total - $reachable - $notReachable;
        $mapped = $hamlets->filter(fn (self $hamlet) => $hamlet->hasValidCoordinates())->count();
        $unmapped = $total - $mapped;

        $overallStatus = match (true) {
            $total === 0 => 'no_data',
            $unknown === 0 && $reachable === $total => 'all_reachable',
            $unknown === 0 && $notReachable === $total => 'none_reachable',
            $reachable > 0 => 'partially_reachable',
            $unknown > 0 => 'partially_reachable',
            default => 'none_reachable',
        };

        $overallLabel = match ($overallStatus) {
            'all_reachable' => 'Seluruhnya Terjangkau',
            'partially_reachable' => 'Sebagian Terjangkau',
            'none_reachable' => 'Belum Terjangkau',
            default => 'Belum Ada Data Dusun',
        };

        return [
            'total' => $total,
            'reachable' => $reachable,
            'not_reachable' => $notReachable,
            'unknown' => $unknown,
            'mapped' => $mapped,
            'unmapped' => $unmapped,
            'overall_status' => $overallStatus,
            'overall_label' => $overallLabel,
        ];
    }

    /**
     * Format data dusun yang aman untuk ditampilkan di peta publik maupun admin.
     *
     * @return array<string, mixed>
     */
    public function toMapPayload(?string $villageStatus = null): array
    {
        $hasCoordinates = $this->hasValidCoordinates();
        $effectiveStatus = $this->effectiveStatus($villageStatus);

        return [
            'id' => $this->id,
            'village_code' => $this->village_code,
            'service_coverage_id' => $this->service_coverage_id,
            'name' => $this->name,
            'status' => $effectiveStatus,
            'direct_status' => $this->status,
            'inherited' => $this->status === null,
            'status_label' => $effectiveStatus === self::STATUS_REACHABLE
                ? 'Terjangkau'
                : ($effectiveStatus === self::STATUS_NOT_REACHABLE ? 'Belum Terjangkau' : 'Belum Ada Pengaturan'),
            'is_reachable' => $effectiveStatus === self::STATUS_REACHABLE,
            'latitude' => $hasCoordinates ? round((float) $this->latitude, 7) : null,
            'longitude' => $hasCoordinates ? round((float) $this->longitude, 7) : null,
            'has_coordinates' => $hasCoordinates,
            'notes' => $this->notes,
            'is_active' => $this->is_active,
        ];
    }
}
