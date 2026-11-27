<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\User;
use App\Support\PasswordResetLink;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Inertia\Inertia;
use Inertia\Response;

class PasswordResetController extends Controller
{
    /**
     * Show the forgot password page
     */
    public function requestForm(): Response
    {
        return Inertia::render('Auth/ForgotPassword', [
            'status' => session('status'),
        ]);
    }

    /**
     * Send the reset link to the registered active email
     */
    public function sendLink(Request $request): RedirectResponse
    {
        $request->validate([
            'email' => ['required', 'email'],
        ]);

        $email = (string) $request->input('email');
        $customer = User::where('email', $email)->where('role', 'customer')->first();

        // Jatah perubahan password mandiri Customer adalah 30 hari. Tautan
        // tidak dikirim sebelum periode itu berakhir, dan tanggal tersedia
        // dihitung oleh backend.
        if ($customer && ! $customer->canChangeOwnPassword()) {
            $availableAt = $customer->selfPasswordChangeAvailableAt();

            return back()->withErrors([
                'email' => 'Perubahan password belum tersedia saat ini. Anda dapat mengajukan perubahan password kembali pada '
                    . $availableAt->copy()->locale('id')->translatedFormat('j F Y') . '.',
            ])->onlyInput('email');
        }

        // Password reset harus gagal jelas saat SMTP menolak pesan; lihat
        // App\Support\PasswordResetLink.
        $status = PasswordResetLink::send($email);

        if ($status === null) {
            return back()->withErrors([
                'email' => 'Terjadi kendala saat mengirim email reset kata sandi. Silakan coba beberapa saat lagi.',
            ]);
        }

        if ($status === Password::RESET_THROTTLED) {
            return back()->withErrors([
                'email' => __('passwords.throttled') ?: 'Silakan tunggu sebelum mencoba lagi.',
            ]);
        }

        // Pesan respons sengaja netral: tidak membuka siapa yang terdaftar.
        return back()->with('status', 'Jika email tersebut terdaftar, tautan reset password telah dikirim. Silakan periksa inbox atau folder spam.');
    }

    /**
     * Show the reset password page
     */
    public function resetForm(Request $request, string $token): Response
    {
        return Inertia::render('Auth/ResetPassword', [
            'token' => $token,
            'email' => $request->query('email', ''),
        ]);
    }

    /**
     * Finish the password reset. Reset lewat tautan email dihitung sebagai
     * perubahan password mandiri Customer.
     */
    public function reset(Request $request): RedirectResponse
    {
        $request->validate([
            'token' => ['required'],
            'email' => ['required', 'email'],
            'password' => ['required', 'confirmed', \Illuminate\Validation\Rules\Password::defaults()],
        ]);

        $status = Password::reset(
            $request->only('email', 'password', 'password_confirmation', 'token'),
            function (User $user, string $password) {
                $attributes = ['password' => Hash::make($password)];

                if ($user->isCustomer()) {
                    $attributes['last_self_password_change_at'] = now();
                }

                $user->forceFill($attributes)->save();
            }
        );

        if ($status === Password::PASSWORD_RESET) {
            $user = User::where('email', $request->input('email'))->first();

            if ($user) {
                // Password berubah: sesi web dan token mobile lama tidak boleh
                // bisa dipakai lagi.
                $user->terminateAllAuthentication();

                ActivityLog::record(
                    'password_reset_self',
                    'Customer mereset password melalui tautan email.',
                    $user,
                    ['method' => 'email_link'],
                    null,
                    $request,
                );
            }

            return redirect()->route('login')->with('status', 'Kata sandi berhasil direset. Silakan login dengan kata sandi baru Anda.');
        }

        return back()->withErrors(['email' => __($status)]);
    }
}
