<?php

namespace App\Providers;

use App\Support\ViteHotFile;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        // public/hot adalah penanda dev server Vite. Bila file itu ikut terbawa
        // ke server produksi, @vite memuat http://[::1]:5173 yang diblokir CSP
        // dan halaman tampil putih. Di produksi hot file diarahkan ke lokasi
        // yang tidak pernah dibuat, sehingga Vite selalu memakai manifest build.
        if (app()->environment('production')) {
            Vite::useHotFile(storage_path(ViteHotFile::IGNORED_HOT_FILE));
        } else {
            // public/hot bisa tertinggal saat Vite dimatikan paksa. Selama dev
            // server-nya tidak bisa dihubungi, asset diambil dari manifest build.
            ViteHotFile::ignoreWhenDevServerIsGone();
        }

        if (
            ! app()->runningInConsole() &&
            Schema::getConnection()->getDriverName() === 'mysql'
        ) {
            if (! Schema::hasColumn('services', 'layout_size')) {
                try {
                    Schema::table('services', function ($table) {
                        $table->string('layout_size', 50)
                            ->nullable()
                            ->after('sort_order')
                            ->comment('Card size for home page display: large, wide, tall, small');
                    });
                } catch (\Exception $e) {
                    // Column might already exist or another error occurred.
                }
            }
        }
    }
}
