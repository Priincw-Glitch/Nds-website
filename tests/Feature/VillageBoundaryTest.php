<?php

namespace Tests\Feature;

use App\Models\IndonesiaDistrict;
use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\User;
use App\Support\VillageBoundary;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class VillageBoundaryTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();
        VillageBoundary::flushMemo();

        IndonesiaProvince::create(['code' => '12', 'name' => 'Sumatera Utara', 'type' => 'provinsi']);
        IndonesiaRegency::create(['code' => '1207', 'province_code' => '12', 'name' => 'Kabupaten Deli Serdang', 'type' => 'kabupaten']);
        IndonesiaDistrict::create(['code' => '120728', 'regency_code' => '1207', 'name' => 'Lubuk Pakam', 'type' => 'kecamatan']);

        IndonesiaVillage::create([
            'code' => '1207282006',
            'district_code' => '120728',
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

    /**
     * Payload ArcGIS BIG seperti yang dikirim dengan `f=geojson`.
     *
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function bigFeatureCollection(array $overrides = []): array
    {
        return array_merge([
            'type' => 'FeatureCollection',
            'features' => [[
                'type' => 'Feature',
                'properties' => [
                    'NAMOBJ' => 'Bakaran Batu',
                    'KDEPUM' => '12.07.28.2006',
                    'WADMKD' => 'Bakaran Batu',
                    'WADMKC' => 'Lubuk Pakam',
                    'WADMKK' => 'Deli Serdang',
                    'WADMPR' => 'Sumatera Utara',
                    'TIPADM' => 1,
                ],
                'geometry' => [
                    'type' => 'Polygon',
                    // BIG mengirim koordinat 3D [lng, lat, z].
                    'coordinates' => [[
                        [98.8700, 3.5500, 0.0],
                        [98.8850, 3.5500, 0.0],
                        [98.8850, 3.5650, 0.0],
                        [98.8700, 3.5650, 0.0],
                        [98.8700, 3.5500, 0.0],
                    ]],
                ],
            ]],
        ], $overrides);
    }

    private function fakeBig(array $payload, int $status = 200): void
    {
        Http::fake([
            'geoservices.big.go.id/*' => Http::response($payload, $status),
        ]);
    }

    public function test_village_boundary_returns_big_polygon_for_selected_village(): void
    {
        $this->fakeBig($this->bigFeatureCollection());

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/village-boundary?village_code=1207282006')
            ->assertOk()
            ->assertJson([
                'available' => true,
                'village_code' => '1207282006',
                'village_name' => 'Bakaran Batu',
                'name' => 'Bakaran Batu',
                'pum_code' => '12.07.28.2006',
                'admin_level' => 7,
                'source' => 'Badan Informasi Geospasial (BIG)',
            ])
            ->assertJsonPath('geojson.type', 'Polygon')
            ->assertJsonPath('geojson.coordinates.0.0', [98.87, 3.55])
            ->assertJsonPath('bounds.north', 3.565)
            ->assertJsonPath('bounds.south', 3.55);

        Http::assertSent(function ($request) {
            return str_contains($request->url(), 'BATASWILAYAH/BATAS_DESAKEL_AR/MapServer/0/query')
                && $request['where'] === "KDEPUM='12.07.28.2006'"
                && $request['f'] === 'geojson'
                && $request['outSR'] === '4326'
                && (float) $request['maxAllowableOffset'] > 0
                && $request->hasHeader('User-Agent');
        });
    }

    public function test_village_boundary_is_unavailable_when_big_has_no_boundary(): void
    {
        $this->fakeBig(['type' => 'FeatureCollection', 'features' => []]);

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/village-boundary?village_code=1207282001')
            ->assertOk()
            ->assertJson([
                'available' => false,
                'village_code' => '1207282001',
            ])
            ->assertJsonPath('geojson', null)
            ->assertJsonPath(
                'message',
                'Batas administratif desa ini belum tersedia pada dataset batas desa Badan Informasi Geospasial (BIG). Marker dusun tetap dapat dipasang, tetapi validasi di dalam batas desa belum dapat dilakukan.'
            );
    }

    public function test_village_boundary_ignores_features_with_another_pum_code(): void
    {
        $this->fakeBig($this->bigFeatureCollection([
            'features' => [[
                'type' => 'Feature',
                'properties' => ['NAMOBJ' => 'Desa Lain', 'KDEPUM' => '12.07.28.9999'],
                'geometry' => [
                    'type' => 'Polygon',
                    'coordinates' => [[
                        [98.87, 3.55],
                        [98.88, 3.55],
                        [98.88, 3.56],
                        [98.87, 3.55],
                    ]],
                ],
            ]],
        ]));

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/village-boundary?village_code=1207282006')
            ->assertOk()
            ->assertJson(['available' => false]);
    }

    public function test_village_boundary_returns_bad_gateway_when_big_fails(): void
    {
        $this->fakeBig(['error' => ['code' => 500, 'message' => 'Service unavailable']]);

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/village-boundary?village_code=1207282006')
            ->assertStatus(502)
            ->assertJson(['available' => false]);
    }

    public function test_village_boundary_requires_an_admin(): void
    {
        $this->getJson('/admin/coverages/village-boundary?village_code=1207282006')
            ->assertUnauthorized();
    }

    public function test_village_boundary_validates_the_village_code(): void
    {
        $admin = $this->adminUser();

        $this->actingAs($admin)
            ->getJson('/admin/coverages/village-boundary')
            ->assertStatus(422);

        $this->actingAs($admin)
            ->getJson('/admin/coverages/village-boundary?village_code=abc')
            ->assertStatus(422);

        $this->actingAs($admin)
            ->getJson('/admin/coverages/village-boundary?village_code=9999999999')
            ->assertNotFound();
    }

    public function test_village_boundary_caches_results_per_village(): void
    {
        $this->fakeBig($this->bigFeatureCollection());

        $admin = $this->adminUser();

        $this->actingAs($admin)
            ->getJson('/admin/coverages/village-boundary?village_code=1207282006')
            ->assertOk()
            ->assertJsonPath('available', true);

        VillageBoundary::flushMemo();

        $this->actingAs($admin)
            ->getJson('/admin/coverages/village-boundary?village_code=1207282006')
            ->assertOk()
            ->assertJsonPath('cached', true);

        Http::assertSentCount(1);
    }

    public function test_public_endpoint_serves_boundary_without_admin_access(): void
    {
        $this->fakeBig($this->bigFeatureCollection());

        $this->getJson('/coverage/village-boundary?village_code=1207282006')
            ->assertOk()
            ->assertJson([
                'available' => true,
                'village_code' => '1207282006',
                'source' => 'Badan Informasi Geospasial (BIG)',
            ]);
    }

    public function test_hamlet_marker_outside_big_boundary_is_rejected(): void
    {
        $this->fakeBig($this->bigFeatureCollection());

        // Validasi saat menyimpan memakai batas yang sudah di-cache (peta Admin
        // memuatnya lebih dulu), jadi cache diisi lewat endpoint batas.
        $this->getJson('/coverage/village-boundary?village_code=1207282006')->assertOk();

        $this->actingAs($this->adminUser())
            ->postJson('/admin/coverages/hamlets', [
                'village_code' => '1207282006',
                'name' => 'Dusun Luar',
                'status' => 'reachable',
                'latitude' => 3.60,
                'longitude' => 98.90,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('latitude');

        $this->assertDatabaseMissing('village_hamlets', ['name' => 'Dusun Luar']);
    }

    public function test_hamlet_marker_inside_big_boundary_is_accepted(): void
    {
        $this->fakeBig($this->bigFeatureCollection());

        $this->getJson('/coverage/village-boundary?village_code=1207282006')->assertOk();

        $this->actingAs($this->adminUser())
            ->postJson('/admin/coverages/hamlets', [
                'village_code' => '1207282006',
                'name' => 'Dusun Dalam',
                'status' => 'reachable',
                'latitude' => 3.5567,
                'longitude' => 98.8765,
            ])
            ->assertCreated();

        $this->assertDatabaseHas('village_hamlets', ['name' => 'Dusun Dalam']);
    }
}
