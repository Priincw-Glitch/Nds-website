<?php

namespace Database\Seeders;

use App\Models\Promo;
use App\Models\ServiceCategory;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

/**
 * Data promo sementara untuk menguji katalog promo per kategori di lingkungan
 * lokal. Semua kategori berawalan "TEST:" dan semua promo memakai slug
 * "test-promo-", sehingga hanya data ini yang disentuh oleh
 * `php artisan promo:test-data --remove`.
 *
 * Jalankan: php artisan promo:test-data
 */
class PromoTestDataSeeder extends Seeder
{
    public const CATEGORY_SLUGS = [
        'test-wifi-internet',
        'test-it-consultant',
        'test-web-development',
        'test-network-infrastructure',
        'test-cctv-security',
    ];

    public const PROMO_SLUG_PREFIX = 'test-promo-';

    public const ASSET_DIRECTORY = 'promos/test';

    /** Nama kategori yang tampil sebagai judul seksi katalog. */
    private const CATEGORIES = [
        [
            'slug' => 'test-wifi-internet',
            'name' => 'TEST: WiFi & Internet',
            'description' => 'Kategori uji lokal untuk paket internet dan WiFi.',
            'sort_order' => 900,
            'accent' => '#3aa0ff',
            'art' => 'wifi',
        ],
        [
            'slug' => 'test-it-consultant',
            'name' => 'TEST: IT Consultant',
            'description' => 'Kategori uji lokal untuk layanan konsultasi TI.',
            'sort_order' => 910,
            'accent' => '#e0a33a',
            'art' => 'consultant',
        ],
        [
            'slug' => 'test-web-development',
            'name' => 'TEST: Web Development',
            'description' => 'Kategori uji lokal untuk paket pembuatan website.',
            'sort_order' => 920,
            'accent' => '#45b58a',
            'art' => 'web',
        ],
        [
            'slug' => 'test-network-infrastructure',
            'name' => 'TEST: Network Infrastructure',
            'description' => 'Kategori uji lokal untuk instalasi dan perawatan jaringan.',
            'sort_order' => 930,
            'accent' => '#7f9dc4',
            'art' => 'network',
        ],
        [
            'slug' => 'test-cctv-security',
            'name' => 'TEST: CCTV & Security',
            'description' => 'Kategori uji lokal untuk paket kamera pengawas.',
            'sort_order' => 940,
            'accent' => '#d97070',
            'art' => 'cctv',
        ],
    ];

