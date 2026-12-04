<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Tabel dusun per desa/kelurahan untuk Cek Jangkauan NDS berbasis marker peta.
 *
 * Setiap dusun terikat pada kode desa resmi (indonesia_villages.code) dan
 * opsional ke baris service_coverages terkait. Koordinat latitude/longitude
 * bersifat nullable agar admin dapat mendaftarkan nama dusun terlebih dahulu
 * lalu melengkapi posisi marker dari peta Admin Panel.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('village_hamlets', function (Blueprint $table) {
            $table->id();
            $table->char('village_code', 10);
            $table->foreignId('service_coverage_id')
                ->nullable()
                ->constrained('service_coverages')
                ->nullOnDelete();
            $table->string('name', 150);
            $table->decimal('latitude', 10, 7)->nullable();
            $table->decimal('longitude', 10, 7)->nullable();
            $table->enum('status', ['reachable', 'not_reachable'])->default('not_reachable');
            $table->text('notes')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();

            $table->foreign('village_code')
                ->references('code')->on('indonesia_villages')
                ->cascadeOnUpdate()->restrictOnDelete();

            $table->unique(['village_code', 'name']);
            $table->index(['village_code', 'is_active', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('village_hamlets');
    }
};
