<?php

namespace Tests\Feature;

use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia as Assert;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Integrasi portofolio: data proyek di Admin Web/API mobile harus tampil di
 * beranda berapa pun jumlahnya, dan setiap mutasi API langsung membuang cache
 * `home_data` supaya beranda tidak menunggu TTL 300 detik.
 */
class ProjectPortfolioIntegrationTest extends TestCase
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

    private function asApiAdmin(): User
    {
        $admin = $this->admin();
        Sanctum::actingAs($admin);

        return $admin;
    }

    private function project(string $title, int $sortOrder, bool $published = true): Project
    {
        return Project::create([
            'title' => $title,
            'slug' => \Illuminate\Support\Str::slug($title),
            'category' => 'Network Infrastructure',
            'is_published' => $published,
            'sort_order' => $sortOrder,
        ]);
    }

    private function homepageTitles(): array
    {
        $titles = [];

        $this->get('/')->assertInertia(function (Assert $page) use (&$titles) {
            $titles = collect($page->toArray()['props']['projects'])->pluck('title')->all();
        });

        return $titles;
    }

    public function test_homepage_shows_every_published_project_even_beyond_six(): void
    {
        for ($i = 1; $i <= 8; $i++) {
            $this->project("Proyek Ke-{$i}", $i);
        }

        $response = $this->get('/');

        $response->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Home')
            ->has('projects', 8)
            ->where('projects.6.title', 'Proyek Ke-7')
            ->where('projects.7.title', 'Proyek Ke-8'));
    }

    public function test_homepage_skips_draft_projects(): void
    {
        $this->project('Proyek Tayang', 1);
        $this->project('Proyek Draf', 2, false);

        $response = $this->get('/');

        $response->assertInertia(fn (Assert $page) => $page
            ->has('projects', 1)
            ->where('projects.0.title', 'Proyek Tayang'));
    }

    public function test_homepage_orders_projects_by_sort_order(): void
    {
        $this->project('Proyek Ketiga', 30);
        $this->project('Proyek Pertama', 10);
        $this->project('Proyek Kedua', 20);

        $this->assertSame(
            ['Proyek Pertama', 'Proyek Kedua', 'Proyek Ketiga'],
            $this->homepageTitles(),
        );
    }

    public function test_homepage_order_is_deterministic_when_sort_order_ties(): void
    {
        $first = $this->project('Proyek Seri A', 5);
        $second = $this->project('Proyek Seri B', 5);
        $third = $this->project('Proyek Seri C', 5);

        $expected = [
            [$first->id, $second->id, $third->id],
            [$first->id, $second->id, $third->id],
        ];

        $actual = [];

        foreach ([1, 2] as $attempt) {
            Cache::forget('home_data');

            $this->get('/')->assertInertia(function (Assert $page) use (&$actual) {
                $actual[] = collect($page->toArray()['props']['projects'])->pluck('id')->all();
            });
        }

        $this->assertSame($expected, $actual);
    }

    public function test_api_create_invalidates_homepage_cache(): void
    {
        $this->asApiAdmin();
        Cache::put('home_data', ['cached' => true], 300);

        $this->postJson('/api/admin/projects', [
            'title' => 'Proyek Dari Mobile',
            'sort_order' => 1,
        ])->assertCreated();

        $this->assertFalse(Cache::has('home_data'));
    }

    public function test_api_update_and_destroy_invalidate_homepage_cache(): void
    {
        $this->asApiAdmin();
        $project = $this->project('Proyek Mobile', 1);

        Cache::put('home_data', ['cached' => true], 300);
        $this->putJson("/api/admin/projects/{$project->id}", ['title' => 'Proyek Mobile Revisi'])
            ->assertOk();
        $this->assertFalse(Cache::has('home_data'));

        Cache::put('home_data', ['cached' => true], 300);
        $this->deleteJson("/api/admin/projects/{$project->id}")->assertOk();
        $this->assertFalse(Cache::has('home_data'));
    }

    public function test_failed_api_mutation_keeps_homepage_cache(): void
    {
        $this->asApiAdmin();
        $project = $this->project('Proyek Tetap', 1);

        Cache::put('home_data', ['cached' => true], 300);
        $this->postJson('/api/admin/projects', ['title' => ''])
            ->assertStatus(422);
        $this->assertTrue(Cache::has('home_data'));

        Cache::put('home_data', ['cached' => true], 300);
        $this->putJson("/api/admin/projects/{$project->id}", ['title' => ''])
            ->assertStatus(422);
        $this->assertTrue(Cache::has('home_data'));

        Cache::put('home_data', ['cached' => true], 300);
        $this->deleteJson('/api/admin/projects/999999')->assertNotFound();
        $this->assertTrue(Cache::has('home_data'));
    }

    public function test_api_create_without_is_published_creates_published_project(): void
    {
        $this->asApiAdmin();

        $this->postJson('/api/admin/projects', ['title' => 'Proyek Tanpa Status'])
            ->assertCreated()
            ->assertJsonPath('data.is_published', true);

        $this->assertDatabaseHas('projects', [
            'title' => 'Proyek Tanpa Status',
            'is_published' => true,
        ]);
    }

    public function test_api_create_with_false_is_published_creates_draft(): void
    {
        $this->asApiAdmin();

        $this->postJson('/api/admin/projects', ['title' => 'Proyek Draf Mobile', 'is_published' => false])
            ->assertCreated()
            ->assertJsonPath('data.is_published', false);

        $this->assertDatabaseHas('projects', [
            'title' => 'Proyek Draf Mobile',
            'is_published' => false,
        ]);
    }

    public function test_api_update_without_is_published_keeps_previous_status(): void
    {
        $this->asApiAdmin();
        $project = $this->project('Proyek Tayang', 1, true);

        $this->putJson("/api/admin/projects/{$project->id}", ['title' => 'Proyek Tayang Revisi'])
            ->assertOk()
            ->assertJsonPath('data.is_published', true);

        $this->assertTrue($project->fresh()->is_published);
    }

    public function test_api_update_with_false_is_published_turns_project_into_draft(): void
    {
        $this->asApiAdmin();
        $project = $this->project('Proyek Tayang', 1, true);

        $this->putJson("/api/admin/projects/{$project->id}", [
            'title' => 'Proyek Tayang',
            'is_published' => false,
        ])->assertOk()->assertJsonPath('data.is_published', false);

        $this->assertFalse($project->fresh()->is_published);
    }

    public function test_api_rejects_non_boolean_is_published(): void
    {
        $this->asApiAdmin();

        $this->postJson('/api/admin/projects', [
            'title' => 'Proyek Status Aneh',
            'is_published' => 'kadang',
        ])->assertStatus(422)->assertJsonValidationErrors('is_published');

        $this->assertDatabaseCount('projects', 0);
    }

    /**
     * Bukti ujung-ke-ujung: beranda sudah di-cache, lalu proyek dibuat lewat API
     * mobile, dan proyek itu langsung muncul di props beranda.
     */
    public function test_homepage_reflects_api_create_without_waiting_for_cache_ttl(): void
    {
        $this->project('Proyek Lama', 1);
        $this->assertSame(['Proyek Lama'], $this->homepageTitles());

        $this->asApiAdmin();
        $this->postJson('/api/admin/projects', [
            'title' => 'Proyek Baru Mobile',
            'sort_order' => 2,
        ])->assertCreated();

        $this->assertSame(['Proyek Lama', 'Proyek Baru Mobile'], $this->homepageTitles());
    }

    public function test_homepage_payload_omits_unused_description(): void
    {
        $this->project('Proyek Deskripsi', 1);

        $this->get('/')->assertInertia(function (Assert $page) {
            $project = $page->toArray()['props']['projects'][0];

            $this->assertArrayNotHasKey('description', $project);
            $this->assertArrayHasKey('thumbnail', $project);
            $this->assertArrayHasKey('client', $project);
        });
    }
}
