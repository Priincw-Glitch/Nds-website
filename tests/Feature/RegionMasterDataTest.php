<?php

namespace Tests\Feature;

use App\Models\IndonesiaVillage;
use App\Models\ServiceCoverage;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

class RegionMasterDataTest extends TestCase
{
    use RefreshDatabase;

    private string $fixture;

    protected function setUp(): void
    {
        parent::setUp();

        $this->fixture = storage_path('framework/testing/regions-fixture.sql');
        File::ensureDirectoryExists(dirname($this->fixture));
        $this->writeFixture();
    }

    protected function tearDown(): void
    {
        File::delete($this->fixture);
        parent::tearDown();
    }

    private function writeFixture(string $firstVillageName = 'Keude Bakongan'): void
    {
        File::put($this->fixture, <<<SQL
INSERT INTO wilayah (kode, nama) VALUES
('11','Aceh'),
('11.01','Kabupaten Aceh Selatan'),
('11.01.01','Bakongan'),
('11.01.01.2001','{$firstVillageName}'),
('11.01.02','Kluet Utara'),
('11.01.02.2001','Suka Maju'),
('11.01.01.2002','Suka Maju'),
('11.02','Kabupaten Aceh Singkil');
SQL);
    }

    private function import(): void
    {
        $exit = Artisan::call('regions:import', ['--file' => $this->fixture]);
        $this->assertSame(0, $exit, Artisan::output());
    }

    public function test_import_creates_hierarchy_and_keeps_codes_as_strings(): void
    {
        $this->import();

        $this->assertDatabaseHas('indonesia_provinces', ['code' => '11', 'name' => 'Aceh']);
        $this->assertDatabaseHas('indonesia_regencies', [
            'code' => '1101',
            'province_code' => '11',
            'name' => 'Kabupaten Aceh Selatan',
        ]);
        $this->assertDatabaseHas('indonesia_districts', [
            'code' => '110101',
            'regency_code' => '1101',
            'name' => 'Bakongan',
        ]);
        $this->assertDatabaseHas('indonesia_villages', [
            'code' => '1101012001',
            'district_code' => '110101',
            'name' => 'Keude Bakongan',
            'type' => 'desa',
        ]);

        $stored = DB::table('indonesia_villages')->where('code', '1101012001')->value('code');
        $this->assertSame('1101012001', $stored);
    }

    public function test_reimport_is_idempotent_and_updates_changed_names(): void
    {
        $this->import();
        $this->import();

        $this->assertSame(3, DB::table('indonesia_villages')->count());
        $this->assertSame(2, DB::table('indonesia_regencies')->count());

        $this->writeFixture('Keude Bakongan Baru');
        $this->import();

        $this->assertSame(3, DB::table('indonesia_villages')->count());
        $this->assertDatabaseHas('indonesia_villages', [
            'code' => '1101012001',
            'name' => 'Keude Bakongan Baru',
        ]);
    }

    public function test_same_village_name_in_two_districts_resolves_by_code(): void
    {
        $this->import();

        $coverage = ServiceCoverage::create([
            'area_name' => 'Suka Maju',
            'province' => 'Aceh',
            'city' => 'Kabupaten Aceh Selatan',
            'district' => 'Bakongan',
            'village_code' => '1101012002',
            'status' => 'available',
            'is_active' => true,
        ]);

        $this->assertSame('1101012002', $coverage->village_code);

        $found = $this->postJson('/coverage/check', [
            'location' => 'Suka Maju',
            'location_code' => '1101012002',
        ]);
        $found->assertOk()->assertJson([
            'found' => true,
            'village_code' => '1101012002',
            'district' => 'Bakongan',
        ]);

        // Desa dengan nama sama di kecamatan lain tidak boleh ikut dianggap tercakup.
        $other = $this->postJson('/coverage/check', [
            'location' => 'Suka Maju',
            'location_code' => '1101022001',
        ]);
        $other->assertOk()->assertJson([
            'found' => false,
            'status' => 'unverified',
            'district' => 'Kluet Utara',
        ]);
    }

    public function test_public_suggestions_mark_village_as_covered_even_with_custom_area_name(): void
    {
        $this->import();
        ServiceCoverage::create([
            'area_name' => 'Kawasan Khusus',
            'province' => 'Aceh',
            'city' => 'Kabupaten Aceh Selatan',
            'district' => 'Bakongan',
            'village_code' => '1101012001',
            'status' => 'available',
            'is_active' => true,
        ]);

        $this->getJson('/coverage/suggestions?q=keude')
            ->assertOk()
            ->assertJsonFragment([
                'label' => 'Keude Bakongan',
                'code' => '1101012001',
                'covered' => 'available',
            ]);
    }

