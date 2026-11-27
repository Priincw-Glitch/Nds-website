<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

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

    /** Label jenis dari kode Kemendagri: segmen 1xxx kelurahan, 2xxx desa. */
    public function getTypeLabelAttribute(): string
    {
        return $this->type === 'kelurahan' ? 'Kelurahan' : 'Desa';
    }
}
