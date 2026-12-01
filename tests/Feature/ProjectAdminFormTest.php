<?php

namespace Tests\Feature;

use App\Models\Project;
use App\Models\User;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Mockery;
use Tests\TestCase;

class ProjectAdminFormTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    private function admin(): User
    {
        return User::factory()->create([
            'email' => 'admin@nds.test',
            'username' => 'admin_nds',
            'password' => Hash::make('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
    }

    public function test_store_keeps_title_and_slug_sent_by_the_form(): void
    {
        $this->actingAs($this->admin())
            ->post(route('admin.projects.store'), [
                'title' => 'Implementasi Jaringan Fiber Optic',
                'slug' => 'implementasi-jaringan-fiber-optic',
                'category' => 'Network Infrastructure',
                'client' => 'PT Multi Bangun Solusi',
                'description' => 'Deskripsi proyek.',
                'sort_order' => 1,
                'is_published' => '1',
            ])
            ->assertRedirect(route('admin.projects.index'))
            ->assertSessionHasNoErrors();

        $this->assertDatabaseHas('projects', [
            'title' => 'Implementasi Jaringan Fiber Optic',
            'slug' => 'implementasi-jaringan-fiber-optic',
        ]);
    }

    /**
     * Form hanya mengirim PUT lewat method spoofing (POST + _method) karena
     * body multipart pada PUT tidak diurai PHP.
     */
    public function test_update_keeps_title_and_slug_sent_via_method_spoofing(): void
    {
        $project = Project::create([
            'title' => 'Proyek Lama',
            'slug' => 'proyek-lama',
            'is_published' => true,
        ]);

        $this->actingAs($this->admin())
            ->post(route('admin.projects.update', $project->id), [
                '_method' => 'put',
                'title' => 'Proyek Baru',
                'slug' => 'proyek-baru',
                'category' => 'Network Infrastructure',
                'sort_order' => 2,
                'is_published' => '1',
            ])
            ->assertRedirect(route('admin.projects.index'))
            ->assertSessionHasNoErrors();

        $this->assertDatabaseHas('projects', [
            'id' => $project->id,
            'title' => 'Proyek Baru',
            'slug' => 'proyek-baru',
        ]);
    }

    public function test_empty_title_and_slug_still_fail_validation_on_their_own_fields(): void
    {
        $this->actingAs($this->admin())
            ->post(route('admin.projects.store'), [
                'title' => '',
                'slug' => '',
            ])
            ->assertSessionHasErrors(['title', 'slug']);

        $this->assertDatabaseCount('projects', 0);
    }

    public function test_thumbnail_upload_still_works_on_store_and_update(): void
    {
        Storage::fake('public');
        $admin = $this->admin();

        $this->actingAs($admin)
            ->post(route('admin.projects.store'), [
                'title' => 'Proyek Dengan Gambar',
                'slug' => 'proyek-dengan-gambar',
                'thumbnail' => UploadedFile::fake()->image('thumb.png', 20, 20),
            ])
            ->assertSessionHasNoErrors();

        $project = Project::where('slug', 'proyek-dengan-gambar')->firstOrFail();
        $this->assertNotNull($project->thumbnail);
        Storage::disk('public')->assertExists($project->thumbnail);

        $this->actingAs($admin)
            ->post(route('admin.projects.update', $project->id), [
                '_method' => 'put',
                'title' => 'Proyek Dengan Gambar Baru',
                'slug' => 'proyek-dengan-gambar-baru',
                'thumbnail' => UploadedFile::fake()->image('thumb2.png', 20, 20),
            ])
            ->assertSessionHasNoErrors();

        $project->refresh();
        $this->assertSame('Proyek Dengan Gambar Baru', $project->title);
        $this->assertNotNull($project->thumbnail);
        Storage::disk('public')->assertExists($project->thumbnail);
    }

    public function test_update_without_new_thumbnail_keeps_the_existing_photo(): void
    {
        Storage::fake('public');
        $project = Project::create([
            'title' => 'Proyek Lama',
            'slug' => 'proyek-lama',
            'thumbnail' => 'projects/lama.jpg',
            'is_published' => true,
        ]);
        Storage::disk('public')->put('projects/lama.jpg', 'foto lama');

        $this->actingAs($this->admin())
            ->post(route('admin.projects.update', $project->id), [
                '_method' => 'put',
                'title' => 'Proyek Baru',
                'slug' => 'proyek-baru',
            ])
            ->assertRedirect(route('admin.projects.index'))
            ->assertSessionHasNoErrors();

        $project->refresh();
        $this->assertSame('projects/lama.jpg', $project->thumbnail);
        Storage::disk('public')->assertExists('projects/lama.jpg');
    }

    public function test_update_with_new_thumbnail_saves_the_new_file_and_drops_the_old_one(): void
    {
        Storage::fake('public');
        $project = Project::create([
            'title' => 'Proyek Lama',
            'slug' => 'proyek-lama',
            'thumbnail' => 'projects/lama.jpg',
            'is_published' => true,
        ]);
        Storage::disk('public')->put('projects/lama.jpg', 'foto lama');

        $this->actingAs($this->admin())
            ->post(route('admin.projects.update', $project->id), [
                '_method' => 'put',
                'title' => 'Proyek Lama',
                'slug' => 'proyek-lama',
                'thumbnail' => UploadedFile::fake()->image('baru.jpg', 40, 30),
            ])
            ->assertRedirect(route('admin.projects.index'))
            ->assertSessionHasNoErrors();

        $project->refresh();
        $this->assertNotSame('projects/lama.jpg', $project->thumbnail);
        Storage::disk('public')->assertExists($project->thumbnail);
        Storage::disk('public')->assertMissing('projects/lama.jpg');
    }

    public function test_failed_thumbnail_storage_keeps_the_old_photo_and_returns_a_clear_error(): void
    {
        Storage::fake('public');
        $project = Project::create([
            'title' => 'Proyek Lama',
            'slug' => 'proyek-lama',
            'thumbnail' => 'projects/lama.jpg',
            'is_published' => true,
        ]);
        Storage::disk('public')->put('projects/lama.jpg', 'foto lama');
        $oldAbsolutePath = Storage::disk('public')->path('projects/lama.jpg');

        $disk = Mockery::mock(Filesystem::class);
        $disk->shouldReceive('putFile')->once()->andThrow(new \RuntimeException('No space left on device'));
        Storage::shouldReceive('disk')->with('public')->andReturn($disk);

        $response = $this->actingAs($this->admin())
            ->from(route('admin.projects.edit', $project->id))
            ->post(route('admin.projects.update', $project->id), [
                '_method' => 'put',
                'title' => 'Proyek Baru',
                'slug' => 'proyek-baru',
                'thumbnail' => UploadedFile::fake()->image('baru.jpg', 40, 30),
            ]);

        $response->assertRedirect(route('admin.projects.edit', $project->id));
        $response->assertSessionHasErrors('thumbnail');

        $project->refresh();
        $this->assertSame('Proyek Lama', $project->title);
        $this->assertSame('projects/lama.jpg', $project->thumbnail);
        $this->assertFileExists($oldAbsolutePath);
    }

    public function test_invalid_thumbnail_file_returns_validation_error_instead_of_server_error(): void
    {
        Storage::fake('public');
        $project = Project::create([
            'title' => 'Proyek Lama',
            'slug' => 'proyek-lama',
            'thumbnail' => 'projects/lama.jpg',
            'is_published' => true,
        ]);
        Storage::disk('public')->put('projects/lama.jpg', 'foto lama');

        $this->actingAs($this->admin())
            ->post(route('admin.projects.update', $project->id), [
                '_method' => 'put',
                'title' => 'Proyek Lama',
                'slug' => 'proyek-lama',
                'thumbnail' => UploadedFile::fake()->create('dokumen.txt', 4, 'text/plain'),
            ])
            ->assertSessionHasErrors('thumbnail');

        $project->refresh();
        $this->assertSame('projects/lama.jpg', $project->thumbnail);
        Storage::disk('public')->assertExists('projects/lama.jpg');
    }

    /**
     * Hapus dikirim sebagai POST + _method=DELETE karena web server produksi
     * menolak verb DELETE sebelum request sampai ke Laravel. Route, middleware,
     * dan controller destroy tetap yang sama.
     */
    public function test_admin_can_delete_project_with_method_spoofing_and_its_photo(): void
    {
        Storage::fake('public');
        $project = Project::create([
            'title' => 'Proyek Dihapus',
            'slug' => 'proyek-dihapus',
            'thumbnail' => 'projects/hapus.jpg',
            'is_published' => true,
        ]);
        Storage::disk('public')->put('projects/hapus.jpg', 'foto');

        $this->actingAs($this->admin())
            ->post(route('admin.projects.destroy', $project->id), ['_method' => 'DELETE'])
            ->assertRedirect(route('admin.projects.index'))
            ->assertSessionHas('success');

        $this->assertDatabaseMissing('projects', ['id' => $project->id]);
        Storage::disk('public')->assertMissing('projects/hapus.jpg');
    }

    public function test_customer_cannot_delete_project(): void
    {
        $project = Project::create([
            'title' => 'Proyek Aman',
            'slug' => 'proyek-aman',
            'is_published' => true,
        ]);

        $customer = User::factory()->create([
            'email' => 'customer@nds.test',
            'username' => 'customer_nds',
            'password' => Hash::make('Secret123!'),
            'role' => 'customer',
            'status' => 'active',
        ]);

        $this->actingAs($customer)
            ->post(route('admin.projects.destroy', $project->id), ['_method' => 'DELETE'])
            ->assertForbidden();

        $this->assertDatabaseHas('projects', ['id' => $project->id]);
    }

    public function test_duplicate_slug_is_reported_on_the_slug_field(): void
    {
        Project::create([
            'title' => 'Proyek Ada',
            'slug' => 'proyek-ada',
            'is_published' => true,
        ]);

        $this->actingAs($this->admin())
            ->post(route('admin.projects.store'), [
                'title' => 'Proyek Lain',
                'slug' => 'proyek-ada',
            ])
            ->assertSessionHasErrors('slug');

        $this->assertDatabaseCount('projects', 1);
    }
}
