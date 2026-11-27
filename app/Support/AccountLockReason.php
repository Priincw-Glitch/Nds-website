<?php

namespace App\Support;

/**
 * Daftar alasan penguncian akun. Nilai kode disimpan di database, label
 * ditampilkan di Admin Panel.
 */
class AccountLockReason
{
    public const SUSPICIOUS_ACTIVITY = 'suspicious_activity';
    public const UNAUTHORIZED_ACCESS = 'unauthorized_access';
    public const POLICY_VIOLATION = 'policy_violation';
    public const CUSTOMER_REQUEST = 'customer_request';
    public const UNDER_REVIEW = 'under_review';
    public const OTHER = 'other';

    public const REASONS = [
        self::SUSPICIOUS_ACTIVITY => 'Aktivitas akun mencurigakan',
        self::UNAUTHORIZED_ACCESS => 'Dugaan akses tidak sah',
        self::POLICY_VIOLATION => 'Pelanggaran kebijakan penggunaan',
        self::CUSTOMER_REQUEST => 'Permintaan penguncian dari Customer',
        self::UNDER_REVIEW => 'Akun sedang dalam pemeriksaan',
        self::OTHER => 'Alasan lainnya',
    ];

    public static function codes(): array
    {
        return array_keys(self::REASONS);
    }

    public static function label(?string $code): ?string
    {
        return $code ? (self::REASONS[$code] ?? $code) : null;
    }

    public static function requiresCustomText(?string $code): bool
    {
        return $code === self::OTHER;
    }
}
