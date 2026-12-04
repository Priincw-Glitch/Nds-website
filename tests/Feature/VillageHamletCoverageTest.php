<?php

namespace Tests\Feature;

use App\Models\IndonesiaDistrict;
use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\ServiceCoverage;
use App\Models\User;
use App\Models\VillageHamlet;
use App\Support\VillageBoundary;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class VillageHamletCoverageTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // File ini menguji CRUD dusun, bukan geometri batas. BIG dibuat tanpa
        // batas untuk desa uji agar validasi marker tidak memanggil jaringan
        // sungguhan; validasi batas BIG diuji di VillageBoundaryTest.
        VillageBoundary::flushMemo();
        Http::fake([
            'geoservices.big.go.id/*' => Http::response([
                'type' => 'FeatureCollection',
                'features' => [],
            ], 200),
        ]);

        IndonesiaProvince::create(['code' => '12', 'name' => 'Sumatera Utara', 'type' => 'provinsi']);
        IndonesiaRegency::create(['code' => '1207', 'province_code' => '12', 'name' => 'Kabupaten Deli Serdang', 'type' => 'kabupaten']);
        IndonesiaDistrict::create(['code' => '120728', 'regency_code' => '1207', 'name' => 'Lubuk Pakam', 'type' => 'kecamatan']);
        IndonesiaDistrict::create(['code' => '120727', 'regency_code' => '1207', 'name' => 'Batang Kuis', 'type' => 'kecamatan']);

        IndonesiaVillage::create([
            'code' => '1207282006',
            'district_code' => '120728',
            'name' => 'Bakaran Batu',
            'type' => 'desa',
            'is_active' => true,
        ]);

        IndonesiaVillage::create([
            'code' => '1207272008',
            'district_code' => '120727',
            'name' => 'Bakaran Batu',
            'type' => 'desa',
            'is_active' => true,
        ]);

        IndonesiaVillage::create([
            'code' => '1207282001',
            'district_code' => '120728',
            'name' => 'Sekip',
            'type' => 'desa',
            'is_active' => true,
        ]);
    }

    private function adminUser(): User
    {
        return User::factory()->create(['role' => 'admin', 'status' => 'active']);
    }

    public function test_public_village_search_returns_matching_villages_and_disambiguates(): void
    {
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => 'reachable',
            'latitude' => 3.5567123,
            'longitude' => 98.8765432,
            'is_active' => true,
        ]);

        // Autocomplete memunculkan kedua desa Bakaran Batu beserta hierarki kecamatannya
        $suggest = $this->getJson('/coverage/suggestions?q=Bakaran+Batu');
        $suggest->assertOk()
            ->assertJsonFragment([
                'label' => 'Bakaran Batu',
                'code' => '1207282006',
                'district' => 'Lubuk Pakam',
                'covered' => 'available',
            ])
            ->assertJsonFragment([
                'label' => 'Bakaran Batu',
                'code' => '1207272008',
                'district' => 'Batang Kuis',
            ]);

        // Submit teks langsung tanpa memilih kode memunculkan daftar disambiguasi
        $ambiguous = $this->postJson('/coverage/check', ['location' => 'Bakaran Batu']);
        $ambiguous->assertOk()
            ->assertJson([
                'found' => false,
                'status' => 'ambiguous',
            ])
            ->assertJsonCount(2, 'matching_villages');
    }

    public function test_village_check_computes_all_partially_and_none_reachable_statuses(): void
    {
        // 1. Seluruhnya terjangkau
        $h1 = VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => 'reachable',
            'latitude' => 3.5567123,
            'longitude' => 98.8765432,
            'is_active' => true,
        ]);
        $h2 = VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun II',
            'status' => 'reachable',
            'latitude' => 3.5580000,
            'longitude' => 98.8790000,
            'is_active' => true,
        ]);

        $this->postJson('/coverage/check', [
            'location' => 'Bakaran Batu',
            'location_code' => '1207282006',
        ])->assertOk()->assertJson([
            'found' => true,
            'status' => 'available',
            'hamlet_summary' => [
                'total' => 2,
                'reachable' => 2,
                'not_reachable' => 0,
                'mapped' => 2,
                'unmapped' => 0,
                'overall_status' => 'all_reachable',
                'overall_label' => 'Seluruhnya Terjangkau',
            ],
        ]);

        // 2. Sebagian terjangkau (termasuk dusun tanpa koordinat)
        $h2->update(['status' => 'not_reachable']);
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun III',
            'status' => 'not_reachable',
            'latitude' => null,
            'longitude' => null,
            'is_active' => true,
        ]);

        $partialRes = $this->postJson('/coverage/check', [
            'location_code' => '1207282006',
        ]);
        $partialRes->assertOk()->assertJson([
            'found' => true,
            'status' => 'available',
            'hamlet_summary' => [
                'total' => 3,
                'reachable' => 1,
                'not_reachable' => 2,
                'mapped' => 2,
                'unmapped' => 1,
                'overall_status' => 'partially_reachable',
                'overall_label' => 'Sebagian Terjangkau',
            ],
        ]);

        $dusun3 = collect($partialRes->json('hamlets'))->firstWhere('name', 'Dusun III');
        $this->assertFalse($dusun3['has_coordinates']);
        $this->assertNull($dusun3['latitude']);
        $this->assertNull($dusun3['longitude']);

        // 3. Belum terjangkau seluruhnya
        $h1->update(['status' => 'not_reachable']);

        $this->postJson('/coverage/check', [
            'location_code' => '1207282006',
        ])->assertOk()->assertJson([
            'found' => true,
            'status' => 'unavailable',
            'hamlet_summary' => [
                'total' => 3,
                'reachable' => 0,
                'not_reachable' => 3,
                'overall_status' => 'none_reachable',
                'overall_label' => 'Belum Terjangkau',
            ],
        ]);
    }

    public function test_village_without_hamlets_returns_clean_no_data_summary(): void
    {
        $res = $this->postJson('/coverage/check', [
            'location' => 'Sekip',
            'location_code' => '1207282001',
        ]);

        $res->assertOk()->assertJson([
            'found' => false,
            'status' => 'unverified',
            'village_code' => '1207282001',
            'hamlet_summary' => [
                'total' => 0,
                'reachable' => 0,
                'not_reachable' => 0,
                'overall_status' => 'no_data',
                'overall_label' => 'Belum Ada Data Dusun',
            ],
            'hamlets' => [],
        ]);
    }

    public function test_public_input_cannot_spoof_status_or_coordinates(): void
    {
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun Resmi',
            'status' => 'not_reachable',
            'latitude' => 3.5500000,
            'longitude' => 98.8700000,
            'is_active' => true,
        ]);

        $res = $this->postJson('/coverage/check', [
            'location_code' => '1207282006',
            'status' => 'available',
            'hamlets' => [
                ['name' => 'Dusun Palsu', 'status' => 'reachable', 'latitude' => 1.0, 'longitude' => 2.0],
            ],
        ]);

        $res->assertOk()->assertJson([
            'status' => 'unavailable',
            'hamlet_summary' => [
                'total' => 1,
                'reachable' => 0,
                'not_reachable' => 1,
                'overall_status' => 'none_reachable',
            ],
        ]);
        $this->assertCount(1, $res->json('hamlets'));
        $this->assertSame('Dusun Resmi', $res->json('hamlets.0.name'));
    }

    public function test_only_authorized_admin_can_manage_hamlets(): void
    {
        $customer = User::factory()->create(['role' => 'customer', 'status' => 'active']);

        $this->postJson('/admin/coverages/hamlets', [
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => 'reachable',
        ])->assertUnauthorized();

        $this->actingAs($customer)->postJson('/admin/coverages/hamlets', [
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => 'reachable',
        ])->assertForbidden();
    }

    public function test_admin_crud_hamlets_validates_coords_hierarchy_duplicates_and_invalidates_cache(): void
    {
        $admin = $this->adminUser();
        $coverage = ServiceCoverage::create([
            'area_name' => 'Bakaran Batu',
            'province' => 'Sumatera Utara',
            'city' => 'Kabupaten Deli Serdang',
            'district' => 'Lubuk Pakam',
            'province_code' => '12',
            'regency_code' => '1207',
            'district_code' => '120728',
            'village_code' => '1207282006',
            'status' => 'available',
            'is_active' => true,
        ]);

        // Invalid: koordinat di luar batas bumi
        $this->actingAs($admin)->postJson('/admin/coverages/hamlets', [
            'village_code' => '1207282006',
            'name' => 'Dusun Invalid Lat',
            'status' => 'reachable',
            'latitude' => 95.123,
            'longitude' => 98.876,
        ])->assertStatus(422)->assertJsonValidationErrors('latitude');

        // Invalid: koordinat (0, 0)
        $this->actingAs($admin)->postJson('/admin/coverages/hamlets', [
            'village_code' => '1207282006',
            'name' => 'Dusun Nol',
            'status' => 'reachable',
            'latitude' => 0,
            'longitude' => 0,
        ])->assertStatus(422)->assertJsonValidationErrors('latitude');

        // Invalid: kecamatan tidak cocok dengan desa
        $this->actingAs($admin)->postJson('/admin/coverages/hamlets', [
            'province_code' => '12',
            'regency_code' => '1207',
            'district_code' => '120727', // Batang Kuis, padahal desa milik Lubuk Pakam (120728)
            'village_code' => '1207282006',
            'name' => 'Dusun Salah Kecamatan',
            'status' => 'reachable',
        ])->assertStatus(422)->assertJsonValidationErrors('village_code');

        // Isi cache terlebih dahulu untuk memverifikasi invalidasi otomatis
        Cache::put('home_data', ['stale' => true], 300);
        Cache::put('coverage:village:1207282006', ['stale' => true], 300);

        // Create valid
        $createRes = $this->actingAs($admin)->postJson('/admin/coverages/hamlets', [
            'province_code' => '12',
            'regency_code' => '1207',
            'district_code' => '120728',
            'village_code' => '1207282006',
            'service_coverage_id' => $coverage->id,
            'name' => 'Dusun Melati',
            'status' => 'not_reachable',
            'latitude' => 3.5567123,
            'longitude' => 98.8765432,
            'notes' => 'Dekat persimpangan utama.',
        ]);

        $createRes->assertCreated()->assertJsonPath('hamlet.name', 'Dusun Melati');
        $hamletId = $createRes->json('hamlet.id');

        $this->assertFalse(Cache::has('home_data'));
        $this->assertFalse(Cache::has('coverage:village:1207282006'));

        // Duplikat nama case-insensitive di desa yang sama ditolak
        $this->actingAs($admin)->postJson('/admin/coverages/hamlets', [
            'village_code' => '1207282006',
            'name' => 'dusun melati',
            'status' => 'reachable',
        ])->assertStatus(422)->assertJsonValidationErrors('name');

        // Nama sama di desa BERBEDA diperbolehkan
        $this->actingAs($admin)->postJson('/admin/coverages/hamlets', [
            'village_code' => '1207272008',
            'name' => 'Dusun Melati',
            'status' => 'reachable',
        ])->assertCreated();

        // Update nama + pindahkan koordinat marker
        $this->actingAs($admin)->putJson("/admin/coverages/hamlets/{$hamletId}", [
            'village_code' => '1207282006',
            'name' => 'Dusun Melati Barat',
            'status' => 'reachable',
            'latitude' => 3.5591111,
            'longitude' => 98.8812222,
        ])->assertOk()->assertJsonPath('hamlet.name', 'Dusun Melati Barat');

        // Pastikan perubahan langsung tercermin pada endpoint publik
        $this->postJson('/coverage/check', ['location_code' => '1207282006'])
            ->assertOk()
            ->assertJsonFragment([
                'name' => 'Dusun Melati Barat',
                'status' => 'reachable',
                'latitude' => 3.5591111,
                'longitude' => 98.8812222,
            ]);

        // Quick toggle status
        $this->actingAs($admin)->patchJson("/admin/coverages/hamlets/{$hamletId}/status", [
            'village_code' => '1207282006',
            'status' => 'not_reachable',
        ])->assertOk()->assertJsonPath('hamlet.status', 'not_reachable');

        // Tidak boleh menghapus jika village_code tidak cocok kepemilikan
        $this->actingAs($admin)->deleteJson("/admin/coverages/hamlets/{$hamletId}", [
            'village_code' => '1207272008',
        ])->assertStatus(422);

        // Hapus sah: dusun terhapus, namun master desa dan service_coverages tetap ada
        $this->actingAs($admin)->deleteJson("/admin/coverages/hamlets/{$hamletId}", [
            'village_code' => '1207282006',
        ])->assertOk();

        $this->assertDatabaseMissing('village_hamlets', ['id' => $hamletId]);
        $this->assertDatabaseHas('indonesia_villages', ['code' => '1207282006']);
        $this->assertDatabaseHas('service_coverages', ['id' => $coverage->id]);
    }

    public function test_public_payload_ignores_inactive_hamlets_and_invalid_coordinates(): void
    {
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun Aktif',
            'status' => 'reachable',
            'latitude' => 3.5567123,
            'longitude' => 98.8765432,
            'is_active' => true,
        ]);

        // Koordinat (0, 0) tidak boleh tampil sebagai marker di peta.
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun Tanpa Titik',
            'status' => 'not_reachable',
            'latitude' => 0,
            'longitude' => 0,
            'is_active' => true,
        ]);

        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun Nonaktif',
            'status' => 'reachable',
            'latitude' => 3.5600000,
            'longitude' => 98.8800000,
            'is_active' => false,
        ]);

        $res = $this->getJson('/coverage/villages/1207282006')->assertOk();

        $res->assertJson([
            'village_code' => '1207282006',
            'hamlet_summary' => [
                'total' => 2,
                'reachable' => 1,
                'not_reachable' => 1,
                'mapped' => 1,
                'unmapped' => 1,
                'overall_status' => 'partially_reachable',
            ],
        ]);

        $names = collect($res->json('hamlets'))->pluck('name')->all();
        $this->assertContains('Dusun Aktif', $names);
        $this->assertContains('Dusun Tanpa Titik', $names);
        $this->assertNotContains('Dusun Nonaktif', $names);

        $noPoint = collect($res->json('hamlets'))->firstWhere('name', 'Dusun Tanpa Titik');
        $this->assertFalse($noPoint['has_coordinates']);
        $this->assertNull($noPoint['latitude']);
        $this->assertNull($noPoint['longitude']);

        // Admin tetap melihat seluruh dusun, termasuk yang nonaktif.
        $admin = $this->adminUser();
        $adminRes = $this->actingAs($admin)
            ->getJson('/admin/coverages/hamlets?village_code=1207282006')
            ->assertOk();

        $this->assertCount(3, $adminRes->json('hamlets'));
        $this->assertNotNull(collect($adminRes->json('hamlets'))->firstWhere('name', 'Dusun Aktif'));

        $this->getJson('/coverage/villages/9999999999')->assertNotFound();
    }

    public function test_hamlet_cannot_be_moved_to_a_different_village(): void
    {
        $admin = $this->adminUser();

        $created = $this->actingAs($admin)->postJson('/admin/coverages/hamlets', [
            'village_code' => '1207282006',
            'name' => 'Dusun Terikat',
            'status' => 'reachable',
        ])->assertCreated();

        $hamletId = $created->json('hamlet.id');

        $this->actingAs($admin)->putJson("/admin/coverages/hamlets/{$hamletId}", [
            'village_code' => '1207272008',
            'name' => 'Dusun Terikat',
            'status' => 'reachable',
        ])->assertStatus(422)->assertJsonValidationErrors('village_code');

        $this->assertDatabaseHas('village_hamlets', [
            'id' => $hamletId,
            'village_code' => '1207282006',
        ]);
    }

    public function test_admin_coverage_page_exposes_active_hamlet_summary_for_quick_access(): void
    {
        $admin = $this->adminUser();

        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun Aktif',
            'status' => 'reachable',
            'latitude' => 3.5567123,
            'longitude' => 98.8765432,
            'is_active' => true,
        ]);

        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun Nonaktif',
            'status' => 'not_reachable',
            'latitude' => 3.5600000,
            'longitude' => 98.8800000,
            'is_active' => false,
        ]);

        $this->actingAs($admin)
            ->get('/admin/coverages')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Coverages/Index')
                ->where('managedVillages.0.code', '1207282006')
                ->where('managedVillages.0.total', 1)
                ->where('managedVillages.0.reachable', 1)
                ->where('managedVillages.0.not_reachable', 0)
                ->where('managedVillages.0.mapped', 1)
                ->where('managedVillages.0.overall_status', 'all_reachable')
                ->where('initialVillageCode', null)
            );
    }
}
