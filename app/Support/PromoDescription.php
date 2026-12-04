<?php

namespace App\Support;

/**
 * Deskripsi promo disimpan pada kolom `description` (teks) dalam format poin
 * berbaris ("- poin"). Promo lama yang deskripsinya masih paragraf tetap
 * tersimpan apa adanya dan tetap terbaca di halaman publik.
 */
class PromoDescription
{
    public const MAX_POINT_LENGTH = 500;

    public const MAX_POINTS = 50;

    /**
     * Bersihkan isian poin dari form: trim, rapatkan spasi, dan buang poin
     * kosong agar tidak ada poin tanpa isi yang tersimpan.
     *
     * @param  array<int, mixed>  $points
     * @return array<int, string>
     */
    public static function cleanPoints(array $points): array
    {
        $cleaned = [];

        foreach ($points as $point) {
            if (! is_string($point)) {
                continue;
            }

            $value = trim(preg_replace('/\s+/u', ' ', $point) ?? '');

            if ($value === '') {
                continue;
            }

            $cleaned[] = $value;
        }

        return $cleaned;
    }

    /**
     * Gabungkan poin menjadi teks deskripsi berbutir untuk kolom description.
     *
     * @param  array<int, mixed>|null  $points
     */
    public static function toText(?array $points): ?string
    {
        $cleaned = self::cleanPoints($points ?? []);

        if ($cleaned === []) {
            return null;
        }

        return implode("\n", array_map(fn (string $point) => '- ' . $point, $cleaned));
    }
}