    /**
     * Promo per kategori. `promo_price` adalah harga yang tampil di kartu,
     * `normal_price` harga sebelum diskon supaya presentasi harga bisa diuji.
     */
    private const PROMOS = [
        'test-wifi-internet' => [
            [
                'slug' => 'test-promo-wifi-home-starter',
                'title' => '[TEST] WiFi Home Starter',
                'promo_price' => 199000,
                'normal_price' => 249000,
                'description' => 'Pemasangan WiFi rumah dengan router dual band, konfigurasi SSID, dan uji kecepatan di dua titik ruangan.',
            ],
            [
                'slug' => 'test-promo-wifi-business-pro',
                'title' => '[TEST] WiFi Business Pro',
                'promo_price' => 499000,
                'normal_price' => 599000,
                'description' => 'Paket WiFi untuk kantor kecil: jaringan tamu terpisah, pembagian bandwidth per departemen, dan pendampingan satu hari.',
            ],
            [
                'slug' => 'test-promo-upgrade-bandwidth',
                'title' => '[TEST] Upgrade Bandwidth',
                'promo_price' => 299000,
                'normal_price' => 375000,
                'description' => 'Penambahan kapasitas bandwidth pada jaringan yang sudah berjalan, termasuk penyesuaian antrean trafik dan pengujian ulang.',
            ],
            [
                'slug' => 'test-promo-internet-installation-package',
                'title' => '[TEST] Internet Installation Package',
                'promo_price' => 750000,
                'normal_price' => 900000,
                'description' => 'Paket pemasangan internet lengkap: penarikan kabel, pemasangan perangkat, konfigurasi dasar, dan pengecekan koneksi di lokasi.',
            ],
            [
                'slug' => 'test-promo-wifi-coverage-optimization',
                'title' => '[TEST] WiFi Coverage Optimization',
                'promo_price' => 350000,
                'normal_price' => 450000,
                'description' => 'Survei titik lemah sinyal dan penataan ulang posisi access point agar jangkauan WiFi lebih merata di seluruh ruangan.',
            ],
        ],
        'test-it-consultant' => [
            [
                'slug' => 'test-promo-it-consultation-starter',
                'title' => '[TEST] IT Consultation Starter',
                'promo_price' => 150000,
                'normal_price' => 200000,
                'description' => 'Sesi konsultasi satu jam untuk membahas kebutuhan TI dan langkah awal yang bisa dijalankan tanpa menambah perangkat baru.',
            ],
            [
                'slug' => 'test-promo-it-infrastructure-assessment',
                'title' => '[TEST] IT Infrastructure Assessment',
                'promo_price' => 500000,
                'normal_price' => 650000,
                'description' => 'Pemeriksaan kondisi server, jaringan, dan perangkat kerja, lalu laporan temuan beserta rekomendasi prioritas.',
            ],
            [
                'slug' => 'test-promo-business-it-audit',
                'title' => '[TEST] Business IT Audit',
                'promo_price' => 850000,
                'normal_price' => 1100000,
                'description' => 'Audit kebiasaan pengelolaan akun, cadangan data, dan akses perangkat untuk melihat bagian yang perlu diperbaiki lebih dulu.',
            ],
            [
                'slug' => 'test-promo-it-maintenance-planning',
                'title' => '[TEST] IT Maintenance Planning',
                'promo_price' => 350000,
                'normal_price' => 450000,
                'description' => 'Penyusunan jadwal perawatan perangkat dan jaringan, termasuk daftar tugas rutin serta penanggung jawab di tim internal.',
            ],
            [
                'slug' => 'test-promo-it-solution-planning',
                'title' => '[TEST] IT Solution Planning',
                'promo_price' => 650000,
                'normal_price' => 800000,
                'description' => 'Perancangan kebutuhan sistem dan perangkat untuk rencana pengembangan kantor baru, lengkap dengan perkiraan tahapan kerja.',
            ],
        ],
        'test-web-development' => [
            [
                'slug' => 'test-promo-landing-page-starter',
                'title' => '[TEST] Landing Page Starter',
                'promo_price' => 1500000,
                'normal_price' => 2000000,
                'description' => 'Halaman promosi satu layar dengan formulir kontak, siap dipasang di domain yang sudah Anda miliki.',
            ],
            [
                'slug' => 'test-promo-company-profile-website',
                'title' => '[TEST] Company Profile Website',
                'promo_price' => 2500000,
                'normal_price' => 3000000,
                'description' => 'Website profil perusahaan lima halaman: beranda, tentang, layanan, portofolio, dan kontak.',
            ],
            [
                'slug' => 'test-promo-business-website-pro',
                'title' => '[TEST] Business Website Pro',
                'promo_price' => 3500000,
                'normal_price' => 4250000,
                'description' => 'Website bisnis dengan halaman layanan, artikel, dan integrasi formulir ke email tim penjualan.',
            ],
            [
                'slug' => 'test-promo-website-ui-ux-revamp',
                'title' => '[TEST] Website UI/UX Revamp',
                'promo_price' => 1250000,
                'normal_price' => 1750000,
                'description' => 'Penataan ulang tampilan website lama: struktur halaman, tipografi, tata letak form, dan tampilan di ponsel.',
            ],
            [
                'slug' => 'test-promo-website-maintenance-package',
                'title' => '[TEST] Website Maintenance Package',
                'promo_price' => 750000,
                'normal_price' => 950000,
                'description' => 'Paket perawatan bulanan untuk pembaruan konten, pemeriksaan tautan, cadangan berkas, dan pemantauan performa.',
            ],
        ],
        'test-network-infrastructure' => [
            [
                'slug' => 'test-promo-network-installation-starter',
                'title' => '[TEST] Network Installation Starter',
                'promo_price' => 750000,
                'normal_price' => 950000,
                'description' => 'Instalasi jaringan kantor kecil: penarikan kabel, pemasangan switch, dan pengujian koneksi di setiap titik.',
            ],
            [
                'slug' => 'test-promo-office-network-setup',
                'title' => '[TEST] Office Network Setup',
                'promo_price' => 1500000,
                'normal_price' => 1850000,
                'description' => 'Penyiapan jaringan kantor untuk 20 perangkat kerja, termasuk pemisahan jaringan tamu dan pengaturan alamat IP.',
            ],
            [
                'slug' => 'test-promo-network-cable-management',
                'title' => '[TEST] Network Cable Management',
                'promo_price' => 500000,
                'normal_price' => 650000,
                'description' => 'Penataan kabel di ruang server dan area kerja, termasuk pelabelan jalur dan penggantian kabel yang sudah rusak.',
            ],
            [
                'slug' => 'test-promo-router-switch-configuration',
                'title' => '[TEST] Router & Switch Configuration',
                'promo_price' => 650000,
                'normal_price' => 800000,
                'description' => 'Konfigurasi router dan switch: VLAN dasar, aturan akses, dan pencatatan konfigurasi untuk kebutuhan pemulihan.',
            ],
            [
                'slug' => 'test-promo-network-troubleshooting-package',
                'title' => '[TEST] Network Troubleshooting Package',
                'promo_price' => 350000,
                'normal_price' => 450000,
                'description' => 'Pemeriksaan gangguan jaringan, pencarian sumber masalah, dan perbaikan pada perangkat yang bermasalah.',
            ],
        ],
        'test-cctv-security' => [
            [
                'slug' => 'test-promo-cctv-starter-2-camera',
                'title' => '[TEST] CCTV Starter 2 Camera',
                'promo_price' => 1250000,
                'normal_price' => 1500000,
                'description' => 'Instalasi dua kamera untuk area pintu masuk dan ruang tamu, termasuk perangkat perekam dan pengaturan akses ponsel.',
            ],
            [
                'slug' => 'test-promo-cctv-business-4-camera',
                'title' => '[TEST] CCTV Business 4 Camera',
                'promo_price' => 2500000,
                'normal_price' => 3100000,
                'description' => 'Empat kamera untuk area gudang dan lorong, dengan penyimpanan rekaman tujuh hari dan pemantauan dari kantor.',
            ],
            [
                'slug' => 'test-promo-cctv-installation-package',
                'title' => '[TEST] CCTV Installation Package',
                'promo_price' => 750000,
                'normal_price' => 900000,
                'description' => 'Pemasangan kamera, perangkat perekam, dan penataan kabel di satu lokasi, sudah termasuk uji rekaman.',
            ],
            [
                'slug' => 'test-promo-cctv-maintenance',
                'title' => '[TEST] CCTV Maintenance',
                'promo_price' => 350000,
                'normal_price' => 450000,
                'description' => 'Pembersihan lensa, pemeriksaan kabel, pembaruan firmware, dan uji rekaman pada sistem kamera yang sudah terpasang.',
            ],
            [
                'slug' => 'test-promo-cctv-remote-monitoring-setup',
                'title' => '[TEST] CCTV Remote Monitoring Setup',
                'promo_price' => 500000,
                'normal_price' => 650000,
                'description' => 'Pengaturan akses pemantauan dari luar kantor, termasuk konfigurasi jaringan dan uji koneksi dari ponsel.',
            ],
        ],
    ];

