<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Katalog promo memakai satu sumber kategori: promo_categories. Kolom
 * service_category_id yang lama dipindahkan isinya lebih dulu ke
 * promo_category_id, baru kolomnya dilepas. Tidak ada promo yang kehilangan
 * kategori pada proses ini.
 */
return new class extends Migration
{
    /** Padanan slug kategori layanan lama ke kategori promo. */
    private const SLUG_ALIASES = [
        'application' => 'web-development',
        'solution' => 'it-consultant',
        'management-network' => 'network-infrastructure',
        'cctv' => 'cctv-security',
    ];

    public function up(): void
    {
        if (Schema::hasColumn('promos', 'service_category_id')) {
            $this->moveServiceCategories();
            $this->dropServiceCategoryColumn();
        }
    }

    public function down(): void
    {
        if (! Schema::hasColumn('promos', 'service_category_id')) {
            Schema::table('promos', function (Blueprint $table) {
                $table->unsignedBigInteger('service_category_id')->nullable()->after('image');
            });
        }
    }

    private function moveServiceCategories(): void
    {
        $promos = DB::table('promos')
            ->whereNull('promo_category_id')
            ->whereNotNull('service_category_id')
            ->get(['id', 'service_category_id']);

        foreach ($promos as $promo) {
            $serviceCategory = DB::table('service_categories')
                ->where('id', $promo->service_category_id)
                ->first(['name', 'slug']);

            if (! $serviceCategory) {
                continue;
            }

            $promoCategoryId = $this->resolvePromoCategoryId($serviceCategory);

            DB::table('promos')
                ->where('id', $promo->id)
                ->update(['promo_category_id' => $promoCategoryId]);
        }
    }

    private function resolvePromoCategoryId(object $serviceCategory): int
    {
        $slug = self::SLUG_ALIASES[$serviceCategory->slug] ?? $serviceCategory->slug;

        $existing = DB::table('promo_categories')->where('slug', $slug)->value('id');
        if ($existing) {
            return (int) $existing;
        }

        $slug = $this->uniquePromoCategorySlug($slug);

        return (int) DB::table('promo_categories')->insertGetId([
            'name' => $serviceCategory->name,
            'slug' => $slug,
            'description' => null,
            'sort_order' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function uniquePromoCategorySlug(string $base): string
    {
        $slug = $base ?: 'kategori';
        $suffix = 2;

        while (DB::table('promo_categories')->where('slug', $slug)->exists()) {
            $slug = Str::slug($base) . '-' . $suffix;
            $suffix++;
        }

        return $slug;
    }

    private function dropServiceCategoryColumn(): void
    {
        $isSqlite = DB::connection()->getDriverName() === 'sqlite';

        foreach (Schema::getForeignKeys('promos') as $foreignKey) {
            if (in_array('service_category_id', $foreignKey['columns'], true)) {
                Schema::table('promos', function (Blueprint $table) use ($foreignKey, $isSqlite) {
                    $isSqlite
                        ? $table->dropForeign($foreignKey['columns'])
                        : $table->dropForeign($foreignKey['name']);
                });
            }
        }

        Schema::table('promos', function (Blueprint $table) {
            $table->dropColumn('service_category_id');
        });
    }
};
