<?php

namespace Tests\Feature;

use App\Models\Article;
use App\Models\Promo;
use App\Models\PromoCategory;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class AdminContentSafetyTest extends TestCase
{
    use RefreshDatabase;

    protected User $admin;

    protected PromoCategory $category;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::first() ?? User::factory()->create([
            'email' => 'admin@test.com',
            'role' => 'admin',
        ]);

        $this->category = PromoCategory::create([
            'name' => 'WiFi & Internet',
            'slug' => 'wifi-internet',
            'sort_order' => 1,
        ]);
    }

    public function test_duplicate_promo_copies_image_to_a_separate_file(): void
    {
        $this->actingAs($this->admin);
        Storage::fake('public');

        $originalPath = UploadedFile::fake()->image('banner.jpg')->store('promos', 'public');

        $promo = Promo::create([
            'title' => 'Promo Asli',
            'slug' => 'promo-asli',
            'image' => $originalPath,
            'promo_category_id' => $this->category->id,
            'discount_type' => 'none',
        ]);

        $this->post(route('admin.promos.duplicate', $promo->id))
            ->assertRedirect();

        $copy = Promo::where('slug', 'promo-asli-salinan')->firstOrFail();

        $this->assertNotSame($originalPath, $copy->image);
        Storage::disk('public')->assertExists($originalPath);
        Storage::disk('public')->assertExists($copy->image);
    }

    public function test_deleting_duplicated_promo_keeps_the_original_image(): void
    {
        $this->actingAs($this->admin);
        Storage::fake('public');

        $originalPath = UploadedFile::fake()->image('banner.jpg')->store('promos', 'public');

        $promo = Promo::create([
            'title' => 'Promo Asli',
            'slug' => 'promo-asli',
            'image' => $originalPath,
            'promo_category_id' => $this->category->id,
            'discount_type' => 'none',
        ]);

        $this->post(route('admin.promos.duplicate', $promo->id));

        $copy = Promo::where('slug', 'promo-asli-salinan')->firstOrFail();

        $this->delete(route('admin.promos.destroy', $copy->id))
            ->assertRedirect(route('admin.promos.index'));

        $this->assertNotNull($promo->fresh());
        Storage::disk('public')->assertExists($originalPath);
    }

    public function test_article_update_with_invalid_image_keeps_the_old_image(): void
    {
        $this->actingAs($this->admin);
        Storage::fake('public');

        $oldPath = UploadedFile::fake()->image('lama.jpg')->store('articles', 'public');

        $article = Article::create([
            'title' => 'Artikel Lama',
            'slug' => 'artikel-lama',
            'image' => $oldPath,
            'is_published' => true,
            'published_at' => now()->subDay(),
        ]);

        $this->put(route('admin.articles.update', $article->id), [
            'title' => 'Artikel Lama',
            'slug' => 'artikel-lama',
            'image' => UploadedFile::fake()->create('dokumen.pdf', 10, 'application/pdf'),
        ])->assertSessionHasErrors('image');

        $article->refresh();

        $this->assertSame($oldPath, $article->image);
        Storage::disk('public')->assertExists($oldPath);
    }

    public function test_article_image_can_be_removed_explicitly(): void
    {
        $this->actingAs($this->admin);
        Storage::fake('public');

        $oldPath = UploadedFile::fake()->image('lama.jpg')->store('articles', 'public');

        $article = Article::create([
            'title' => 'Artikel Tanpa Gambar',
            'slug' => 'artikel-tanpa-gambar',
            'image' => $oldPath,
            'is_published' => true,
            'published_at' => now()->subDay(),
        ]);

        $this->put(route('admin.articles.update', $article->id), [
            'title' => 'Artikel Tanpa Gambar',
            'slug' => 'artikel-tanpa-gambar',
            'remove_image' => 1,
        ])->assertRedirect(route('admin.articles.index'));

        $article->refresh();

        $this->assertNull($article->image);
        Storage::disk('public')->assertMissing($oldPath);
    }

    public function test_dashboard_counts_only_articles_that_are_published_now(): void
    {
        $this->actingAs($this->admin);

        Article::create([
            'title' => 'Sudah Terbit',
            'slug' => 'sudah-terbit',
            'is_published' => true,
            'published_at' => now()->subDay(),
        ]);

        Article::create([
            'title' => 'Terjadwal',
            'slug' => 'terjadwal',
            'is_published' => true,
            'published_at' => now()->addWeek(),
        ]);

        Article::create([
            'title' => 'Draft',
            'slug' => 'draft',
            'is_published' => false,
            'published_at' => now()->subDay(),
        ]);

        $this->get(route('admin.dashboard'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('stats.articles_published', 1)
            );
    }

    public function test_settings_reject_invalid_cta_url_and_email(): void
    {
        $this->actingAs($this->admin);

        $this->put(route('admin.settings.update'), [
            'hero_cta_url' => 'kontak',
            'hero_secondary_cta_url' => 'javascript:alert(1)',
            'contact_email' => 'bukan-email',
            '_tab' => 'homepage',
        ])->assertSessionHasErrors(['hero_cta_url', 'hero_secondary_cta_url', 'contact_email']);
    }

    public function test_settings_accept_internal_paths_external_urls_and_valid_email(): void
    {
        $this->actingAs($this->admin);

        $this->put(route('admin.settings.update'), [
            'hero_cta_url' => '/kontak',
            'hero_secondary_cta_url' => 'https://example.com/layanan',
            'contact_email' => 'halo@example.com',
            '_tab' => 'homepage',
        ])->assertSessionHasNoErrors()
            ->assertRedirect(route('admin.settings.edit', ['tab' => 'homepage']));
    }
}
