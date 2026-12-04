<?php

namespace Tests\Feature;

use App\Models\Promo;
use App\Models\PromoCategory;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PromoDescriptionPointsTest extends TestCase
{
    use RefreshDatabase;

    protected User $admin;
    protected PromoCategory $category;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::first() ?? User::factory()->create([
            'email' => 'admin-poin@test.com',
            'role' => 'admin',
        ]);

        $this->category = PromoCategory::first() ?? PromoCategory::create([
            'name' => 'Layanan Cloud',
            'slug' => 'layanan-cloud',
            'sort_order' => 1,
        ]);
    }

    private function baseData(array $overrides = []): array
    {
        return array_merge([
            'title' => 'Promo Poin Deskripsi',
            'slug' => 'promo-poin-deskripsi',
            'promo_category_id' => $this->category->id,
            'discount_type' => 'none',
            'is_active' => 1,
            'show_on_home' => 1,
            'sort_order' => 1,
        ], $overrides);
    }

    public function test_create_saves_description_points_as_bullet_lines(): void
    {
        $this->actingAs($this->admin);

        $response = $this->post(route('admin.promos.store'), $this->baseData([
            'description_points' => [
                'Gratis instalasi dan konfigurasi awal',
                '  Support prioritas 30 hari  ',
                '',
                '   ',
            ],
        ]));

        $response->assertRedirect(route('admin.promos.index'));
        $response->assertSessionHasNoErrors();

        $promo = Promo::where('slug', 'promo-poin-deskripsi')->firstOrFail();

        $this->assertSame(
            "- Gratis instalasi dan konfigurasi awal\n- Support prioritas 30 hari",
            $promo->description
        );
    }

    public function test_create_with_only_empty_points_does_not_store_empty_lines(): void
    {
        $this->actingAs($this->admin);

        $response = $this->post(route('admin.promos.store'), $this->baseData([
            'description_points' => ['', '   ', null],
        ]));

        $response->assertRedirect(route('admin.promos.index'));

        $promo = Promo::where('slug', 'promo-poin-deskripsi')->firstOrFail();
        $this->assertNull($promo->description);
    }

    public function test_point_longer_than_limit_is_rejected(): void
    {
        $this->actingAs($this->admin);

        $response = $this->post(route('admin.promos.store'), $this->baseData([
            'description_points' => [str_repeat('a', 501)],
        ]));

        $response->assertSessionHasErrors(['description_points.0']);
        $this->assertDatabaseMissing('promos', ['slug' => 'promo-poin-deskripsi']);
    }

    public function test_update_replaces_stored_points(): void
    {
        $this->actingAs($this->admin);

        $promo = Promo::create([
            'title' => 'Promo Update Poin',
            'slug' => 'promo-update-poin',
            'description' => "- Poin lama satu\n- Poin lama dua",
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        $response = $this->put(route('admin.promos.update', $promo->id), [
            'description_points' => ['Poin baru satu', 'Poin baru dua', ''],
        ]);

        $response->assertRedirect(route('admin.promos.index'));
        $response->assertSessionHasNoErrors();

        $this->assertSame(
            "- Poin baru satu\n- Poin baru dua",
            $promo->fresh()->description
        );
    }

    public function test_edit_page_returns_saved_description_for_point_list(): void
    {
        $this->actingAs($this->admin);

        $promo = Promo::create([
            'title' => 'Promo Edit Poin',
            'slug' => 'promo-edit-poin',
            'description' => "- Hemat biaya operasional\n- Tanpa biaya instalasi",
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        $response = $this->get(route('admin.promos.edit', $promo->id));

        $response->assertOk();
        $response->assertInertia(fn ($page) => $page
            ->component('Admin/Promos/Form')
            ->where('promo.description', "- Hemat biaya operasional\n- Tanpa biaya instalasi")
        );
    }

    public function test_clearing_all_points_sets_description_to_null(): void
    {
        $this->actingAs($this->admin);

        $promo = Promo::create([
            'title' => 'Promo Hapus Poin',
            'slug' => 'promo-hapus-poin',
            'description' => "- Poin yang akan dihapus",
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        // Form admin mengirim satu poin kosong saat seluruh poin dihapus, agar
        // key tetap ada di FormData dan deskripsi ikut dikosongkan.
        $this->put(route('admin.promos.update', $promo->id), [
            'description_points' => [''],
        ])->assertSessionHasNoErrors();

        $this->assertNull($promo->fresh()->description);
    }

    public function test_legacy_paragraph_description_is_untouched_when_points_are_not_sent(): void
    {
        $this->actingAs($this->admin);

        $legacy = 'Promo lama ini masih memakai deskripsi paragraf panjang. '
            . 'Isinya tidak boleh berubah saat admin memperbarui data lain.';

        $promo = Promo::create([
            'title' => 'Promo Lama Paragraf',
            'slug' => 'promo-lama-paragraf',
            'description' => $legacy,
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        $this->put(route('admin.promos.update', $promo->id), [
            'title' => 'Promo Lama Paragraf Revisi',
        ])->assertSessionHasNoErrors();

        $this->assertSame($legacy, $promo->fresh()->description);
    }
}
