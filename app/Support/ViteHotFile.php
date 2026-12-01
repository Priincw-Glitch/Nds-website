<?php

namespace App\Support;

use Illuminate\Support\Facades\Vite;

/**
 * laravel-vite-plugin hanya menghapus public/hot lewat handler process exit dan
 * SIGINT/SIGTERM/SIGHUP. Kalau Vite dimatikan paksa di Windows (taskkill /F,
 * terminal ditutup, atau proses crash), penanda itu tertinggal dan @vite terus
 * memuat script dari dev server yang sudah mati.
 */
class ViteHotFile
{
    /**
     * Lokasi hot file yang sengaja tidak pernah dibuat, sehingga Vite membaca
     * manifest build seperti saat dev server memang tidak berjalan.
     */
    public const IGNORED_HOT_FILE = 'framework/vite.hot';

    /**
     * Batas tunggu probe ke dev server. Koneksi ke port tertutup langsung
     * ditolak, jadi nilai ini hanya berlaku untuk host yang menggantung.
     */
    private const PROBE_TIMEOUT_SECONDS = 0.2;

    public static function ignoreWhenDevServerIsGone(): void
    {
        $hotFile = public_path('hot');

        if (! is_file($hotFile)) {
            return;
        }

        $url = trim((string) file_get_contents($hotFile));

        if ($url !== '' && self::isReachable($url)) {
            return;
        }

        // File tidak dihapus: Vite lain mungkin masih memakainya, dan
        // menghapusnya justru merusak sesi dev yang sedang aktif.
        Vite::useHotFile(storage_path(self::IGNORED_HOT_FILE));
    }

    private static function isReachable(string $url): bool
    {
        $parts = parse_url($url);
        $host = $parts['host'] ?? null;

        if ($host === null) {
            return false;
        }

        $scheme = $parts['scheme'] ?? 'http';
        $port = $parts['port'] ?? ($scheme === 'https' ? 443 : 80);

        $socket = @fsockopen($host, $port, $errorCode, $errorMessage, self::PROBE_TIMEOUT_SECONDS);

        if ($socket === false) {
            return false;
        }

        fclose($socket);

        return true;
    }
}
