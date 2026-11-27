<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    /**
     * Initial suggested categories for promo management.
     */
    private const INITIAL_CATEGORIES = [
        ['name' => 'WiFi & Internet', 'slug' => 'wifi-internet', 'sort_order' => 1, 'description' => 'Paket promo internet cepat dan koneksi WiFi handal.'],
        ['name' => 'IT Consultant', 'slug' => 'it-consultant', 'sort_order' => 2, 'description' => 'Konsultasi solusi teknologi informasi dan transformasi digital bisnis.'],
        ['name' => 'Web Development', 'slug' => 'web-development', 'sort_order' => 3, 'description' => 'Penawaran pembuatan dan pengembangan website profesional.'],
        ['name' => 'Network Infrastructure', 'slug' => 'network-infrastructure', 'sort_order' => 4, 'description' => 'Instalasi dan pemeliharaan infrastruktur jaringan terpadu.'],
        ['name' => 'CCTV & Security', 'slug' => 'cctv-security', 'sort_order' => 5, 'description' => 'Sistem pemantauan keamanan dan instalasi CCTV kantor / bisnis.'],
    ];

    public function up(): void
    {
        if (!Schema::hasTable('promo_categories')) {
            Schema::create('promo_categories', function (Blueprint $table) {
                $table->id();
                $table->string('name');
                $table->string('slug')->unique();
                $table->text('description')->nullable();
                $table->integer('sort_order')->default(0);
                $table->timestamps();
            });
        }

        if (!Schema::hasColumn('promos', 'promo_category_id')) {
            Schema::table('promos', function (Blueprint $table) {
                $table->unsignedBigInteger('promo_category_id')->nullable()->after('image');
            });
        }

        // Setup foreign key constraint safely
        $hasForeignKey = collect(Schema::getForeignKeys('promos'))
            ->contains(fn ($fk) => in_array('promo_category_id', $fk['columns'], true));

        if (!$hasForeignKey) {
            Schema::table('promos', function (Blueprint $table) {
                $table->foreign('promo_category_id')
                    ->references('id')
                    ->on('promo_categories')
                    ->nullOnDelete();
            });
        }

        // Seed initial categories if table is currently empty and not running in test environment
        if (!app()->environment('testing') && DB::table('promo_categories')->count() === 0) {
            $now = now();
            foreach (self::INITIAL_CATEGORIES as $cat) {
                DB::table('promo_categories')->insert([
                    'name' => $cat['name'],
                    'slug' => $cat['slug'],
                    'description' => $cat['description'],
                    'sort_order' => $cat['sort_order'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }

        // Map existing promo records without promo_category_id to appropriate promo category
        $webDevCatId = DB::table('promo_categories')->where('slug', 'web-development')->value('id');
        if ($webDevCatId) {
            DB::table('promos')
                ->whereNull('promo_category_id')
                ->whereNotNull('service_category_id')
                ->update(['promo_category_id' => $webDevCatId]);
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('promos', 'promo_category_id')) {
            $isSqlite = DB::connection()->getDriverName() === 'sqlite';
            foreach (Schema::getForeignKeys('promos') as $foreignKey) {
                if (in_array('promo_category_id', $foreignKey['columns'], true)) {
                    Schema::table('promos', function (Blueprint $table) use ($foreignKey, $isSqlite) {
                        $isSqlite
                            ? $table->dropForeign($foreignKey['columns'])
                            : $table->dropForeign($foreignKey['name']);
                    });
                }
            }

            Schema::table('promos', function (Blueprint $table) {
                $table->dropColumn('promo_category_id');
            });
        }

        Schema::dropIfExists('promo_categories');
    }
};