    public function run(): void
    {
        $today = now()->toDateString();
        $index = 0;

        foreach (self::CATEGORIES as $category) {
            $serviceCategory = ServiceCategory::updateOrCreate(
                ['slug' => $category['slug']],
                [
                    'name' => $category['name'],
                    'description' => $category['description'],
                    'sort_order' => $category['sort_order'],
                ],
            );

            $artwork = $this->artwork($category);
            $imagePath = self::ASSET_DIRECTORY.'/'.$category['slug'].'.svg';
            Storage::disk('public')->put($imagePath, $artwork);

            $position = 0;
            foreach (self::PROMOS[$category['slug']] as $promo) {
                $position++;
                $index++;

                Promo::updateOrCreate(
                    ['slug' => $promo['slug']],
                    [
                        'title' => $promo['title'],
                        'description' => $promo['description'],
                        'image' => $imagePath,
                        'service_category_id' => $serviceCategory->id,
                        'discount_type' => 'special_price',
                        'original_price' => $promo['normal_price'],
                        'discount_amount' => $promo['normal_price'] - $promo['promo_price'],
                        'discount_percentage' => null,
                        'final_price' => $promo['promo_price'],
                        'start_date' => now()->subDays(7)->toDateString(),
                        'end_date' => now()->addDays(60)->toDateString(),
                        'cta_text' => 'Konsultasikan',
                        'cta_url' => route('contact'),
                        'is_active' => true,
                        'show_on_home' => true,
                        'is_featured' => false,
                        'sort_order' => $category['sort_order'] + $position,
                    ],
                );
            }
        }

        // Beranda menyimpan data promo dalam cache 5 menit.
        Cache::forget('home_data');

        $this->command?->info(sprintf(
            'Data promo uji siap: %d kategori, %d promo (tanggal mulai %s, berakhir %s).',
            count(self::CATEGORIES),
            $index,
            $today,
            now()->addDays(60)->toDateString(),
        ));
    }

