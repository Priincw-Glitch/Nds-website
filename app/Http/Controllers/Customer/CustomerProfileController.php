<?php

namespace App\Http\Controllers\Customer;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CustomerProfile;
use App\Support\PasswordPolicy;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rules;
use Inertia\Inertia;

class CustomerProfileController extends Controller
{
    /**
     * Show profile page
     */
    public function show(Request $request)
    {
        $user = $request->user()->load('customerProfile');

        return Inertia::render('Customer/Profile', [
            'user' => $user,
            'passwordChangeAvailableAt' => $user->selfPasswordChangeAvailableAt()?->toIso8601String(),
            'canChangePassword' => $user->canChangeOwnPassword(),
        ]);
    }

    /**
     * Update profile
     */
    public function update(Request $request)
    {
        $user = $request->user();

        $request->validate([
            'name' => 'required|string|max:255',
            'phone' => 'required|string|max:20',
            'address' => 'nullable|string',
            'city' => 'nullable|string|max:255',
            'province' => 'nullable|string|max:255',
            'postal_code' => 'nullable|string|max:10',
            'notes' => 'nullable|string',
        ]);

        $user->update([
            'name' => $request->name,
            'phone' => $request->phone,
        ]);

        CustomerProfile::updateOrCreate(
            ['user_id' => $user->id],
            [
                'address' => $request->address,
                'city' => $request->city,
                'province' => $request->province,
                'postal_code' => $request->postal_code,
                'notes' => $request->notes,
            ]
        );

        ActivityLog::log('profile_update', 'Customer updated profile information', $user);

        return back()->with('success', 'Profil berhasil diperbarui.');
    }

    /**
     * Update avatar
     */
    public function updateAvatar(Request $request)
    {
        $request->validate([
            'avatar' => 'required|image|mimes:jpeg,png,jpg|max:2048',
        ]);

        $user = $request->user();

        if ($user->avatar) {
            Storage::disk('public')->delete($user->avatar);
        }

        $path = $request->file('avatar')->store('avatars', 'public');

        $user->update(['avatar' => $path]);

        ActivityLog::log('avatar_update', 'Customer updated avatar', $user);

        return back()->with('success', 'Foto profil berhasil diperbarui.');
    }

    /**
     * Update password. Perubahan mandiri dibatasi 30 hari dan mengakhiri
     * seluruh sesi web serta token Sanctum.
     */
    public function updatePassword(Request $request): RedirectResponse
    {
        $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'confirmed', Rules\Password::defaults()],
        ]);

        $user = $request->user();

        if (! Hash::check($request->current_password, $user->password)) {
            return back()->withErrors([
                'current_password' => 'Password saat ini tidak sesuai.',
            ]);
        }

        if ($message = PasswordPolicy::cooldownMessage($user)) {
            return back()->withErrors(['password' => $message]);
        }

        PasswordPolicy::applySelfPasswordChange($user, (string) $request->password);

        // Urutan penting: akhiri sesi/token dulu, lalu keluarkan sesi saat ini.
        $user->terminateAllAuthentication();

        ActivityLog::record(
            'password_change_self',
            'Customer mengubah password sendiri.',
            $user,
            ['method' => 'web'],
            $user,
            $request,
        );

        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login')->with(
            'status',
            'Password berhasil diperbarui. Seluruh sesi dan perangkat lain telah dikeluarkan. Silakan login kembali.',
        );
    }
}
