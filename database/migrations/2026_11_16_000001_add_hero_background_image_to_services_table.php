<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('services', function (Blueprint $table) {
            // Background hero individual per layanan (path relatif disk "public").
            // Kosong = hero halaman detail memakai warna navy polos.
            $table->string('hero_background_image')->nullable()->after('hero_secondary_cta_url');
        });
    }

    public function down(): void
    {
        Schema::table('services', function (Blueprint $table) {
            if (Schema::hasColumn('services', 'hero_background_image')) {
                $table->dropColumn('hero_background_image');
            }
        });
    }
};
