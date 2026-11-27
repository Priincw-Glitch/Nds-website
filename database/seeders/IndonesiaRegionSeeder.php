<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Artisan;

/**
 * Seeder kompatibilitas: wilayah kini diimpor oleh `regions:import`, yang
 * mencakup provinsi sampai desa/kelurahan, menyimpan sumber/versi, dan aman
 * dijalankan berulang. Seeder ini tidak lagi memakai sumber data terpisah.
 */
class IndonesiaRegionSeeder extends Seeder
{
    public function run(): void
    {
        $exit = Artisan::call('regions:import');

        $this->command?->info(Artisan::output());

        if ($exit !== 0) {
            throw new \RuntimeException('Impor wilayah gagal. Periksa pesan di atas.');
        }
    }
}
