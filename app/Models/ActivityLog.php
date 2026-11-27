<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class ActivityLog extends Model
{
    use HasFactory;

    /**
     * Label jenis aktivitas yang dipakai panel Admin, baik di halaman
     * Riwayat Aktivitas maupun di Detail Pelanggan.
     */
    public const ACTION_LABELS = [
        'login_success' => 'Login berhasil',
        'login_failed' => 'Login gagal',
        'logout' => 'Logout',
        'session_terminated' => 'Pemutusan sesi',
        'password_change_self' => 'Ubah password mandiri',
        'password_reset_self' => 'Reset password via email',
        'admin_password_reset' => 'Reset password oleh Admin',
        'admin_password_change' => 'Admin ubah password sendiri',
        'account_locked' => 'Akun dikunci',
        'account_unlocked' => 'Kunci akun dibuka',
        'account_status_changed' => 'Perubahan status akun',
        'lock_reason_updated' => 'Alasan penguncian diubah',
        'customer_created' => 'Customer dibuat',
        'customer_updated' => 'Data customer diubah',
        'customer_service_created' => 'Layanan pelanggan ditambahkan',
        'customer_service_updated' => 'Layanan pelanggan diubah',
        'customer_service_deleted' => 'Layanan pelanggan dihapus',
    ];

    protected $fillable = [
        'user_id',
        'actor_id',
        'action',
        'model_type',
        'model_id',
        'description',
        'properties',
        'ip_address',
        'user_agent',
    ];

    protected $casts = [
        'properties' => 'array',
    ];

    public static function labelFor(string $action): string
    {
        return self::ACTION_LABELS[$action] ?? $action;
    }

    /**
     * Siarkan setiap aktivitas baru ke Admin yang sedang membuka panel.
     * Dikirim lewat queue: gangguan Reverb tidak boleh menggagalkan alur
     * login atau perubahan data yang sedang mencatat aktivitas.
     */
    protected static function booted(): void
    {
        static::created(function (self $activity) {
            $broadcast = function () use ($activity) {
                try {
                    event(new \App\Events\ActivityLogged($activity));
                } catch (\Throwable $e) {
                    report($e);
                }
            };

            // Aktivitas sering dicatat di dalam transaksi. Tunggu commit agar
            // transaksi yang dibatalkan tidak sempat muncul di panel Admin.
            if (\Illuminate\Support\Facades\DB::transactionLevel() > 0) {
                \Illuminate\Support\Facades\DB::afterCommit($broadcast);
            } else {
                $broadcast();
            }
        });
    }

    /**
     * Get the user (subject) of the activity
     */
    public function user()
    {
        return $this->belongsTo(User::class);
    }

    /**
     * Get the admin/user who performed the action
     */
    public function actor()
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    /**
     * Get the related model
     */
    public function subject()
    {
        return $this->morphTo('model');
    }

    /**
     * Log an activity performed by the currently authenticated user.
     */
    public static function log(string $action, string $description, $model = null, array $properties = []): self
    {
        $request = request();
        $actorId = Auth::id();

        return static::create([
            'user_id' => $actorId,
            'actor_id' => $actorId,
            'action' => $action,
            'model_type' => $model ? get_class($model) : null,
            'model_id' => $model ? $model->id : null,
            'description' => $description,
            'properties' => $properties ?: null,
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 1000) ?: null,
        ]);
    }

    /**
     * Catat aktivitas dengan subjek dan pelaku terpisah. Tidak pernah
     * menyimpan password, token, atau payload sesi.
     */
    public static function record(
        string $action,
        string $description,
        ?User $subject = null,
        array $properties = [],
        ?User $actor = null,
        ?Request $request = null,
    ): self {
        $request ??= request();
        $actor ??= Auth::user();

        return static::create([
            'user_id' => $subject?->id,
            'actor_id' => $actor?->id,
            'action' => $action,
            'model_type' => $subject ? $subject::class : null,
            'model_id' => $subject?->id,
            'description' => $description,
            'properties' => $properties ?: null,
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 1000) ?: null,
        ]);
    }
}
