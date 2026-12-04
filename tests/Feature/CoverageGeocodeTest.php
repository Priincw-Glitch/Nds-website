<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CoverageGeocodeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Hasil geocode di-cache 30 hari, jadi bersihkan agar setiap test
        // benar-benar memanggil HTTP palsu di bawah.
        Cache::flush();
    }

    public function test_geocode_returns_village_center_from_nominatim(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response([
                [
                    'lat' => '3.5691635',
                    'lon' => '98.8685306',
                    'display_name' => 'Bakaran Batu, Lubuk Pakam, Kabupaten Deli Serdang, Sumatera Utara, Indonesia',
                ],
            ], 200),
        ]);

        $this->getJson('/coverage/geocode?name=Bakaran+Batu&district=Lubuk+Pakam&city=Kabupaten+Deli+Serdang&province=Sumatera+Utara')
            ->assertOk()
            ->assertJson([
                'found' => true,
                'zoom'  => 15,
            ])
            ->assertJsonPath('lat', 3.5691635)
            ->assertJsonPath('lng', 98.8685306);

        Http::assertSent(function ($request) {
            return str_contains($request->url(), 'nominatim.openstreetmap.org/search')
                && $request['countrycodes'] === 'id'
                && $request['q'] === 'Bakaran Batu, Lubuk Pakam, Kabupaten Deli Serdang, Sumatera Utara, Indonesia'
                && $request->hasHeader('User-Agent');
        });
    }

    public function test_geocode_falls_back_to_district_when_village_not_found(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::sequence()
                ->push([], 200)
                ->push([['lat' => '3.55', 'lon' => '98.87']], 200),
        ]);

        $this->getJson('/coverage/geocode?name=Desa+Tidak+Ada&district=Lubuk+Pakam&city=Kabupaten+Deli+Serdang&province=Sumatera+Utara')
            ->assertOk()
            ->assertJson([
                'found' => true,
                'zoom'  => 13,
            ]);

        Http::assertSentCount(2);
    }

    public function test_geocode_returns_not_found_when_nominatim_fails(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response('', 500),
        ]);

        $this->getJson('/coverage/geocode?name=Bakaran+Batu')
            ->assertOk()
            ->assertJson(['found' => false]);
    }

    public function test_geocode_returns_not_found_for_invalid_coordinates(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response([
                ['lat' => '999', 'lon' => 'abc'],
            ], 200),
        ]);

        $this->getJson('/coverage/geocode?name=Bakaran+Batu')
            ->assertOk()
            ->assertJson(['found' => false]);
    }

    public function test_geocode_rejects_request_without_location(): void
    {
        $this->getJson('/coverage/geocode')->assertStatus(422);
    }
}
