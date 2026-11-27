<?php

namespace App\Support;

use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Membaca dan mengakhiri sesi web dari tabel sessions (driver database).
 * Token Sanctum dikelola terpisah di model User; keduanya memang dua
 * mekanisme yang berbeda.
 */
class UserSessionManager
{
    public static function table(): string
    {
        return (string) config('session.table', 'sessions');
    }

    public static function available(): bool
    {
        return config('session.driver') === 'database';
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public static function forUser(User $user, ?string $currentSessionId = null): array
    {
        if (! self::available()) {
            return [];
        }

        return DB::table(self::table())
            ->where('user_id', $user->id)
            ->orderByDesc('last_activity')
            ->get()
            ->map(function ($session) use ($currentSessionId) {
                return [
                    'id' => $session->id,
                    'ip_address' => $session->ip_address,
                    'user_agent' => $session->user_agent,
                    'browser' => DeviceInfo::browser($session->user_agent),
                    'platform' => DeviceInfo::platform($session->user_agent),
                    'device' => DeviceInfo::label($session->user_agent),
                    'login_at' => self::loginAt($session->payload)?->toIso8601String(),
                    'last_activity_at' => Carbon::createFromTimestamp((int) $session->last_activity)->toIso8601String(),
                    'is_current' => $currentSessionId !== null && hash_equals((string) $session->id, (string) $currentSessionId),
                ];
            })
            ->values()
            ->all();
    }

    public static function findForUser(User $user, string $sessionId): ?object
    {
        if (! self::available()) {
            return null;
        }

        return DB::table(self::table())
            ->where('user_id', $user->id)
            ->where('id', $sessionId)
            ->first();
    }

    public static function terminate(User $user, string $sessionId): bool
    {
        if (! self::available()) {
            return false;
        }

        return DB::table(self::table())
            ->where('user_id', $user->id)
            ->where('id', $sessionId)
            ->delete() > 0;
    }

    public static function terminateAll(User $user, ?string $exceptSessionId = null): int
    {
        if (! self::available()) {
            return 0;
        }

        $query = DB::table(self::table())->where('user_id', $user->id);

        if ($exceptSessionId !== null) {
            $query->where('id', '!=', $exceptSessionId);
        }

        return $query->delete();
    }

    /**
     * Session payload menyimpan timestamp login Laravel di key
     * `login_web_*`. Payload tidak pernah dikirim ke frontend; hanya
     * timestamp-nya yang dibaca.
     */
    protected static function loginAt(?string $payload): ?CarbonInterface
    {
        if (! $payload) {
            return null;
        }

        $decoded = base64_decode($payload, true);

        if ($decoded === false) {
            return null;
        }

        $data = @unserialize($decoded, ['allowed_classes' => false]);

        if (! is_array($data)) {
            return null;
        }

        foreach ($data as $key => $value) {
            if (is_string($key) && str_starts_with($key, 'login_web_') && is_numeric($value)) {
                return Carbon::createFromTimestamp((int) $value);
            }
        }

        return null;
    }

    public static function currentSessionId(Request $request): ?string
    {
        return $request->hasSession() ? $request->session()->getId() : null;
    }
}
