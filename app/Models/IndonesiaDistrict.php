<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class IndonesiaDistrict extends Model
{
    public $incrementing = false;
    protected $primaryKey = 'code';
    protected $keyType = 'string';
    public $timestamps = false;

    protected $fillable = ['code', 'regency_code', 'name', 'type', 'is_active', 'source', 'source_version'];

    protected $casts = [
        'is_active' => 'boolean',
    ];

    public function regency(): BelongsTo
    {
        return $this->belongsTo(IndonesiaRegency::class, 'regency_code', 'code');
    }

    public function villages(): HasMany
    {
        return $this->hasMany(IndonesiaVillage::class, 'district_code', 'code');
    }
}
