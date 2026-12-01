<?php

namespace Tests\Feature;

use App\Models\Service;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ServiceAdminFormTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('public');
    }

    public function test_admin_edit_form_restores_hero_background_controls_with_browser_safe_submit(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $service = Service::create([
            'name' => 'Web Development',
            'slug' => 'web-development',
            'short_description' => 'Pembuatan website profesional.',
            'is_published' => true,
            'hero_background_image' => 'services-bg/existing.jpg',
        ]);
        Storage::disk('public')->put('services-bg/existing.jpg', 'isi');

        $this->actingAs($admin)
            ->get(route('admin.services.edit', $service))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Services/Form')
                ->where('service.hero_background_image', 'services-bg/existing.jpg'));

        $source = file_get_contents(resource_path('js/Pages/Admin/Services/Form.tsx'));

        foreach ([
            'Background Hero',
            'Belum ada background',
            'Unggah Background',
            'Hapus Background',
            'Ganti Background',
            'service-hero-background',
            'hero_background_image',
            'remove_hero_background',
            // Batas 4MB dan pembuatan pratinjau kini ditangani hook crop bersama.
            'maxBytes: 4 * 1024 * 1024',
            '1920 × 1080',
            'useImageCrop',
            'heroCrop.select',
        ] as $control) {
            $this->assertStringContainsString($control, $source, "Kontrol hero tidak ada: {$control}");
        }

        $this->assertStringContainsString('id="service-image"', $source);
        $this->assertStringContainsString('_method: "put"', $source);
        $this->assertStringContainsString('forceFormData: true', $source);
        $this->assertStringNotContainsString('const { data, setData, put,', $source);
    }

    public function test_update_without_hero_change_keeps_hero_and_updates_basic_fields_and_thumbnail(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $service = Service::create([
            'name' => 'Web Development',
            'slug' => 'web-development',
            'short_description' => 'Deskripsi lama.',
            'is_published' => true,
            'sort_order' => 1,
            'image' => 'services/lama.jpg',
            'hero_background_image' => 'services-bg/existing.jpg',
        ]);
        Storage::disk('public')->put('services/lama.jpg', 'isi lama');
        Storage::disk('public')->put('services-bg/existing.jpg', 'isi');

        $section = $service->sections()->create([
            'type' => 'content',
            'title' => 'Section lama',
            'sort_order' => 1,
            'is_visible' => true,
        ]);

        // Payload ini mereproduksi form: field hero dikirim kosong dan flag hapus
        // tetap "0", sehingga background lama harus tetap dipakai.
        $this->actingAs($admin)
            ->put(route('admin.services.update', $service), [
                'name' => 'Web Development Baru',
                'short_description' => 'Deskripsi baru.',
                'image' => UploadedFile::fake()->image('thumb.png', 120, 80),
                'is_published' => true,
                'sort_order' => 3,
                'hero_background_image' => '',
                'remove_hero_background' => '0',
            ])
            ->assertRedirect(route('admin.services.index'));

        $service->refresh();

        $this->assertSame('Web Development Baru', $service->name);
        $this->assertSame('Deskripsi baru.', $service->short_description);
        $this->assertSame('services-bg/existing.jpg', $service->hero_background_image);
        Storage::disk('public')->assertExists('services-bg/existing.jpg');

        $this->assertStringStartsWith('services/', $service->image);
        $this->assertNotSame('services/lama.jpg', $service->image);
        Storage::disk('public')->assertMissing('services/lama.jpg');
        Storage::disk('public')->assertExists($service->image);

        $this->assertSame($section->id, $service->sections()->first()->id);
        $this->assertSame('Section lama', $service->sections()->first()->title);
    }

    public function test_admin_index_sends_hero_background_without_thumbnail_fields(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        Service::create([
            'name' => 'Web Development',
            'slug' => 'web-development',
            'image' => 'services/web.jpg',
            'icon' => 'code',
            'hero_background_image' => 'services-bg/web.jpg',
            'is_published' => true,
            'sort_order' => 1,
        ]);

        Service::create([
            'name' => 'CCTV',
            'slug' => 'cctv',
            'image' => 'services/cctv.jpg',
            'is_published' => true,
            'sort_order' => 2,
        ]);

        $this->actingAs($admin)
            ->get(route('admin.services.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Services/Index')
                ->where('services.data', function ($items) {
                    $items = collect($items);
                    $withHero = $items->firstWhere('slug', 'web-development');
                    $withoutHero = $items->firstWhere('slug', 'cctv');

                    return $withHero['hero_background_image'] === 'services-bg/web.jpg'
                        && $withoutHero['hero_background_image'] === null
                        && ! array_key_exists('image', $withHero)
                        && ! array_key_exists('icon', $withHero)
                        && ! array_key_exists('image', $withoutHero);
                }));

        $source = file_get_contents(resource_path('js/Pages/Admin/Services/Index.tsx'));

        $this->assertStringContainsString('Hero Background', $source);
        $this->assertStringContainsString('storageUrl(service.hero_background_image)', $source);
        $this->assertStringContainsString('Navy Default', $source);
        $this->assertStringNotContainsString('Thumbnail', $source);
        $this->assertStringNotContainsString('storageUrl(s.image)', $source);
    }
}