    public function test_public_suggestions_search_villages_with_hierarchy_and_cap_results(): void
    {
        $this->import();

        DB::enableQueryLog();
        $response = $this->getJson('/coverage/suggestions?q=suka');
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $response->assertOk();
        $response->assertJsonFragment([
            'label' => 'Suka Maju',
            'code' => '1101012002',
            'district' => 'Bakongan',
            'city' => 'Kabupaten Aceh Selatan',
            'province' => 'Aceh',
        ]);
        $response->assertJsonFragment([
            'code' => '1101022001',
            'district' => 'Kluet Utara',
        ]);

        $this->assertLessThanOrEqual(7, count($response->json('suggestions')));

        // Hanya satu query desa (plus eager load hierarki), bukan SELECT seluruh
        // 83 ribu baris ke PHP/frontend.
        $villageQueries = collect($queries)->filter(
            fn (array $query) => str_contains($query['query'], 'indonesia_villages')
        );
        $this->assertLessThanOrEqual(2, $villageQueries->count());
        foreach ($villageQueries as $query) {
            $this->assertStringContainsString('limit', strtolower($query['query']));
        }
    }

    public function test_unknown_village_code_does_not_fall_back_to_arbitrary_coverage(): void
    {
        $this->import();
        ServiceCoverage::create([
            'area_name' => 'Keude Bakongan',
            'province' => 'Aceh',
            'city' => 'Kabupaten Aceh Selatan',
            'district' => 'Bakongan',
            'village_code' => '1101012001',
            'status' => 'available',
            'is_active' => true,
        ]);

        $this->postJson('/coverage/check', [
            'location_code' => '9999999999',
        ])->assertOk()->assertJson([
            'found' => false,
            'status' => 'unverified',
        ]);
    }

    public function test_admin_can_add_village_coverage_and_deactivate_without_deleting_master(): void
    {
        $this->import();
        $admin = User::factory()->create(['role' => 'admin', 'status' => 'active']);

        $payload = [
            'area_name' => 'Kawasan Bakongan',
            'province_code' => '11',
            'regency_code' => '1101',
            'district_code' => '110101',
            'village_code' => '1101012001',
            'status' => 'available',
            'notes' => 'Fiber tersedia.',
            'is_active' => true,
        ];

        $this->actingAs($admin)->post('/admin/coverages', $payload)
            ->assertRedirect('/admin/coverages');

        $this->assertDatabaseHas('service_coverages', [
            'area_name' => 'Kawasan Bakongan',
            'province_code' => '11',
            'regency_code' => '1101',
            'district_code' => '110101',
            'village_code' => '1101012001',
            'district' => 'Bakongan',
            'city' => 'Kabupaten Aceh Selatan',
            'province' => 'Aceh',
        ]);

        $coverage = ServiceCoverage::where('village_code', '1101012001')->firstOrFail();

        $this->actingAs($admin)->put("/admin/coverages/{$coverage->id}", [
            ...$payload,
            'is_active' => false,
        ])->assertRedirect('/admin/coverages');

        $this->assertFalse($coverage->fresh()->is_active);
        $this->assertDatabaseHas('indonesia_villages', ['code' => '1101012001']);

        $this->actingAs($admin)->delete("/admin/coverages/{$coverage->id}")
            ->assertRedirect('/admin/coverages');

        $this->assertDatabaseMissing('service_coverages', ['id' => $coverage->id]);
        $this->assertDatabaseHas('indonesia_villages', ['code' => '1101012001']);
    }

    public function test_import_and_mapping_do_not_remove_or_force_legacy_coverage(): void
    {
        $legacy = ServiceCoverage::create([
            'area_name' => 'Bokserong',
            'province' => 'Sumatera Utara',
            'city' => 'Kabupaten Deli Serdang',
            'district' => 'Beringin',
            'status' => 'available',
            'is_active' => true,
        ]);

        $this->import();

        $this->assertDatabaseHas('service_coverages', [
            'id' => $legacy->id,
            'area_name' => 'Bokserong',
            'village_code' => null,
        ]);

        $exit = Artisan::call('regions:map-coverages');
        $this->assertSame(0, $exit);
        $this->assertNull($legacy->fresh()->village_code);

        // Pencarian teks lama tetap menemukan area yang belum dipetakan.
        $this->postJson('/coverage/check', ['location' => 'Bokserong'])
            ->assertOk()
            ->assertJson(['found' => true, 'is_verified' => true]);
    }

    public function test_village_endpoint_returns_villages_for_selected_district(): void
    {
        $this->import();
        $admin = User::factory()->create(['role' => 'admin', 'status' => 'active']);

        $response = $this->actingAs($admin)
            ->getJson('/admin/coverages/regions/villages/110101');

        $response->assertOk();
        $response->assertJsonFragment([
            'code' => '1101012001',
            'name' => 'Keude Bakongan',
            'type' => 'desa',
        ]);
        $response->assertJsonMissing(['code' => '1101022001']);
    }
}
