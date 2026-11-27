<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\Hash;

/**
 * Aturan perubahan password mandiri Customer: satu kali per 30 hari.
 * Reset oleh Admin tidak memakai helper ini dan tidak menyentuh jatah
 * perubahan mandiri.
 */
class PasswordPolicy
{
    public const COOLDOWN_DAYS = 30;

    public static function cooldownMessage(User $user): ?string
    {
        if ($user->canChangeOwnPassword()) {
            return null;
        }

        $availableAt = $user->selfPasswordChangeAvailableAt();

        return 'Perubahan password belum tersedia saat ini. Anda dapat mengajukan perubahan password kembali pada '
            . $availableAt->copy()->locale('id')->translatedFormat('j F Y') . '.';
    }

    /**
     * Simpan password baru dan catat waktunya sebagai perubahan mandiri.
     */
    public static function applySelfPasswordChange(User $user, string $password): void
    {
        $user->forceFill([
            'password' => Hash::make($password),
            'last_self_password_change_at' => now(),
        ])->save();
    }
}
