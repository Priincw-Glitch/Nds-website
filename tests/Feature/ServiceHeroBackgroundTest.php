<?php

namespace Tests\Feature;

use App\Models\Service;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Background hero individual per layanan: unggah, ganti, hapus, validasi,
 * otorisasi, dan keamanan file lama saat penyimpanan baru gagal/ditolak.
 */
class ServiceHeroBackgroundTest extends TestCase
{
    use RefreshDatabase;

    protected User $admin;
    protected Service $service;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::factory()->create(['role' => 'admin']);
        $this->service = Service::create([
            'name' => 'Web Development',
            'slug' => 'web-development',
            'short_description' => 'Pembuatan website profesional.',
            'is_published' => true,
        ]);

        Storage::fake('public');
    }

    public function test_admin_can_upload_hero_background(): void
    {
        $this->actingAs($this->admin);

        $response = $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('bg-web.png', 1920, 1080),
        ]);

        $response->assertRedirect(route('admin.services.index'));
        $this->service->refresh();

        $this->assertNotNull($this->service->hero_background_image);
        $this->assertStringStartsWith('services-bg/', $this->service->hero_background_image);
        Storage::disk('public')->assertExists($this->service->hero_background_image);
    }

    public function test_uploading_background_for_one_service_does_not_change_another(): void
    {
        $this->actingAs($this->admin);

        $other = Service::create([
            'name' => 'CCTV',
            'slug' => 'cctv',
            'is_published' => true,
            'hero_background_image' => 'services-bg/cctv-lama.jpg',
        ]);
        Storage::disk('public')->put('services-bg/cctv-lama.jpg', 'isi lama');

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('bg-web-baru.png'),
        ])->assertRedirect(route('admin.services.index'));

        $this->service->refresh();
        $other->refresh();

        $this->assertStringStartsWith('services-bg/', $this->service->hero_background_image);
        Storage::disk('public')->assertExists($this->service->hero_background_image);
        $this->assertSame('services-bg/cctv-lama.jpg', $other->hero_background_image);
        Storage::disk('public')->assertExists('services-bg/cctv-lama.jpg');
    }

    public function test_create_endpoint_is_blocked_even_with_hero_background(): void
    {
        $this->actingAs($this->admin);

        $this->postJson('/api/admin/services', [
            'name' => 'Software Application',
            'hero_background_image' => UploadedFile::fake()->image('bg-software.jpg'),
        ])->assertStatus(405);

        $this->assertDatabaseMissing('services', ['slug' => 'software-application']);
        Storage::disk('public')->assertDirectoryEmpty('services-bg');
    }

    public function test_replace_deletes_old_background_after_new_upload_succeeds(): void
    {
        $this->actingAs($this->admin);

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('lama.png'),
        ]);

        $this->service->refresh();
        $oldPath = $this->service->hero_background_image;

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('baru.png'),
        ]);

        $this->service->refresh();
        $this->assertNotSame($oldPath, $this->service->hero_background_image);
        Storage::disk('public')->assertExists($this->service->hero_background_image);
        Storage::disk('public')->assertMissing($oldPath);
    }

    public function test_old_background_survives_when_new_upload_is_rejected(): void
    {
        $this->actingAs($this->admin);

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('lama.png'),
        ]);

        $this->service->refresh();
        $oldPath = $this->service->hero_background_image;

        // File > 4 MB ditolak validasi: tidak boleh menyentuh data maupun file lama.
        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->create('gede.png', 5000, 'image/png'),
        ])->assertSessionHasErrors(['hero_background_image']);

        $this->service->refresh();
        $this->assertSame($oldPath, $this->service->hero_background_image);
        Storage::disk('public')->assertExists($oldPath);
    }

    public function test_remove_background_deletes_file_and_clears_column(): void
    {
        $this->actingAs($this->admin);

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('bg.png'),
        ]);

        $this->service->refresh();
        $path = $this->service->hero_background_image;

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'remove_hero_background' => '1',
        ]);

        $this->service->refresh();
        $this->assertNull($this->service->hero_background_image);
        Storage::disk('public')->assertMissing($path);
    }

    public function test_rejects_invalid_format(): void
    {
        $this->actingAs($this->admin);

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->create('berkas.pdf', 100, 'application/pdf'),
        ])->assertSessionHasErrors(['hero_background_image']);

        $this->assertNull($this->service->fresh()->hero_background_image);
    }

    public function test_rejects_file_over_4mb(): void
    {
        $this->actingAs($this->admin);

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->create('webp.webp', 4500, 'image/webp'),
        ])->assertSessionHasErrors(['hero_background_image']);
    }

    public function test_guest_cannot_upload_background(): void
    {
        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('bg.png'),
        ])->assertRedirect();

        $this->service->refresh();
        $this->assertNull($this->service->hero_background_image);
    }

    public function test_customer_cannot_upload_background(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'customer']));

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('bg.png'),
        ])->assertForbidden();

        $this->service->refresh();
        $this->assertNull($this->service->hero_background_image);
    }

    public function test_admin_edit_page_exposes_service_own_background(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/web-dev.jpg']);

        $this->get(route('admin.services.edit', $this->service))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Services/Form')
                ->where('service.hero_background_image', 'services-bg/web-dev.jpg'));
    }

    public function test_editing_other_fields_keeps_existing_background(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        // Form admin selalu mengirim field background kosong: itu tidak boleh
        // dianggap perintah menghapus.
        $this->put(route('admin.services.update', $this->service), [
            'name' => 'Web Development Baru',
            'hero_background_image' => '',
            'remove_hero_background' => '0',
        ])->assertRedirect(route('admin.services.index'));

        $this->service->refresh();
        $this->assertSame('services-bg/lama.png', $this->service->hero_background_image);
        $this->assertSame('Web Development Baru', $this->service->name);
        Storage::disk('public')->assertExists('services-bg/lama.png');
    }

    public function test_failed_update_keeps_old_background_and_removes_new_upload(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        Service::updating(function () {
            throw new \RuntimeException('simulasi penyimpanan database gagal');
        });

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('baru.png'),
        ])->assertSessionHas('error');

        $this->service->refresh();
        $this->assertSame('services-bg/lama.png', $this->service->hero_background_image);
        $this->assertSame(['services-bg/lama.png'], Storage::disk('public')->allFiles('services-bg'));
    }

    public function test_failed_update_on_remove_keeps_file_and_value(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        Service::updating(function () {
            throw new \RuntimeException('simulasi penyimpanan database gagal');
        });

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'remove_hero_background' => '1',
        ])->assertSessionHas('error');

        $this->service->refresh();
        $this->assertSame('services-bg/lama.png', $this->service->hero_background_image);
        Storage::disk('public')->assertExists('services-bg/lama.png');
    }

    public function test_storage_failure_on_upload_keeps_old_background(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        $this->fakeFailingUploads();

        $this->put(route('admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('baru.png'),
        ])->assertSessionHasErrors(['hero_background_image']);

        $this->service->refresh();
        $this->assertSame('services-bg/lama.png', $this->service->hero_background_image);
    }

    public function test_api_update_replaces_background(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        $response = $this->put(route('api.admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('baru.png'),
        ]);

        $response->assertOk();

        $this->service->refresh();
        $newPath = $this->service->hero_background_image;

        $this->assertNotNull($newPath);
        $this->assertStringStartsWith('services-bg/', $newPath);
        $this->assertSame($newPath, $response->json('data.hero_background_image'));
        Storage::disk('public')->assertExists($newPath);
        Storage::disk('public')->assertMissing('services-bg/lama.png');
    }

    public function test_api_removes_background(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        $this->putJson(route('api.admin.services.update', $this->service), [
            'name' => $this->service->name,
            'remove_hero_background' => true,
        ])->assertOk()->assertJsonPath('data.hero_background_image', null);

        $this->assertNull($this->service->fresh()->hero_background_image);
        Storage::disk('public')->assertMissing('services-bg/lama.png');
    }

    public function test_api_rejects_upload_and_remove_in_one_request(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        $this->withHeader('Accept', 'application/json')
            ->put(route('api.admin.services.update', $this->service), [
                'name' => $this->service->name,
                'hero_background_image' => UploadedFile::fake()->image('baru.png'),
                'remove_hero_background' => '1',
            ])->assertStatus(422)->assertJsonValidationErrors(['hero_background_image']);

        $this->service->refresh();
        $this->assertSame('services-bg/lama.png', $this->service->hero_background_image);
        $this->assertSame(['services-bg/lama.png'], Storage::disk('public')->allFiles('services-bg'));
    }

    public function test_api_reports_storage_failure_without_touching_data(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/lama.png']);
        Storage::disk('public')->put('services-bg/lama.png', 'isi');

        $this->fakeFailingUploads();

        $this->put(route('api.admin.services.update', $this->service), [
            'name' => $this->service->name,
            'hero_background_image' => UploadedFile::fake()->image('baru.png'),
        ])->assertStatus(500)->assertJsonStructure(['message', 'errors']);

        $this->service->refresh();
        $this->assertSame('services-bg/lama.png', $this->service->hero_background_image);
    }

    public function test_delete_service_endpoint_is_blocked_and_keeps_hero_file(): void
    {
        $this->actingAs($this->admin);
        $this->service->update(['hero_background_image' => 'services-bg/keep.png']);
        Storage::disk('public')->put('services-bg/keep.png', 'isi');

        $this->delete('/admin/services/' . $this->service->id)->assertStatus(405);
        $this->deleteJson('/api/admin/services/' . $this->service->id)->assertStatus(405);

        $this->assertDatabaseHas('services', ['id' => $this->service->id]);
        Storage::disk('public')->assertExists('services-bg/keep.png');
    }

    public function test_detail_page_sends_service_own_background(): void
    {
        $this->service->update([
            'hero_background_image' => 'services-bg/web-dev.jpg',
        ]);
        Storage::disk('public')->put('services-bg/web-dev.jpg', 'dummy');

        // Service lain dengan background berbeda: gambar tidak boleh tertukar.
        $other = Service::create([
            'name' => 'CCTV',
            'slug' => 'cctv',
            'is_published' => true,
            'hero_background_image' => 'services-bg/cctv.jpg',
        ]);
        Storage::disk('public')->put('services-bg/cctv.jpg', 'dummy');

        $this->get(route('services.show', $this->service->slug))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('ServiceDetail')
                ->where('service.hero_background_image', 'services-bg/web-dev.jpg'));

        $this->get(route('services.show', $other->slug))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('ServiceDetail')
                ->where('service.hero_background_image', 'services-bg/cctv.jpg'));
    }

    /**
     * Disk publik dibuat selalu gagal menulis, seperti disk penuh atau tidak
     * bisa diakses: putFileAs() mengembalikan false, bukan exception.
     */
    private function fakeFailingUploads(): void
    {
        $disk = Storage::disk('public');
        $failing = \Mockery::mock($disk)->makePartial();
        $failing->shouldReceive('putFileAs')->andReturn(false);

        Storage::set('public', $failing);
    }
}
