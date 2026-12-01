<?php

namespace Tests\Feature;

use App\Models\Promo;
use App\Models\PromoCategory;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class PromoCategoryManagementTest extends TestCase
{
    use RefreshDatabase;

    protected User $admin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::first() ?? User::factory()->create([
            'email' => 'admin@test.com',
            'role' => 'admin',
        ]);
    }

    /**
     * Test 1: Halaman admin promo menampilkan daftar kategori promo
     */
    public function test_admin_promo_index_renders_with_promo_categories(): void
    {
        $this->actingAs($this->admin);

        $category = PromoCategory::create([
            'name' => 'WiFi & Internet',
            'slug' => 'wifi-internet',
            'sort_order' => 1,
        ]);

        $response = $this->get(route('admin.promos.index'));
        $response->assertOk();
        $response->assertInertia(fn ($page) => $page
            ->component('Admin/Promos/Index')
            ->has('categories')
            ->where('categories.0.name', 'WiFi & Internet')
        );
    }

    /**
     * Test 2: Admin dapat membuat kategori promo baru
     */
    public function test_admin_can_create_promo_category(): void
    {
        $this->actingAs($this->admin);

        $response = $this->post(route('admin.promo-categories.store'), [
            'name' => 'CCTV & Security',
            'slug' => 'cctv-security',
            'description' => 'Paket instalasi CCTV kantor dan industri',
            'sort_order' => 5,
        ]);

        $response->assertRedirect();
        $response->assertSessionHas('success');

        $this->assertDatabaseHas('promo_categories', [
            'name' => 'CCTV & Security',
            'slug' => 'cctv-security',
            'sort_order' => 5,
        ]);
    }

    /**
     * Test 3: Validasi pembuatan kategori - nama wajib diisi dan slug unik
     */
    public function test_create_category_validation(): void
    {
        $this->actingAs($this->admin);

        // Name wajib
        $response = $this->post(route('admin.promo-categories.store'), [
            'name' => '',
        ]);
        $response->assertSessionHasErrors(['name']);

        // Slug unik
        PromoCategory::create([
            'name' => 'IT Consultant',
            'slug' => 'it-consultant',
            'sort_order' => 1,
        ]);

        $response2 = $this->post(route('admin.promo-categories.store'), [
            'name' => 'IT Consultant Baru',
            'slug' => 'it-consultant',
        ]);
        $response2->assertSessionHasErrors(['slug']);
    }

    /**
     * Test 4: Admin dapat mengubah nama dan urutan kategori
     */
    public function test_admin_can_update_promo_category(): void
    {
        $this->actingAs($this->admin);

        $category = PromoCategory::create([
            'name' => 'Kategori Lama',
            'slug' => 'kategori-lama',
            'sort_order' => 1,
        ]);

        $response = $this->put(route('admin.promo-categories.update', $category->id), [
            'name' => 'Network Infrastructure',
            'slug' => 'network-infrastructure',
            'sort_order' => 10,
            'description' => 'Infrastruktur jaringan kabel dan nirkabel.',
        ]);

        $response->assertRedirect();
        $response->assertSessionHas('success');

        $category->refresh();
        $this->assertEquals('Network Infrastructure', $category->name);
        $this->assertEquals('network-infrastructure', $category->slug);
        $this->assertEquals(10, $category->sort_order);
    }

    /**
     * Test 5: Admin dapat menghapus kategori yang tidak digunakan secara aman
     */
    public function test_admin_can_safely_delete_unused_category(): void
    {
        $this->actingAs($this->admin);

        $category = PromoCategory::create([
            'name' => 'Kategori Sementara',
            'slug' => 'kategori-sementara',
            'sort_order' => 99,
        ]);

        $response = $this->delete(route('admin.promo-categories.destroy', $category->id));
        $response->assertRedirect();
        $response->assertSessionHas('success');

        $this->assertDatabaseMissing('promo_categories', [
            'id' => $category->id,
        ]);
    }

    /**
     * Test 6: Kategori yang sedang digunakan oleh promo TIDAK BOLEH dihapus
     */
    public function test_cannot_delete_category_in_use_by_promo(): void
    {
        $this->actingAs($this->admin);

        $category = PromoCategory::create([
            'name' => 'Web Development',
            'slug' => 'web-development',
            'sort_order' => 3,
        ]);

        $promo = Promo::create([
            'title' => 'Promo Bikin Web',
            'slug' => 'promo-bikin-web',
            'promo_category_id' => $category->id,
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        $response = $this->delete(route('admin.promo-categories.destroy', $category->id));
        $response->assertRedirect();
        $response->assertSessionHas('error');

        // Kategori dan promo tetap utuh di database
        $this->assertDatabaseHas('promo_categories', ['id' => $category->id]);
        $this->assertDatabaseHas('promos', ['id' => $promo->id]);
    }

    /**
     * Test 7: Promo dapat dikaitkan dengan kategori saat create
     */
    public function test_assign_category_when_creating_promo(): void
    {
        $this->actingAs($this->admin);

        $category = PromoCategory::create([
            'name' => 'WiFi & Internet',
            'slug' => 'wifi-internet',
            'sort_order' => 1,
        ]);

        $response = $this->post(route('admin.promos.store'), [
            'title' => 'Promo WiFi Bisnis',
            'slug' => 'promo-wifi-bisnis',
            'promo_category_id' => $category->id,
            'discount_type' => 'none',
            'original_price' => 500000,
            'is_active' => 1,
        ]);

        $response->assertRedirect(route('admin.promos.index'));

        $this->assertDatabaseHas('promos', [
            'slug' => 'promo-wifi-bisnis',
            'promo_category_id' => $category->id,
        ]);

        $promo = Promo::where('slug', 'promo-wifi-bisnis')->first();
        $this->assertEquals('WiFi & Internet', $promo->category?->name);
    }

    /**
     * Test 8: Kategori promo dapat diubah saat edit promo
     */
    public function test_change_category_when_editing_promo(): void
    {
        $this->actingAs($this->admin);

        $cat1 = PromoCategory::create(['name' => 'Kategori 1', 'slug' => 'kategori-1', 'sort_order' => 1]);
        $cat2 = PromoCategory::create(['name' => 'Kategori 2', 'slug' => 'kategori-2', 'sort_order' => 2]);

        $promo = Promo::create([
            'title' => 'Promo Pindah Kategori',
            'slug' => 'promo-pindah-kategori',
            'promo_category_id' => $cat1->id,
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        $response = $this->put(route('admin.promos.update', $promo->id), [
            'promo_category_id' => $cat2->id,
        ]);

        $response->assertRedirect(route('admin.promos.index'));
        $promo->refresh();

        $this->assertEquals($cat2->id, $promo->promo_category_id);
        $this->assertEquals('Kategori 2', $promo->category?->name);
    }

    /**
     * Test 9: Katalog promo publik menggunakan PromoCategory untuk sections
     */
    public function test_public_promo_page_uses_promo_categories(): void
    {
        $catWifi = PromoCategory::create(['name' => 'WiFi & Internet', 'slug' => 'wifi-internet', 'sort_order' => 1]);
        $catSecurity = PromoCategory::create(['name' => 'CCTV & Security', 'slug' => 'cctv-security', 'sort_order' => 2]);

        Promo::create([
            'title' => 'Diskon WiFi 50%',
            'slug' => 'diskon-wifi-50',
            'promo_category_id' => $catWifi->id,
            'is_active' => true,
        ]);

        Promo::create([
            'title' => 'Paket CCTV 4 Cam',
            'slug' => 'paket-cctv-4-cam',
            'promo_category_id' => $catSecurity->id,
            'is_active' => true,
        ]);

        $response = $this->get(route('promo'));
        $response->assertOk();

        $response->assertInertia(fn ($page) => $page
            ->component('Promo')
            ->has('categorySections', 2)
            ->where('categorySections.0.name', 'WiFi & Internet')
            ->where('categorySections.1.name', 'CCTV & Security')
            ->has('categories', 2)
        );
    }

    /**
     * Test 10: Kategori promo tidak harus punya padanan ID di service_categories
     */
    public function test_create_promo_accepts_promo_category_id_outside_service_categories(): void
    {
        $this->actingAs($this->admin);

        PromoCategory::create(['name' => 'Kategori 1', 'slug' => 'kategori-1', 'sort_order' => 1]);
        PromoCategory::create(['name' => 'Kategori 2', 'slug' => 'kategori-2', 'sort_order' => 2]);
        $target = PromoCategory::create(['name' => 'Web Development', 'slug' => 'web-development', 'sort_order' => 3]);

        $response = $this->post(route('admin.promos.store'), [
            'title' => 'Promo Web Baru',
            'slug' => 'promo-web-baru',
            'promo_category_id' => $target->id,
            'discount_type' => 'none',
            'is_active' => 1,
        ]);

        $response->assertSessionHasNoErrors();
        $response->assertRedirect(route('admin.promos.index'));
        $this->assertDatabaseHas('promos', [
            'slug' => 'promo-web-baru',
            'promo_category_id' => $target->id,
        ]);
    }

    /**
     * Test 11: Kategori promo yang tidak ada ditolak dengan pesan yang jelas
     */
    public function test_create_promo_rejects_unknown_promo_category(): void
    {
        $this->actingAs($this->admin);

        $response = $this->post(route('admin.promos.store'), [
            'title' => 'Promo Kategori Palsu',
            'slug' => 'promo-kategori-palsu',
            'promo_category_id' => 999999,
            'discount_type' => 'none',
        ]);

        $response->assertSessionHasErrors([
            'promo_category_id' => 'Kategori promo yang dipilih tidak ditemukan. Pilih kategori yang masih tersedia.',
        ]);
        $this->assertDatabaseMissing('promos', ['slug' => 'promo-kategori-palsu']);
    }

    /**
     * Test 12: Edit promo menolak kategori yang tidak ada
     */
    public function test_update_promo_rejects_unknown_promo_category(): void
    {
        $this->actingAs($this->admin);

        $promo = Promo::create([
            'title' => 'Promo Kategori Tetap',
            'slug' => 'promo-kategori-tetap',
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        $response = $this->put(route('admin.promos.update', $promo->id), [
            'promo_category_id' => 999999,
        ]);

        $response->assertSessionHasErrors('promo_category_id');
        $this->assertNull($promo->fresh()->promo_category_id);
    }

    /**
     * Test 13: Edit promo memakai satu kategori promo; kolom kategori layanan
     * lama sudah tidak ada lagi di tabel promos.
     */
    public function test_update_promo_uses_single_promo_category(): void
    {
        $this->actingAs($this->admin);

        $previousCategory = PromoCategory::create([
            'name' => 'Web Development',
            'slug' => 'web-development',
            'sort_order' => 1,
        ]);
        $promoCategory = PromoCategory::create([
            'name' => 'Network Infrastructure',
            'slug' => 'network-infrastructure',
            'sort_order' => 3,
        ]);

        $promo = Promo::create([
            'title' => 'Promo Warisan Kategori',
            'slug' => 'promo-warisan-kategori',
            'promo_category_id' => $previousCategory->id,
            'discount_type' => 'none',
            'is_active' => true,
        ]);

        $response = $this->put(route('admin.promos.update', $promo->id), [
            'promo_category_id' => $promoCategory->id,
        ]);

        $response->assertSessionHasNoErrors();
        $promo->refresh();
        $this->assertEquals($promoCategory->id, $promo->promo_category_id);
        $this->assertFalse(Schema::hasColumn('promos', 'service_category_id'));
    }
}
