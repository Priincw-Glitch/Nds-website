<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use App\Support\UserSessionManager;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<\Database\Factories\UserFactory> */
    use HasApiTokens, HasFactory, Notifiable;

    /**
     * The attributes that are mass assignable.
     *
     * @var list<string>
     */
    protected $fillable = [
        'name',
        'email',
        'username',
        'password',
        'role',
        'phone',
        'avatar',
        'status',
        'last_self_password_change_at',
        'last_admin_password_reset_at',
        'last_admin_password_reset_by',
        'locked_at',
        'lock_reason_code',
        'lock_reason',
        'lock_note',
        'status_changed_at',
        'status_changed_by',
        'last_login_at',
        'last_login_ip',
    ];

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'last_self_password_change_at' => 'datetime',
            'last_admin_password_reset_at' => 'datetime',
            'locked_at' => 'datetime',
            'status_changed_at' => 'datetime',
            'last_login_at' => 'datetime',
        ];
    }

    /**
     * Check if user is admin
     */
    public function isAdmin(): bool
    {
        return $this->role === 'admin';
    }

    /**
     * Check if user is customer
     */
    public function isCustomer(): bool
    {
        return $this->role === 'customer';
    }

    /**
     * Check if user account is active
     */
    public function isActive(): bool
    {
        return $this->status === 'active';
    }

    public function isLocked(): bool
    {
        return $this->status === 'locked';
    }

    public function isInactive(): bool
    {
        return $this->status === 'inactive';
    }

    /**
     * Hanya akun aktif dengan role yang dikenal yang boleh masuk. Status admin
     * tidak diperiksa di middleware agar kesalahan konfigurasi tidak mengunci
     * seluruh Admin Panel, tetapi login tetap mensyaratkan akun aktif.
     */
    public function canLogin(): bool
    {
        return $this->isActive() && in_array($this->role, ['admin', 'customer'], true);
    }

    /**
     * Tanggal perubahan password mandiri berikutnya, atau null bila belum
     * pernah mengubah sendiri (langsung boleh).
     */
    public function selfPasswordChangeAvailableAt(): ?Carbon
    {
        return $this->last_self_password_change_at?->copy()->addDays(30);
    }

    public function canChangeOwnPassword(): bool
    {
        $availableAt = $this->selfPasswordChangeAvailableAt();

        return $availableAt === null || $availableAt->isPast();
    }

    public function terminateAllSessions(): int
    {
        return UserSessionManager::terminateAll($this);
    }

    public function revokeAllTokens(): int
    {
        return $this->tokens()->delete();
    }

    /**
     * Sesi web dan token mobile adalah dua mekanisme terpisah; keduanya harus
     * diakhiri saat password berubah atau akun dikunci.
     */
    public function terminateAllAuthentication(): void
    {
        $this->terminateAllSessions();
        $this->revokeAllTokens();
    }

    public function accountLockEvents()
    {
        return $this->hasMany(AccountLockEvent::class)->latest();
    }

    public function lastAdminPasswordResetBy()
    {
        return $this->belongsTo(User::class, 'last_admin_password_reset_by');
    }

    /**
     * Get the customer profile
     */
    public function customerProfile()
    {
        return $this->hasOne(CustomerProfile::class);
    }

    /**
     * Get customer services
     */
    public function customerServices()
    {
        return $this->hasMany(CustomerService::class);
    }

    /**
     * Promos assigned to this customer by Admin
     */
    public function promoPurchases()
    {
        return $this->hasMany(PromoPurchase::class);
    }

    /**
     * Get support tickets
     */
    public function supportTickets()
    {
        return $this->hasMany(SupportTicket::class);
    }

    /**
     * Get ticket messages
     */
    public function ticketMessages()
    {
        return $this->hasMany(TicketMessage::class);
    }

    /**
     * Get notifications
     */
    public function notifications()
    {
        return $this->hasMany(Notification::class)->orderBy('created_at', 'desc');
    }

    /**
     * Get unread notifications count
     */
    public function unreadNotificationsCount(): int
    {
        return $this->notifications()->where('is_read', false)->count();
    }

    /**
     * Get activity logs
     */
    public function activityLogs()
    {
        return $this->hasMany(ActivityLog::class);
    }

    /**
     * Aktivitas yang dilakukan pengguna ini sebagai admin.
     */
    public function performedActivities()
    {
        return $this->hasMany(ActivityLog::class, 'actor_id');
    }
}
