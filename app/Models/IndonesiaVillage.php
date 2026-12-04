<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class IndonesiaVillage extends Model
{
    public $incrementing = false;
    protected $primaryKey = 'code';
    protected $keyType = 'string';
    public $timestamps = false;

    protected $fillable = [
        'code',
        'district_code',
        'name',
        'type',
        'is_active',
        'source',
        'source_version',
    ];

    protected $casts = [
        'is_active' => 'boolean',
    ];

    public function district(): BelongsTo
    {
        return $this->belongsTo(IndonesiaDistrict::class, 'district_code', 'code');
    }

    public function hamlets(): HasMany
    {
        return $this->hasMany(VillageHamlet::class, 'village_code', 'code');
    }

    public function serviceCoverages(): HasMany
    {
        return $this->hasMany(ServiceCoverage::class, 'village_code', 'code');
    }

    /** Label jenis dari kode Kemendagri: segmen 1xxx kelurahan, 2xxx desa. */
    public function getTypeLabelAttribute(): string
    {
        return $this->type === 'kelurahan' ? 'Kelurahan' : 'Desa';
    }
}
