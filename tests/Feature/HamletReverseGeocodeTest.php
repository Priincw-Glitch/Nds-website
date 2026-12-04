<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

class HamletReverseGeocodeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();
        RateLimiter::clear('coverage:nominatim:reverse');
    }

    private function adminUser(): User
    {
        return User::factory()->create(['role' => 'admin', 'status' => 'active']);
    }

    public function test_reverse_geocode_returns_detected_hamlet_name(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response([
                'lat' => '3.5567123',
                'lon' => '98.8765432',
                'display_name' => 'Dusun Melati, Bakaran Batu, Lubuk Pakam, Deli Serdang, Sumatera Utara, Indonesia',
                'category' => 'place',
                'type' => 'hamlet',
                'address' => [
                    'hamlet' => 'Dusun Melati',
                    'village' => 'Bakaran Batu',
                    'city_district' => 'Lubuk Pakam',
                    'state' => 'Sumatera Utara',
                ],
            ], 200),
        ]);

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertOk()
            ->assertJson([
                'found' => true,
                'name' => 'Dusun Melati',
                'suggestion' => 'Dusun Melati',
                'confidence' => 'detected',
                'match_type' => 'hamlet',
                'match_label' => 'Dusun',
            ]);

        Http::assertSent(function ($request) {
            return str_contains($request->url(), 'nominatim.openstreetmap.org/reverse')
                && $request['format'] === 'jsonv2'
                && $request['addressdetails'] === 1
                && $request->hasHeader('User-Agent');
        });
    }

    public function test_reverse_geocode_returns_nearest_area_as_suggestion_without_a_hamlet_name(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response([
                'lat' => '3.5567123',
                'lon' => '98.8765432',
                'display_name' => 'Bakaran Batu, Lubuk Pakam, Deli Serdang, Sumatera Utara, Indonesia',
                'type' => 'village',
                'address' => [
                    'village' => 'Bakaran Batu',
                    'road' => 'Jalan Besar',
                    'city_district' => 'Lubuk Pakam',
                    'state' => 'Sumatera Utara',
                ],
            ], 200),
        ]);

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertOk()
            ->assertJson([
                'found' => true,
                'name' => null,
                'suggestion' => 'Bakaran Batu',
                'suggestion_context' => 'Bakaran Batu, Lubuk Pakam',
                'confidence' => 'suggestion',
                'match_type' => 'village',
                'match_label' => 'Desa/Kelurahan',
            ]);
    }

    public function test_reverse_geocode_does_not_invent_a_name_when_no_area_is_found(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response([
                'lat' => '3.5567123',
                'lon' => '98.8765432',
                'display_name' => 'Laut Lepas, Indonesia',
                'type' => 'sea',
                'address' => [],
            ], 200),
        ]);

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertOk()
            ->assertJson([
                'found' => false,
                'name' => null,
                'suggestion' => null,
                'confidence' => 'none',
            ])
            ->assertJsonPath('message', 'Tidak ada nama wilayah yang ditemukan di sekitar titik ini. Isi nama dusun manual.');
    }

    public function test_reverse_geocode_returns_bad_gateway_when_nominatim_fails(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response('', 500),
        ]);

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertStatus(502)
            ->assertJson(['found' => false]);
    }

    public function test_reverse_geocode_requires_an_admin(): void
    {
        $this->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertUnauthorized();
    }

    public function test_reverse_geocode_validates_coordinates(): void
    {
        $admin = $this->adminUser();

        $this->actingAs($admin)
            ->getJson('/admin/coverages/reverse-geocode')
            ->assertStatus(422);

        $this->actingAs($admin)
            ->getJson('/admin/coverages/reverse-geocode?lat=999&lng=98.8765432')
            ->assertStatus(422);

        $this->actingAs($admin)
            ->getJson('/admin/coverages/reverse-geocode?lat=0&lng=0')
            ->assertStatus(422);
    }

    public function test_reverse_geocode_caches_positive_results_per_coordinate(): void
    {
        Http::fake([
            'nominatim.openstreetmap.org/*' => Http::response([
                'lat' => '3.5567123',
                'lon' => '98.8765432',
                'display_name' => 'Dusun Melati, Bakaran Batu',
                'type' => 'hamlet',
                'address' => ['hamlet' => 'Dusun Melati', 'village' => 'Bakaran Batu'],
            ], 200),
        ]);

        $admin = $this->adminUser();

        $this->actingAs($admin)
            ->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertOk()
            ->assertJsonPath('name', 'Dusun Melati');

        $this->actingAs($admin)
            ->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertOk()
            ->assertJsonPath('cached', true);

        Http::assertSentCount(1);
    }

    public function test_reverse_geocode_limits_outbound_requests_to_one_per_second(): void
    {
        RateLimiter::hit('coverage:nominatim:reverse', 1);

        $this->actingAs($this->adminUser())
            ->getJson('/admin/coverages/reverse-geocode?lat=3.5567123&lng=98.8765432')
            ->assertStatus(429)
            ->assertJson([
                'found' => false,
                'throttled' => true,
            ])
            ->assertHeader('Retry-After');

        Http::assertNothingSent();
    }
}
