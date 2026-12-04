<?php

namespace Tests\Feature;

use App\Models\CoveragePolicy;
use App\Models\IndonesiaDistrict;
use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\User;
use App\Models\VillageHamlet;
use App\Support\CoverageHierarchy;
use App\Support\VillageBoundary;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CoverageHierarchyTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();
        CoverageHierarchy::flushMemo();
        VillageBoundary::flushMemo();

        Http::fake([
            'geoservices.big.go.id/*' => Http::response([
                'type' => 'FeatureCollection',
                'features' => [],
            ]),
        ]);

        IndonesiaProvince::create(['code' => '12', 'name' => 'Sumatera Utara', 'type' => 'provinsi']);
        IndonesiaRegency::create(['code' => '1207', 'province_code' => '12', 'name' => 'Deli Serdang', 'type' => 'kabupaten']);
        IndonesiaRegency::create(['code' => '1212', 'province_code' => '12', 'name' => 'Karo', 'type' => 'kabupaten']);
        IndonesiaDistrict::create(['code' => '120728', 'regency_code' => '1207', 'name' => 'Lubuk Pakam', 'type' => 'kecamatan']);
        IndonesiaDistrict::create(['code' => '120727', 'regency_code' => '1207', 'name' => 'Batang Kuis', 'type' => 'kecamatan']);
        IndonesiaDistrict::create(['code' => '121201', 'regency_code' => '1212', 'name' => 'Kabanjahe', 'type' => 'kecamatan']);
        IndonesiaVillage::create(['code' => '1207282006', 'district_code' => '120728', 'name' => 'Bakaran Batu', 'type' => 'desa', 'is_active' => true]);
        IndonesiaVillage::create(['code' => '1207282001', 'district_code' => '120728', 'name' => 'Sekip', 'type' => 'desa', 'is_active' => true]);
        IndonesiaVillage::create(['code' => '1207272008', 'district_code' => '120727', 'name' => 'Bakaran Batu', 'type' => 'desa', 'is_active' => true]);
        IndonesiaVillage::create(['code' => '1212012001', 'district_code' => '121201', 'name' => 'Kabanjahe', 'type' => 'desa', 'is_active' => true]);
    }

    private function adminUser(): User
    {
        return User::factory()->create(['role' => 'admin', 'status' => 'active']);
    }

    private function setPolicy(string $level, string $code, ?string $status, ?string $notes = null)
    {
        return $this->actingAs($this->adminUser())->putJson('/admin/coverages/hierarchy/policy', [
            'level' => $level,
            'code' => $code,
            'status' => $status,
            'notes' => $notes,
        ]);
    }

    public function test_hierarchy_inheritance_exceptions_and_partial_status(): void
    {
        // 1. Mengaktifkan jangkauan satu provinsi: hanya satu baris tersimpan.
        $this->setPolicy('province', '12', 'reachable')
            ->assertOk()
            ->assertJsonPath('effective_status', 'reachable');

        $this->assertSame(1, CoveragePolicy::count());
        $this->assertSame('reachable', CoverageHierarchy::resolve('regency', '1207'));
        $this->assertSame('reachable', CoverageHierarchy::resolve('district', '120728'));
        $this->assertSame('reachable', CoverageHierarchy::resolve('village', '1207282006'));

        // 2. Mengecualikan satu kabupaten: provinsi menjadi sebagian, kabupaten merah.
        $this->setPolicy('regency', '1207', 'not_reachable')->assertOk();

        $this->assertSame('partial', CoverageHierarchy::resolve('province', '12'));
        $this->assertSame('not_reachable', CoverageHierarchy::resolve('regency', '1207'));
        $this->assertSame('reachable', CoverageHierarchy::resolve('regency', '1212'));
        $this->assertSame('not_reachable', CoverageHierarchy::resolve('district', '120728'));

        // 3. Mengaktifkan kembali satu kecamatan di kabupaten tersebut.
        $this->setPolicy('district', '120728', 'reachable')->assertOk();

        $this->assertSame('reachable', CoverageHierarchy::resolve('district', '120728'));
        $this->assertSame('not_reachable', CoverageHierarchy::resolve('district', '120727'));
        $this->assertSame('partial', CoverageHierarchy::resolve('regency', '1207'));
        $this->assertSame('partial', CoverageHierarchy::resolve('province', '12'));

        // 4. Mengecualikan satu desa: kecamatan dan kabupaten menjadi sebagian.
        $this->setPolicy('village', '1207282006', 'not_reachable')->assertOk();

        $this->assertSame('not_reachable', CoverageHierarchy::resolve('village', '1207282006'));
        $this->assertSame('reachable', CoverageHierarchy::resolve('village', '1207282001'));
        $this->assertSame('partial', CoverageHierarchy::resolve('district', '120728'));
        $this->assertSame('partial', CoverageHierarchy::resolve('regency', '1207'));

        // 5. Mengatur dusun tertentu sebagai pengecualian.
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => 'reachable',
            'latitude' => 3.5567,
            'longitude' => 98.8765,
            'is_active' => true,
        ]);

        $this->assertSame('partial', CoverageHierarchy::resolve('village', '1207282006'));

        // 6. Pengecualian tetap tersimpan saat status induk berubah.
        $this->setPolicy('province', '12', 'not_reachable')->assertOk();

        $this->assertSame('reachable', CoveragePolicy::where('level', 'district')->where('region_code', '120728')->value('status'));
        $this->assertSame('partial', CoverageHierarchy::resolve('district', '120728'));
        $this->assertSame('partial', CoverageHierarchy::resolve('regency', '1207'));
        $this->assertSame('not_reachable', CoverageHierarchy::resolve('regency', '1212'));
    }

    public function test_uniform_child_overrides_aggregate_to_parent_status(): void
    {
        // Tanpa policy induk, dua desa di kecamatan yang sama diatur terjangkau.
        $this->setPolicy('village', '1207282006', 'reachable');
        $this->setPolicy('village', '1207282001', 'reachable');

        $this->assertSame('reachable', CoverageHierarchy::resolve('district', '120728'));

        // Kecamatan lain masih belum punya data: kabupaten belum boleh hijau.
        $this->assertSame('partial', CoverageHierarchy::resolve('regency', '1207'));
        $this->assertSame('partial', CoverageHierarchy::resolve('province', '12'));

        // Setelah seluruh desa terdata, agregat naik menjadi hijau.
        $this->setPolicy('village', '1207272008', 'reachable');
        $this->setPolicy('village', '1212012001', 'reachable');

        $this->assertSame('reachable', CoverageHierarchy::resolve('regency', '1207'));
        $this->assertSame('reachable', CoverageHierarchy::resolve('province', '12'));

        // Satu pengecualian membuat induk kembali sebagian.
        $this->setPolicy('village', '1207272008', 'not_reachable');

        $this->assertSame('partial', CoverageHierarchy::resolve('regency', '1207'));
        $this->assertSame('partial', CoverageHierarchy::resolve('province', '12'));
    }

    public function test_admin_map_children_follow_effective_status(): void
    {
        $this->setPolicy('province', '12', 'reachable');
        $this->setPolicy('regency', '1207', 'not_reachable');

        $response = $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/hierarchy?level=province&code=12')
            ->assertOk()
            ->assertJsonPath('region.name', 'Sumatera Utara')
            ->assertJsonPath('effective_status', 'partial')
            ->assertJsonPath('boundary.available', false)
            ->assertJsonPath('boundary.polygon_count', 0);

        $children = collect($response->json('children'))->keyBy('code');

        $this->assertSame('not_reachable', $children['1207']['status']);
        $this->assertSame('reachable', $children['1212']['status']);
        $this->assertSame('yellow', $response->json('status_meta.tone'));
        $this->assertSame(2, $response->json('stats.total'));
        $this->assertSame(1, $response->json('stats.reachable'));
        $this->assertSame(1, $response->json('stats.not_reachable'));

        // Navigasi turun ke kabupaten menampilkan kecamatan dengan warna warisan.
        $regency = $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/hierarchy?level=regency&code=1207')
            ->assertOk()
            ->assertJsonPath('effective_status', 'not_reachable')
            ->json();

        $districts = collect($regency['children'])->keyBy('code');
        $this->assertSame('not_reachable', $districts['120728']['status']);
        $this->assertSame('not_reachable', $districts['120727']['status']);
    }

    public function test_big_child_polygons_are_colored_by_effective_status(): void
    {
        $this->setPolicy('province', '12', 'reachable');
        $this->setPolicy('regency', '1207', 'not_reachable');

        // Ganti instance factory agar stub spesifik menggantikan stub default
        // "semua BIG kosong" dari setUp.
        Http::swap(new \Illuminate\Http\Client\Factory());
        Http::fake(function ($request) {
            if (! str_contains($request->url(), 'MapServer/13/query')) {
                return Http::response(['type' => 'FeatureCollection', 'features' => []]);
            }

            return Http::response([
                'type' => 'FeatureCollection',
                'features' => [
                    [
                        'type' => 'Feature',
                        'properties' => ['namobj' => 'Deli Serdang', 'kdpkab' => '12.07'],
                        'geometry' => [
                            'type' => 'Polygon',
                            'coordinates' => [[[98.80, 3.40], [98.90, 3.40], [98.90, 3.50], [98.80, 3.50], [98.80, 3.40]]],
                        ],
                    ],
                    [
                        'type' => 'Feature',
                        'properties' => ['namobj' => 'Karo', 'kdpkab' => '12.12'],
                        'geometry' => [
                            'type' => 'Polygon',
                            'coordinates' => [[[98.40, 3.00], [98.55, 3.00], [98.55, 3.15], [98.40, 3.15], [98.40, 3.00]]],
                        ],
                    ],
                ],
            ]);
        });

        $response = $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/hierarchy?level=province&code=12')
            ->assertOk()
            ->assertJsonPath('boundary.available', true)
            ->assertJsonPath('boundary.polygon_count', 2)
            ->assertJsonPath('boundary.attribution', 'Sumber: Badan Informasi Geospasial (BIG)');

        $features = collect($response->json('geojson.features'))->keyBy('properties.code');

        $this->assertSame('not_reachable', $features['1207']['properties']['status']);
        $this->assertSame('red', $features['1207']['properties']['tone']);
        $this->assertSame('reachable', $features['1212']['properties']['status']);
        $this->assertSame('green', $features['1212']['properties']['tone']);

        $children = collect($response->json('children'))->keyBy('code');
        $this->assertTrue($children['1207']['has_polygon']);
        $this->assertTrue($children['1212']['has_polygon']);
    }

    public function test_public_region_and_village_status_match_admin_panel(): void
    {
        $this->setPolicy('province', '12', 'reachable');
        $this->setPolicy('regency', '1207', 'not_reachable');
        $this->setPolicy('district', '120728', 'reachable');
        $this->setPolicy('village', '1207282006', 'not_reachable');

        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => null,
            'is_active' => true,
        ]);

        $admin = $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/hierarchy?level=province&code=12')
            ->assertOk()
            ->json();

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/hierarchy?level=village&code=1207282006')
            ->assertOk()
            ->assertJsonPath('effective_status', 'not_reachable')
            ->assertJsonPath('children.0.direct_status', null)
            ->assertJsonPath('children.0.status', 'not_reachable');

        $public = $this->getJson('/coverage/region?level=province&code=12')
            ->assertOk()
            ->assertJsonPath('read_only', true)
            ->json();

        foreach ($admin['children'] as $index => $child) {
            $this->assertSame($child['code'], $public['children'][$index]['code']);
            $this->assertSame($child['status'], $public['children'][$index]['status']);
        }

        $this->getJson('/coverage/villages/1207282006')
            ->assertOk()
            ->assertJsonPath('hierarchy_status', 'not_reachable')
            ->assertJsonPath('hamlets.0.status', 'not_reachable')
            ->assertJsonPath('hamlets.0.inherited', true);
    }

    public function test_direct_hamlet_setting_overrides_village_status(): void
    {
        $this->setPolicy('village', '1207282006', 'not_reachable');

        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => 'reachable',
            'is_active' => true,
        ]);

        $this->assertSame('partial', CoverageHierarchy::resolve('village', '1207282006'));

        $this->getJson('/coverage/villages/1207282006')
            ->assertOk()
            ->assertJsonPath('hierarchy_status', 'partial')
            ->assertJsonPath('hamlets.0.status', 'reachable')
            ->assertJsonPath('hamlets.0.inherited', false);
    }

    public function test_removing_direct_policy_restores_inheritance_without_deleting_exceptions(): void
    {
        $this->setPolicy('province', '12', 'reachable');
        $this->setPolicy('regency', '1207', 'not_reachable');
        $this->setPolicy('district', '120728', 'reachable');

        $this->setPolicy('district', '120728', null)
            ->assertOk()
            ->assertJsonPath('policy.inherited', true);

        $this->assertFalse(CoveragePolicy::where('level', 'district')->where('region_code', '120728')->exists());
        $this->assertSame('not_reachable', CoverageHierarchy::resolve('district', '120728'));
        $this->assertTrue(CoveragePolicy::where('level', 'regency')->where('region_code', '1207')->exists());
    }

    public function test_policy_is_unique_per_region_and_validated(): void
    {
        $this->setPolicy('province', '12', 'reachable');
        $this->setPolicy('province', '12', 'not_reachable');

        $this->assertSame(1, CoveragePolicy::where('level', 'province')->where('region_code', '12')->count());
        $this->assertSame('not_reachable', CoveragePolicy::first()->status);

        $this->setPolicy('province', '123', 'reachable')->assertStatus(422);
        $this->setPolicy('province', '99', 'reachable')->assertStatus(422);
        $this->setPolicy('district', '1207', 'reachable')->assertStatus(422);
    }

    public function test_only_admin_can_change_hierarchy_policy(): void
    {
        $this->putJson('/admin/coverages/hierarchy/policy', [
            'level' => 'province',
            'code' => '12',
            'status' => 'reachable',
        ])->assertUnauthorized();

        $customer = User::factory()->create(['role' => 'customer', 'status' => 'active']);

        $this->actingAs($customer)->putJson('/admin/coverages/hierarchy/policy', [
            'level' => 'province',
            'code' => '12',
            'status' => 'reachable',
        ])->assertForbidden();

        $this->assertSame(0, CoveragePolicy::count());
    }

    public function test_public_cache_updates_after_policy_change(): void
    {
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun I',
            'status' => null,
            'is_active' => true,
        ]);

        $this->getJson('/coverage/villages/1207282006')
            ->assertOk()
            ->assertJsonPath('hierarchy_status', null);

        $this->setPolicy('province', '12', 'reachable')->assertOk();

        $this->getJson('/coverage/villages/1207282006')
            ->assertOk()
            ->assertJsonPath('hierarchy_status', 'reachable')
            ->assertJsonPath('hamlets.0.status', 'reachable')
            ->assertJsonPath('hamlets.0.inherited', true);
    }

    public function test_suggestions_include_dusun_with_parent_village_code(): void
    {
        VillageHamlet::create([
            'village_code' => '1207282006',
            'name' => 'Dusun Melati',
            'status' => 'reachable',
            'latitude' => 3.5567,
            'longitude' => 98.8765,
            'is_active' => true,
        ]);

        $suggestions = $this->getJson('/coverage/suggestions?q=Dusun+Melati')
            ->assertOk()
            ->json('suggestions');

        $hamlet = collect($suggestions)->first(
            fn (array $item) => ($item['hamlet_id'] ?? null) !== null
        );

        $this->assertNotNull($hamlet);
        $this->assertSame('hamlet', $hamlet['level']);
        $this->assertSame('Dusun Melati', $hamlet['label']);
        $this->assertSame('1207282006', $hamlet['code']);
        $this->assertSame('available', $hamlet['covered']);
        $this->assertSame('Lubuk Pakam', $hamlet['district']);
    }

    public function test_suggestions_include_region_levels_and_codes(): void
    {
        $this->getJson('/coverage/suggestions?q=Sumatera')
            ->assertOk()
            ->assertJsonFragment([
                'label' => 'Sumatera Utara',
                'code' => '12',
                'level' => 'province',
            ]);

        $this->getJson('/coverage/suggestions?q=Deli')
            ->assertOk()
            ->assertJsonFragment([
                'label' => 'Deli Serdang',
                'code' => '1207',
                'level' => 'regency',
            ]);

        $this->getJson('/coverage/suggestions?q=Lubuk')
            ->assertOk()
            ->assertJsonFragment([
                'label' => 'Lubuk Pakam',
                'code' => '120728',
                'level' => 'district',
            ]);
    }
}
