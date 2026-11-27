<?php

namespace App\Support;

/**
 * Membaca user agent perangkat menjadi label yang mudah dipahami di UI.
 * Hanya informasi yang tidak sensitif yang dihasilkan.
 */
class DeviceInfo
{
    public static function browser(?string $userAgent): string
    {
        $ua = (string) $userAgent;

        return match (true) {
            str_contains($ua, 'SamsungBrowser') => 'Samsung Internet',
            str_contains($ua, 'Edg/') => 'Microsoft Edge',
            str_contains($ua, 'OPR/') || str_contains($ua, 'Opera') => 'Opera',
            str_contains($ua, 'Firefox/') => 'Mozilla Firefox',
            str_contains($ua, 'Chrome/') => 'Google Chrome',
            str_contains($ua, 'Safari/') => 'Safari',
            $ua === '' => 'Tidak diketahui',
            default => 'Browser lain',
        };
    }

    public static function platform(?string $userAgent): string
    {
        $ua = (string) $userAgent;

        return match (true) {
            str_contains($ua, 'Android') => 'Android',
            str_contains($ua, 'iPhone') || str_contains($ua, 'iPad') || str_contains($ua, 'iOS') => 'iOS',
            str_contains($ua, 'Windows') => 'Windows',
            str_contains($ua, 'Macintosh') || str_contains($ua, 'Mac OS X') => 'macOS',
            str_contains($ua, 'Linux') => 'Linux',
            $ua === '' => 'Tidak diketahui',
            default => 'Perangkat lain',
        };
    }

    public static function label(?string $userAgent): string
    {
        if (! $userAgent) {
            return 'Perangkat tidak dikenal';
        }

        return self::browser($userAgent) . ' di ' . self::platform($userAgent);
    }
}
