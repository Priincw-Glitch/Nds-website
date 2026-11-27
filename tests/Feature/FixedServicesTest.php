<?php

namespace Tests\Feature;

use App\Models\Service;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class FixedServicesTest extends TestCase
{
    use RefreshDatabase;

    private const NAMES = [
        'web-development' => 'Web Development',
        'software-application' => 'Software Application',
        'management-network' => 'Management Network',
        'it-consultant' => 'IT Consultant',
        'server-management' => 'Server Management',
        'cctv' => 'CCTV',
    ];

    protected User $admin;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('public');
        $this->admin = User::factory()->create(['role' => 'admin']);

        foreach (array_values(Service::FIXED_SLUGS) as $index => $slug) {
            Service::create([
                'name' => self::NAMES[$slug],
                'slug' => $slug,
                'short_description' => 'Deskripsi ' . self::NAMES[$slug] . '.',
                'is_published' => true,
                'sort_order' => $index + 1,
            ]);
        }
    }

    public function test_admin_index_only_lists_the_six_fixed_services(): void
    {
        Service::create([
            'name' => 'ZZ Temp Hero Check',
            'slug' => 'zz-temp-hero-check',
            'is_published' => true,
            'sort_order' => 999,
        ]);

        $this->actingAs($this->admin)
            ->get(route('admin.services.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Services/Index')
                ->where('services.total', 6)
                ->where('services.data', fn ($items) => count($items) === 6
                    && ! collect($items)->contains('slug', 'zz-temp-hero-check')));
    }

    public function test_extra_service_is_hidden_from_public_pages(): void
    {
        Service::create([
            'name' => 'ZZ Temp Hero Check',
            'slug' => 'zz-temp-hero-check',
            'is_published' => true,
            'sort_order' => 999,
        ]);

        $this->get(route('home'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Home')
                ->where('services', fn ($items) => count($items) === 6
                    && ! collect($items)->contains('slug', 'zz-temp-hero-check')));

        $this->get('/services/zz-temp-hero-check')->assertNotFound();
    }

    public function test_create_is_blocked_on_admin_web_and_admin_api(): void
    {
        $this->actingAs($this->admin);

        $this->post('/admin/services', [
            'name' => 'Layanan Ketujuh',
            'short_description' => 'Tidak boleh dibuat.',
        ])->assertStatus(405);

        $this->postJson('/api/admin/services', [
            'name' => 'Layanan Ketujuh',
            'short_description' => 'Tidak boleh dibuat.',
        ])->assertStatus(405);

        $this->assertSame(6, Service::count());
        $this->assertDatabaseMissing('services', ['name' => 'Layanan Ketujuh']);
    }

    public function test_delete_is_blocked_on_admin_web_and_admin_api(): void
    {
        $service = Service::where('slug', 'web-development')->firstOrFail();
        $service->update(['hero_background_image' => 'services-bg/keep.jpg']);
        Storage::disk('public')->put('services-bg/keep.jpg', 'isi');

        $this->actingAs($this->admin);

        $this->delete('/admin/services/' . $service->id)->assertStatus(405);
        $this->deleteJson('/api/admin/services/' . $service->id)->assertStatus(405);

        $this->assertSame(6, Service::count());
        $this->assertDatabaseHas('services', ['id' => $service->id]);
        Storage::disk('public')->assertExists('services-bg/keep.jpg');
    }

    public function test_all_six_fixed_services_can_still_be_edited(): void
    {
        $this->actingAs($this->admin);

        foreach (Service::FIXED_SLUGS as $slug) {
            $service = Service::where('slug', $slug)->firstOrFail();

            $this->put(route('admin.services.update', $service), [
                'name' => self::NAMES[$slug],
                'short_description' => 'Deskripsi diperbarui ' . self::NAMES[$slug] . '.',
                'is_published' => true,
                'sort_order' => $service->sort_order,
            ])->assertRedirect(route('admin.services.index'));

            $this->assertSame(
                'Deskripsi diperbarui ' . self::NAMES[$slug] . '.',
                $service->fresh()->short_description,
            );
        }
    }

    public function test_non_fixed_service_cannot_be_edited_through_admin(): void
    {
        $extra = Service::create([
            'name' => 'ZZ Temp Hero Check',
            'slug' => 'zz-temp-hero-check',
            'is_published' => true,
        ]);

        $this->actingAs($this->admin);

        $this->get('/admin/services/' . $extra->id . '/edit')->assertNotFound();
        $this->put('/admin/services/' . $extra->id, [
            'name' => 'ZZ Temp Hero Check',
        ])->assertNotFound();
        $this->getJson('/api/admin/services/' . $extra->id)->assertNotFound();
        $this->putJson('/api/admin/services/' . $extra->id, [
            'name' => 'ZZ Temp Hero Check',
        ])->assertNotFound();

        $this->assertDatabaseHas('services', ['id' => $extra->id, 'slug' => 'zz-temp-hero-check']);
    }
}
