<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Status dusun kini boleh kosong: null berarti dusun mengikuti status efektif
 * desanya. Nilai lama tetap tersimpan sebagai pengaturan langsung (pengecualian)
 * sehingga tidak ada data yang hilang saat migrasi.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('village_hamlets', function (Blueprint $table) {
            $table->enum('status', ['reachable', 'not_reachable'])->nullable()->default(null)->change();
        });
    }

    public function down(): void
    {
        Schema::table('village_hamlets', function (Blueprint $table) {
            $table->enum('status', ['reachable', 'not_reachable'])->default('not_reachable')->nullable(false)->change();
        });
    }
};
