<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Inertia\Inertia;
use Inertia\Response;

class ProfileAdminController extends Controller
{
    public function edit(Request $request): Response
    {
        $user = $request->user();

        return Inertia::render('Admin/Profile/Edit', [
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'created_at' => $user->created_at,
            ],
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $user = $request->user();

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique('users')->ignore($user->id)],
            'current_password' => ['nullable', 'required_with:new_password', 'current_password'],
            'new_password' => ['nullable', 'string', Password::min(8), 'confirmed'],
        ], [
            'name.required' => 'Nama administrator wajib diisi.',
            'email.required' => 'Alamat email wajib diisi.',
            'email.unique' => 'Email ini sudah digunakan oleh akun lain.',
            'current_password.current_password' => 'Kata sandi lama yang Anda masukkan tidak cocok.',
            'new_password.min' => 'Kata sandi baru minimal 8 karakter.',
            'new_password.confirmed' => 'Konfirmasi kata sandi baru tidak cocok.',
        ]);

        $user->name = $validated['name'];
        $user->email = $validated['email'];

        $passwordChanged = ! empty($validated['new_password']);

        if ($passwordChanged) {
            $user->password = Hash::make($validated['new_password']);
        }

        $user->save();

        if ($passwordChanged) {
            $user->terminateAllAuthentication();

            ActivityLog::record(
                'admin_password_change',
                'Admin mengubah password akunnya sendiri.',
                $user,
                [],
                $user,
                $request,
            );

            Auth::logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();

            return redirect()->route('login')->with(
                'status',
                'Password administrator berhasil diperbarui. Seluruh sesi dan perangkat telah dikeluarkan; silakan login kembali.',
            );
        }

        ActivityLog::record('admin_profile_update', 'Admin memperbarui profil.', $user, [], $user, $request);

        return redirect()->route('admin.profile.edit')->with('success', 'Profil administrator berhasil diperbarui.');
    }
}
