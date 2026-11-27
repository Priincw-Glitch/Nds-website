<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Melengkapi referensi wilayah sampai desa/kelurahan dan menambahkan metadata
 * sumber pada setiap tingkat. Kode tetap string karena kode Kemendagri
 * menyimpan nol di depan dan titik pemisah tingkat.
 *
 * service_coverages.village_code sengaja nullable: data cakupan lama tetap
 * utuh sampai Admin memetakannya ke desa yang benar.
 */
return new class extends Migration
{
    public function up(): void
    {
        foreach (['indonesia_provinces', 'indonesia_regencies', 'indonesia_districts'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->string('type', 20)->nullable()->after('name');
                $blueprint->boolean('is_active')->default(true)->after('type');
                $blueprint->string('source', 150)->nullable()->after('is_active');
                $blueprint->string('source_version', 40)->nullable()->after('source');
            });
        }

        Schema::create('indonesia_villages', function (Blueprint $table) {
            $table->char('code', 10)->primary();
            $table->char('district_code', 6);
            $table->string('name', 150);
            $table->string('type', 20)->default('desa');
            $table->boolean('is_active')->default(true);
            $table->string('source', 150)->nullable();
            $table->string('source_version', 40)->nullable();

            $table->foreign('district_code')
                ->references('code')->on('indonesia_districts')
                ->cascadeOnUpdate()->restrictOnDelete();
            $table->index('district_code');
            $table->index('name');
            $table->index(['district_code', 'name']);
        });

        Schema::table('service_coverages', function (Blueprint $table) {
            $table->char('village_code', 10)->nullable()->after('district_code');
            $table->index('village_code');
        });
    }

    public function down(): void
    {
        Schema::table('service_coverages', function (Blueprint $table) {
            $table->dropIndex(['village_code']);
            $table->dropColumn('village_code');
        });

        Schema::dropIfExists('indonesia_villages');

        foreach (['indonesia_provinces', 'indonesia_regencies', 'indonesia_districts'] as $table) {
            Schema::table($table, function (Blueprint $blueprint) {
                $blueprint->dropColumn(['type', 'is_active', 'source', 'source_version']);
            });
        }
    }
};
