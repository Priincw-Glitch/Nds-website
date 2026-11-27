<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Inertia;
use Inertia\Response;

class AuthController extends Controller
{
    private const MAX_ATTEMPTS = 5;

    private const DECAY_SECONDS = 900;

    /**
     * Show the login page
     */
    public function showLogin(Request $request): Response|RedirectResponse
    {
        if ($request->user()) {
            return $this->redirectByUserRole($request->user());
        }

        return Inertia::render('Login', [
            'status' => session('status'),
        ]);
    }

    /**
     * Handle login request. Satu halaman untuk Admin dan Customer; identifier
     * boleh email atau username.
     */
    public function login(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'login' => ['nullable', 'string', 'max:255'],
            'email' => ['nullable', 'string', 'max:255'],
            'password' => ['required', 'string'],
            'remember' => ['nullable', 'boolean'],
        ]);

        // Field `email` tetap diterima untuk kompatibilitas form/klien lama.
        $identifier = trim((string) ($data['login'] ?? $data['email'] ?? ''));

        if ($identifier === '') {
            return back()->withErrors([
                'login' => 'Email atau username wajib diisi.',
            ])->onlyInput('login');
        }

        $ipKey = 'login:ip:' . $request->ip();
        $accountKey = 'login:account:' . hash('sha256', mb_strtolower($identifier));

        if (RateLimiter::tooManyAttempts($ipKey, self::MAX_ATTEMPTS)
            || RateLimiter::tooManyAttempts($accountKey, self::MAX_ATTEMPTS)) {
            $seconds = max(
                RateLimiter::availableIn($ipKey),
                RateLimiter::availableIn($accountKey),
            );

            return back()->withErrors([
                'login' => 'Terlalu banyak percobaan masuk. Silakan coba lagi dalam ' . $this->humanDuration($seconds) . '.',
            ])->onlyInput('login');
        }

        // Rate limit dihitung per IP dan per akun sehingga penyerang tidak bisa
        // melewati batas hanya dengan mengganti identifier.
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
                'Percobaan login gagal.',
                $user,
                ['identifier' => $identifier, 'reason' => 'invalid_credentials'],
                null,
                $request,
            );

            return back()->withErrors([
                'login' => 'Email/username atau kata sandi salah.',
            ])->onlyInput('login');
        }

        if (! $user->canLogin()) {
            RateLimiter::hit($ipKey, self::DECAY_SECONDS);
            RateLimiter::hit($accountKey, self::DECAY_SECONDS);

            ActivityLog::record(
                'login_failed',
                'Login ditolak karena status akun tidak mengizinkan akses.',
                $user,
                ['identifier' => $identifier, 'reason' => 'account_unavailable', 'status' => $user->status],
                null,
                $request,
            );

            // Pesan tidak menyebut status spesifik agar tidak membocorkan
            // kondisi akun kepada pihak yang mencoba menebak.
            return back()->withErrors([
                'login' => 'Akun Anda tidak dapat digunakan saat ini. Silakan hubungi administrator NDS.',
            ])->onlyInput('login');
        }

        Auth::login($user, $request->boolean('remember'));
        $request->session()->regenerate();
        $request->session()->put('auth_login_at', now()->timestamp);

        RateLimiter::clear($ipKey);
        RateLimiter::clear($accountKey);

        $user->forceFill([
            'last_login_at' => now(),
            'last_login_ip' => $request->ip(),
        ])->save();

        ActivityLog::record(
            'login_success',
            'Login berhasil.',
            $user,
            ['role' => $user->role],
            $user,
            $request,
        );

        return $this->redirectByUserRole($user);
    }

    /**
     * Handle logout
     */
    public function logout(Request $request): RedirectResponse
    {
        $user = $request->user();

        if ($user) {
            ActivityLog::record('logout', 'Pengguna keluar dari sesi web.', $user, [], $user, $request);
        }

        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login');
    }

    /**
     * Redirect user based on their role. Status sudah divalidasi sebelum
     * sesi dibuat, sehingga tidak ada celah akses tidak sah di sini.
     */
    protected function redirectByUserRole($user): RedirectResponse
    {
        if ($user->isAdmin()) {
            return redirect()->route('admin.dashboard');
        }

        if ($user->isCustomer()) {
            if (! $user->isActive()) {
                Auth::logout();

                return redirect()->route('login')->with(
                    'error',
                    'Akun Anda tidak dapat digunakan saat ini. Silakan hubungi administrator NDS.',
                );
            }

            return redirect()->route('customer.dashboard');
        }

        Auth::logout();

        return redirect()->route('login')->with('error', 'Anda tidak memiliki akses ke sistem.');
    }

    private function humanDuration(int $seconds): string
    {
        if ($seconds < 60) {
            return $seconds . ' detik';
        }

        return (int) ceil($seconds / 60) . ' menit';
    }
}
