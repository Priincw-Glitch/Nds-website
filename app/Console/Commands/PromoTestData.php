<?php

namespace App\Console\Commands;

use App\Models\Promo;
use App\Models\ServiceCategory;
use Database\Seeders\PromoTestDataSeeder;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

/**
 * Memasang atau menghapus data promo uji di database lokal. Penghapusan hanya
 * menyentuh promo berslug "test-promo-", kategori di CATEGORY_SLUGS, dan
 * artwork di promos/test, sehingga promo buatan Admin tidak ikut terhapus.
 */
class PromoTestData extends Command
{
    protected $signature = 'promo:test-data
        {--remove : Hapus hanya promo, kategori, dan artwork uji}
        {--force : Jalankan di luar environment local}';

    protected $description = 'Pasang atau hapus 25 promo uji (5 kategori x 5 promo) untuk pengujian lokal';

    public function handle(): int
    {
        if (! app()->environment('local') && ! $this->option('force')) {
            $this->error('Perintah ini hanya untuk database local. Environment saat ini: '.app()->environment().'.');
            $this->line('Gunakan --force hanya jika Anda yakin database tujuan memang database uji.');

            return self::FAILURE;
        }

        return $this->option('remove') ? $this->remove() : $this->seed();
    }

    private function seed(): int
    {
        $this->call('db:seed', ['--class' => PromoTestDataSeeder::class, '--force' => true]);

        $this->table(
            ['Kategori', 'Jumlah promo'],
            ServiceCategory::whereIn('slug', PromoTestDataSeeder::CATEGORY_SLUGS)
                ->orderBy('sort_order')
                ->withCount('promos')
                ->get()
                ->map(fn (ServiceCategory $category) => [$category->name, $category->promos_count])
                ->all(),
        );

        $this->line('Hapus data uji dengan: php artisan promo:test-data --remove');

        return self::SUCCESS;
    }

    private function remove(): int
    {
        $promos = Promo::where('slug', 'like', PromoTestDataSeeder::PROMO_SLUG_PREFIX.'%')->delete();

        $categories = ServiceCategory::whereIn('slug', PromoTestDataSeeder::CATEGORY_SLUGS)->delete();

        Storage::disk('public')->deleteDirectory(PromoTestDataSeeder::ASSET_DIRECTORY);

        Cache::forget('home_data');

        $this->info("Dihapus: {$promos} promo uji dan {$categories} kategori uji, termasuk artwork di storage/app/public/".PromoTestDataSeeder::ASSET_DIRECTORY.'.');
        $this->line('Promo lain tidak disentuh.');

        return self::SUCCESS;
    }
}
