<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Penyederhanaan copy halaman layanan.
 *
 * Section halaman layanan (tabel service_sections) diisi developer lewat
 * preset, bukan lewat Admin Panel. Migrasi ini hanya memperbarui judul,
 * deskripsi pengantar, dan banner CTA per section. Daftar item, langkah, dan
 * FAQ tidak diubah.
 *
 * Down tidak mengembalikan teks lama: isi yang telah disederhanakan tetap
 * dipakai bila migrasi dibatalkan, karena tidak ada perubahan struktur.
 */
return new class extends Migration
{
    public function up(): void
    {
        $serviceIds = DB::table('services')->pluck('id', 'slug');

        foreach ($this->sections() as $slug => $sections) {
            $serviceId = $serviceIds[$slug] ?? null;
            if (! $serviceId) {
                continue;
            }

            foreach ($sections as $sortOrder => $values) {
                DB::table('service_sections')
                    ->where('service_id', $serviceId)
                    ->where('sort_order', $sortOrder)
                    ->update([...$values, 'updated_at' => now()]);
            }
        }
    }

    public function down(): void
    {
        // Tidak ada perubahan struktur; teks hasil penyederhanaan dipertahankan.
    }

    /**
     * @return array<string, array<int, array<string, mixed>>>
     */
    private function sections(): array
    {
        $cta = static fn (string $serviceName): array => [
            'title' => 'Bahas kebutuhan ' . $serviceName . ' Anda',
            'description' => 'Konsultasikan kebutuhan dan estimasi penerapan bersama tim NDS.',
            'payload' => json_encode([
                'cta_text' => 'Konsultasi Sekarang',
                'cta_url' => '/contact',
            ]),
        ];

        return [
            'web-development' => [
                10 => [
                    'title' => 'Website untuk Pertumbuhan Bisnis Anda',
                    'description' => 'NDS membangun website perusahaan, landing page, portal, dan aplikasi web sesuai kebutuhan bisnis. Setiap proyek memakai arsitektur bersih, desain responsif, dan optimasi kecepatan.',
                ],
                20 => [
                    'title' => 'Jenis Website dan Aplikasi Web',
                    'description' => null,
                ],
                30 => [
                    'title' => 'Standar Pengembangan',
                ],
                40 => [
                    'title' => 'Tahapan Pengerjaan',
                    'description' => 'Dari konsultasi awal sampai dukungan setelah website diluncurkan.',
                ],
                50 => [
                    'title' => 'Manfaat bagi Bisnis',
                ],
                70 => $cta('website'),
            ],
            'software-application' => [
                10 => [
                    'description' => 'Kami mengembangkan aplikasi desktop dan web yang terintegrasi dengan sistem yang sudah ada. Mulai dari sistem informasi manajemen hingga aplikasi internal, solusinya dibuat mudah digunakan dan siap berkembang.',
                ],
                40 => [
                    'title' => 'Manfaat bagi Bisnis',
                ],
                60 => $cta('Software Application'),
            ],
            'management-network' => [
                10 => [
                    'description' => 'Kami merancang topologi jaringan, mengonfigurasi perangkat, dan memantau konektivitas bisnis Anda. Cakupannya meliputi jaringan kantor, multi-site, hingga segmentasi VLAN.',
                ],
                40 => [
                    'title' => 'Manfaat bagi Bisnis',
                ],
                60 => $cta('Management Network'),
            ],
            'it-consultant' => [
                10 => [
                    'description' => 'Kami membantu menyusun strategi teknologi yang selaras dengan tujuan bisnis, mulai dari audit sistem, perencanaan infrastruktur, hingga pendampingan implementasi.',
                ],
                40 => [
                    'title' => 'Manfaat bagi Bisnis',
                ],
                60 => $cta('IT Consultant'),
            ],
            'server-management' => [
                10 => [
                    'description' => 'Kami menangani instalasi, konfigurasi, hardening, monitoring, dan pemeliharaan server fisik maupun virtual. Cocok untuk perusahaan yang butuh pengelolaan server profesional tanpa membangun tim in-house penuh.',
                ],
                40 => [
                    'title' => 'Manfaat bagi Bisnis',
                ],
                60 => $cta('Server Management'),
            ],
            'cctv' => [
                10 => [
                    'description' => 'Kami merancang, memasang, dan mengonfigurasi sistem kamera pengawas untuk kantor, gudang, dan fasilitas bisnis. Sistem dapat dipantau dari desktop maupun mobile.',
                ],
                40 => [
                    'title' => 'Manfaat bagi Bisnis',
                ],
                60 => $cta('CCTV'),
            ],
        ];
    }
};
