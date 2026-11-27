<?php

namespace App\Events;

use App\Models\ActivityLog;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Aktivitas baru tercatat. Channel private `admin.activity` hanya untuk Admin,
 * sehingga Detail Pelanggan bisa menampilkan aktivitas baru tanpa refresh.
 */
class ActivityLogged implements ShouldBroadcast
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(public ActivityLog $activity)
    {
    }

    public function broadcastOn(): array
    {
        return [new PrivateChannel('admin.activity')];
    }

    public function broadcastAs(): string
    {
        return 'ActivityLogged';
    }

    /**
     * Hanya field yang sudah tampil di panel. IP dan user agent tidak ikut
     * karena tidak dibutuhkan UI real-time dan lebih baik tetap di halaman
     * riwayat lengkap.
     */
    public function broadcastWith(): array
    {
        $activity = $this->activity->loadMissing('user:id,name,email', 'actor:id,name');

        return [
            'id' => $activity->id,
            'action' => $activity->action,
            'action_label' => ActivityLog::labelFor($activity->action),
            'description' => $activity->description,
            'customer' => $activity->user ? [
                'id' => $activity->user->id,
                'name' => $activity->user->name,
                'email' => $activity->user->email,
            ] : null,
            'actor' => $activity->actor?->name,
            'created_at' => $activity->created_at?->toIso8601String(),
        ];
    }
}
