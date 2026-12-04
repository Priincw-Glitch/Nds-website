<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ServiceCoverage extends Model
{
    use HasFactory;

    protected static function booted(): void
    {
        static::saved(function (self $coverage): void {
            VillageHamlet::flushCacheForVillage($coverage->village_code);
            $originalCode = $coverage->getOriginal('village_code');
            if ($originalCode && $originalCode !== $coverage->village_code) {
                VillageHamlet::flushCacheForVillage($originalCode);
            }
        });

        static::deleted(function (self $coverage): void {
            VillageHamlet::flushCacheForVillage($coverage->village_code);
        });
    }

    protected $fillable = [
        'area_name',
        'city',
        'district',
        'province',
        'province_code',
        'regency_code',
        'district_code',
        'village_code',
        'service_id',
        'service_name',
        'status',
        'notes',
        'is_active',
    ];

    protected $casts = [
        'is_active' => 'boolean',
    ];

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }

    public function village(): BelongsTo
    {
        return $this->belongsTo(IndonesiaVillage::class, 'village_code', 'code');
    }

    public function hamlets(): HasMany
    {
        return $this->hasMany(VillageHamlet::class, 'service_coverage_id');
    }

    public function scopeActive($query)
    {
        return $query->where('is_active', true);
    }

    public function scopeSearchLocation($query, string $term)
    {
        $term = trim($term);
        return $query->where(function ($q) use ($term) {
            $q->where('area_name', 'LIKE', "%{$term}%")
              ->orWhere('city', 'LIKE', "%{$term}%")
              ->orWhere('district', 'LIKE', "%{$term}%")
              ->orWhere('province', 'LIKE', "%{$term}%");
        });
    }
}
