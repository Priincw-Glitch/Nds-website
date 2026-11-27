<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;

/**
 * Autentikasi API mobile (Sanctum): satu titik login untuk admin dan
 * pelanggan. Aturan identifier, status, dan rate limit sama dengan login web.
 */
class AuthController extends Controller
{
    private const MAX_ATTEMPTS = 5;

    private const DECAY_SECONDS = 900;

    public function login(Request $request): JsonResponse
    {
        $data = $request->validate([
            'login' => ['nullable', 'string', 'max:255'],
            'email' => ['nullable', 'string', 'max:255'],
            'password' => ['required', 'string'],
            'device_name' => ['nullable', 'string', 'max:255'],
        ]);

        $identifier = trim((string) ($data['login'] ?? $data['email'] ?? ''));

        if ($identifier === '') {
            throw ValidationException::withMessages([
                'login' => ['Email atau username wajib diisi.'],
            ]);
        }

        $ipKey = 'api-login:ip:' . $request->ip();
        $accountKey = 'api-login:account:' . hash('sha256', mb_strtolower($identifier));

        if (RateLimiter::tooManyAttempts($ipKey, self::MAX_ATTEMPTS)
            || RateLimiter::tooManyAttempts($accountKey, self::MAX_ATTEMPTS)) {
            $seconds = max(
                RateLimiter::availableIn($ipKey),
                RateLimiter::availableIn($accountKey),
            );

            return response()->json([
                'message' => 'Terlalu banyak percobaan masuk. Silakan coba lagi nanti.',
                'retry_after' => $seconds,
            ], 429);
        }

        $user = User::query()
            ->where(function ($query) use ($identifier) {
                $query->where('email', $identifier)->orWhere('username', $identifier);
            })
            ->first();

        if (! $user || ! Hash::check((string) $data['password'], $user->password)) {
            RateLimiter::hit($ipKey, self::DECAY_SECONDS);
            RateLimiter::hit($accountKey, self::DECAY_SECONDS);

            ActivityLog::record(
                'login_failed',
                'Percobaan login API gagal.',
                $user,
                ['identifier' => $identifier, 'reason' => 'invalid_credentials', 'channel' => 'mobile'],
                null,
                $request,
            );

            throw ValidationException::withMessages([
                'login' => ['Email/username atau kata sandi salah.'],
            ]);
        }

        if (! $user->canLogin()) {
            RateLimiter::hit($ipKey, self::DECAY_SECONDS);
            RateLimiter::hit($accountKey, self::DECAY_SECONDS);

            ActivityLog::record(
                'login_failed',
                'Login API ditolak karena status akun tidak mengizinkan akses.',
                $user,
                ['identifier' => $identifier, 'reason' => 'account_unavailable', 'status' => $user->status, 'channel' => 'mobile'],
                null,
                $request,
            );

            throw ValidationException::withMessages([
                'login' => ['Akun Anda tidak dapat digunakan saat ini. Silakan hubungi administrator NDS.'],
            ]);
        }

        RateLimiter::clear($ipKey);
        RateLimiter::clear($accountKey);

        $user->forceFill([
            'last_login_at' => now(),
            'last_login_ip' => $request->ip(),
        ])->save();

        $token = $user->createToken($data['device_name'] ?? 'nds-mobile');

        ActivityLog::record(
            'login_success',
            'Login berhasil melalui aplikasi mobile.',
            $user,
            ['role' => $user->role, 'channel' => 'mobile'],
            $user,
            $request,
        );

        $user->load('customerProfile');

        return response()->json([
            'token' => $token->plainTextToken,
            'user' => new UserResource($user),
        ]);
    }

    public function me(Request $request): UserResource
    {
        return new UserResource($request->user()->load('customerProfile'));
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();

        ActivityLog::record('logout', 'Pengguna keluar dari aplikasi mobile.', $user, ['channel' => 'mobile'], $user, $request);

        $user->currentAccessToken()?->delete();

        return response()->json(['message' => 'Logout berhasil.']);
    }
}