    /**
     * Artwork kartu per kategori, dibuat sebagai SVG ringan dan diberi label
     * DEMO / TEST PROMO supaya tidak pernah disangka penawaran asli.
     */
    private function artwork(array $category): string
    {
        $accent = $category['accent'];
        $name = htmlspecialchars($category['name'], ENT_QUOTES | ENT_XML1);

        $icon = match ($category['art']) {
            'wifi' => <<<SVG
                <path d="M340 300a380 380 0 0 1 520 0" fill="none" stroke="{$accent}" stroke-width="26" stroke-linecap="round"/>
                <path d="M400 370a290 290 0 0 1 400 0" fill="none" stroke="{$accent}" stroke-width="26" stroke-linecap="round"/>
                <path d="M460 440a190 190 0 0 1 280 0" fill="none" stroke="{$accent}" stroke-width="26" stroke-linecap="round"/>
                <circle cx="600" cy="510" r="30" fill="{$accent}"/>
                SVG,
            'consultant' => <<<SVG
                <rect x="430" y="260" width="340" height="300" rx="16" fill="none" stroke="{$accent}" stroke-width="22"/>
                <rect x="520" y="220" width="160" height="70" rx="14" fill="{$accent}"/>
                <path d="M485 350h230M485 405h170M485 460h200" stroke="{$accent}" stroke-width="20" stroke-linecap="round"/>
                SVG,
            'web' => <<<SVG
                <rect x="340" y="250" width="520" height="320" rx="18" fill="none" stroke="{$accent}" stroke-width="22"/>
                <path d="M340 320h520" stroke="{$accent}" stroke-width="18"/>
                <circle cx="376" cy="286" r="10" fill="{$accent}"/>
                <circle cx="410" cy="286" r="10" fill="{$accent}"/>
                <path d="M505 380l-55 50 55 50M675 380l55 50-55 50" fill="none" stroke="{$accent}" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
                SVG,
            'network' => <<<SVG
                <path d="M600 480V370M600 370L470 300M600 370l130-70" fill="none" stroke="{$accent}" stroke-width="20"/>
                <rect x="555" y="470" width="90" height="70" rx="12" fill="none" stroke="{$accent}" stroke-width="20"/>
                <circle cx="450" cy="285" r="44" fill="none" stroke="{$accent}" stroke-width="20"/>
                <circle cx="750" cy="285" r="44" fill="none" stroke="{$accent}" stroke-width="20"/>
                SVG,
            default => <<<SVG
                <rect x="380" y="300" width="330" height="180" rx="16" fill="none" stroke="{$accent}" stroke-width="22"/>
                <path d="M710 360l110-40v130l-110-40z" fill="none" stroke="{$accent}" stroke-width="22" stroke-linejoin="round"/>
                <circle cx="560" cy="390" r="52" fill="none" stroke="{$accent}" stroke-width="20"/>
                <path d="M460 265l-40-45M600 265v-50" stroke="{$accent}" stroke-width="18" stroke-linecap="round"/>
                SVG,
        };

        return <<<SVG
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 750" width="1200" height="750" role="img" aria-label="Artwork uji kategori {$name}">
                <rect width="1200" height="750" fill="#0b1f3a"/>
                <rect x="28" y="28" width="1144" height="694" rx="18" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="2"/>
                <rect x="70" y="64" width="270" height="46" rx="8" fill="{$accent}"/>
                <text x="88" y="95" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="700" fill="#0b1f3a">DEMO / TEST PROMO</text>
                {$icon}
                <text x="600" y="620" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="42" font-weight="700" fill="#ffffff">{$name}</text>
                <text x="600" y="668" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="22" fill="#ffffff" fill-opacity="0.68">Data uji lokal, bukan penawaran resmi</text>
            </svg>
            SVG;
    }
}
