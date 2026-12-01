<?php

namespace App\Support;

use App\Models\Promo;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class PromoImage
{
    /**
     * Salin file gambar promo ke path baru agar promo hasil duplikasi punya
     * file independen. Null berarti tidak ada gambar atau penyalinan gagal.
     */
    public static function copy(?string $path): ?string
    {
        if (! $path) {
            return null;
        }

        $disk = Storage::disk('public');

        if (! $disk->exists($path)) {
            return null;
        }

        $extension = pathinfo($path, PATHINFO_EXTENSION) ?: 'jpg';
        $directory = pathinfo($path, PATHINFO_DIRNAME);
        $directory = $directory === '.' ? 'promos' : $directory;
        $target = $directory . '/' . Str::uuid() . '.' . $extension;

        try {
            return $disk->copy($path, $target) ? $target : null;
        } catch (\Throwable $e) {
            Log::warning('Gagal menyalin gambar promo: ' . $e->getMessage(), ['path' => $path]);

            return null;
        }
    }

    /**
     * Hapus file hanya bila tidak ada promo lain yang memakai path yang sama.
     */
    public static function deleteIfUnused(?string $path, ?int $ignorePromoId = null): void
    {
        if (! $path) {
            return;
        }

        $usedElsewhere = Promo::where('image', $path)
            ->when($ignorePromoId, fn ($query) => $query->whereKeyNot($ignorePromoId))
            ->exists();

        if (! $usedElsewhere) {
            Storage::disk('public')->delete($path);
        }
    }
}
