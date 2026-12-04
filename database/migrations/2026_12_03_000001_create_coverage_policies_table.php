<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pengaturan jangkauan langsung (override) per wilayah administratif.
 *
 * Hanya wilayah yang secara eksplisit diatur yang punya baris di sini; status
 * wilayah lain diwariskan dari induk terdekat saat dibaca. Dengan begitu satu
 * pengaturan provinsi tidak perlu diduplikasi ke ribuan desa, dan pengecualian
 * tetap tersimpan ketika status induk berubah.
 *
 * region_code memakai kode resmi tanpa titik: provinsi 2 digit, kabupaten/kota
 * 4 digit, kecamatan 6 digit, desa/kelurahan 10 digit. Dusun tidak disimpan di
 * sini karena sudah punya kolom status sendiri di village_hamlets.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('coverage_policies', function (Blueprint $table) {
            $table->id();
            $table->enum('level', ['province', 'regency', 'district', 'village']);
            $table->string('region_code', 10);
            $table->enum('status', ['reachable', 'not_reachable']);
            $table->string('notes', 500)->nullable();
            $table->timestamps();

            $table->unique(['level', 'region_code']);
            $table->index('region_code');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('coverage_policies');
    }
};
