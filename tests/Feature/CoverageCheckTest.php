<?php

namespace Tests\Feature;

use App\Models\IndonesiaDistrict;
use App\Models\IndonesiaProvince;
use App\Models\IndonesiaRegency;
use App\Models\IndonesiaVillage;
use App\Models\ServiceCoverage;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CoverageCheckTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Referensi wilayah (migrasi 2026_11_07): form admin memilih
        // provinsi/kota/kecamatan dari tabel ini, bukan mengetik nama bebas.
        IndonesiaProvince::create(['code' => '31', 'name' => 'DKI Jakarta']);
        IndonesiaRegency::create(['code' => '3171', 'province_code' => '31', 'name' => 'Kota Jakarta Selatan']);
        IndonesiaDistrict::create(['code' => '317101', 'regency_code' => '3171', 'name' => 'Kebayoran Baru']);
        IndonesiaVillage::create(['code' => '3171011001', 'district_code' => '317101', 'name' => 'Senayan', 'type' => 'kelurahan']);

        IndonesiaProvince::create(['code' => '36', 'name' => 'Banten']);
        IndonesiaRegency::create(['code' => '3674', 'province_code' => '36', 'name' => 'Kota Tangerang Selatan']);
        IndonesiaDistrict::create(['code' => '367401', 'regency_code' => '3674', 'name' => 'Serpong']);
        IndonesiaVillage::create(['code' => '3674011001', 'district_code' => '367401', 'name' => 'Serpong', 'type' => 'kelurahan']);

        IndonesiaProvince::create(['code' => '32', 'name' => 'Jawa Barat']);
        IndonesiaRegency::create(['code' => '3275', 'province_code' => '32', 'name' => 'Kota Bekasi']);
        IndonesiaDistrict::create(['code' => '327501', 'regency_code' => '3275', 'name' => 'Bekasi Timur']);
        IndonesiaVillage::create(['code' => '3275011001', 'district_code' => '327501', 'name' => 'Bekasi Jaya', 'type' => 'kelurahan']);

        ServiceCoverage::create([
            'area_name'    => 'SCBD & Sudirman',
            'city'         => 'Jakarta Selatan',
            'district'     => 'Kebayoran Baru',
            'province'     => 'DKI Jakarta',
            'service_name' => 'Semua Layanan NDS',
            'status'       => 'available',
            'notes'        => 'Infrastruktur fiber optic dedicated.',
            'is_active'    => true,
        ]);

        ServiceCoverage::create([
            'area_name'    => 'BSD City',
            'city'         => 'Tangerang Selatan',
            'district'     => 'Serpong',
            'province'     => 'Banten',
            'service_name' => 'Internet dan Jaringan',
            'status'       => 'development',
            'notes'        => 'Ekspansi jaringan fiber optic.',
            'is_active'    => true,
        ]);
    }

    public function test_homepage_loads_successfully()
    {
        $response = $this->get('/');
        $response->assertStatus(200);
    }

    public function test_suggestions_include_verified_area_from_the_first_character()
    {
        ServiceCoverage::create([
            'area_name'    => 'Bok Serong',
            'city'         => 'Kota Bogor',
            'district'     => 'Bogor Barat',
            'province'     => 'Jawa Barat',
            'service_name' => 'Semua Layanan NDS',
            'status'       => 'available',
            'is_active'    => true,
        ]);

        IndonesiaRegency::create([
            'code' => '3271',
            'province_code' => '32',
            'name' => 'Kota Bogor',
        ]);

        // Satu karakter sudah memunculkan saran.
        $response = $this->getJson('/coverage/suggestions?q=b');
        $response->assertOk();
        $this->assertNotEmpty($response->json('suggestions'));

        // Pencarian tidak membedakan huruf besar/kecil dan memakai nama area.
        $response = $this->getJson('/coverage/suggestions?q=BOK');
        $response->assertOk();
        $response->assertJsonFragment([
            'label'    => 'Bok Serong',
            'city'     => 'Kota Bogor',
            'district' => 'Bogor Barat',
            'province' => 'Jawa Barat',
            'covered'  => 'available',
        ]);
    }

    public function test_suggestions_are_capped_at_seven_items()
    {
        for ($i = 1; $i <= 10; $i++) {
            IndonesiaRegency::create([
                'code'          => (string) (7000 + $i),
                'province_code' => '32',
                'name'          => "Bandung Uji {$i}",
            ]);
        }

        $response = $this->getJson('/coverage/suggestions?q=b');

        $response->assertOk();
        $this->assertCount(7, $response->json('suggestions'));
    }

    public function test_suggestions_return_empty_for_blank_query()
    {
        $response = $this->getJson('/coverage/suggestions?q=');

        $response->assertOk();
        $response->assertExactJson(['suggestions' => []]);
    }

    public function test_coverage_check_returns_available_for_verified_location()
    {
        $response = $this->postJson('/coverage/check', [
            'location' => 'SCBD',
            'service'  => 'Internet dan Jaringan',
        ]);

        $response->assertStatus(200);
        $response->assertJson([
            'found'       => true,
            'status'      => 'available',
            'is_verified' => true,
        ]);
    }

    public function test_coverage_check_returns_development_for_expanding_location()
    {
        $response = $this->postJson('/coverage/check', [
            'location' => 'BSD',
            'service'  => 'Internet dan Jaringan',
        ]);

        $response->assertStatus(200);
        $response->assertJson([
            'found'       => true,
            'status'      => 'development',
            'is_verified' => true,
        ]);
    }

    public function test_coverage_check_returns_unverified_for_unknown_location()
    {
        $response = $this->postJson('/coverage/check', [
            'location' => 'Daerah Fiktif 12345',
            'service'  => 'Internet dan Jaringan',
        ]);

        $response->assertStatus(200);
        $response->assertJson([
            'found'       => false,
            'status'      => 'unverified',
            'is_verified' => false,
        ]);
    }

    public function test_admin_can_view_and_manage_coverages()
    {
        // Route admin dilindungi middleware admin (role harus 'admin').
        $admin = \App\Models\User::factory()->create(['role' => 'admin', 'status' => 'active']);

        // Admin can list coverages
        $response = $this->actingAs($admin)->get('/admin/coverages');
        $response->assertStatus(200);

        // Admin can create a new coverage; wilayah wajib memakai kode referensi.
        $storeResponse = $this->actingAs($admin)->post('/admin/coverages', [
            'area_name'     => 'Kawasan Industri Jababeka',
            'province_code' => '32',
            'regency_code'  => '3275',
            'district_code' => '327501',
            'village_code'  => '3275011001',
            'status'        => 'available',
            'notes'         => 'Infrastruktur siap sambung.',
            'is_active'     => true,
        ]);
        $storeResponse->assertRedirect('/admin/coverages');

        $this->assertDatabaseHas('service_coverages', [
            'area_name' => 'Kawasan Industri Jababeka',
            'province'  => 'Jawa Barat',
            'city'      => 'Kota Bekasi',
            'district'  => 'Bekasi Timur',
            'status'    => 'available',
        ]);
    }

    public function test_admin_cannot_save_coverage_with_mismatched_region()
    {
        $admin = \App\Models\User::factory()->create(['role' => 'admin', 'status' => 'active']);

        // Kecamatan Serpong milik Kota Tangerang Selatan, bukan Kota Bekasi.
        $response = $this->actingAs($admin)->post('/admin/coverages', [
            'area_name'     => 'Area Salah Wilayah',
            'province_code' => '32',
            'regency_code'  => '3275',
            'district_code' => '367401',
            'village_code'  => '3674011001',
            'status'        => 'available',
            'is_active'     => true,
        ]);

        $response->assertSessionHasErrors('district_code');
        $this->assertDatabaseMissing('service_coverages', ['area_name' => 'Area Salah Wilayah']);
    }
}
