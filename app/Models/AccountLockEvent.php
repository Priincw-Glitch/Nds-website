<?php

namespace App\Models;

use App\Support\AccountLockReason;
use Illuminate\Database\Eloquent\Model;

class AccountLockEvent extends Model
{
    protected $fillable = [
        'user_id',
        'admin_id',
        'action',
        'reason_code',
        'reason',
        'note',
    ];

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function admin()
    {
        return $this->belongsTo(User::class, 'admin_id');
    }

    public function reasonLabel(): ?string
    {
        return AccountLockReason::label($this->reason_code);
    }
}
