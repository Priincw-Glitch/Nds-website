<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;

/**
 * Impor master wilayah Indonesia sampai desa/kelurahan.
 *
 * Sumber: dataset cahyadsn/wilayah (MIT), basis Kepmendagri
 * No. 300.2.2-2430 Tahun 2025. Kode disimpan tanpa titik.
 *
 * Perintah ini tidak pernah menghapus wilayah. Baris yang hilang dari berkas
 * sumber hanya dilaporkan, sehingga data cakupan lama tetap aman. Perubahan
 * induk, kode tidak valid, dan induk yang tidak ditemukan masuk laporan
 * pemeriksaan manual, bukan dipetakan otomatis.
 */
class ImportRegions extends Command
{
    protected $signature = 'regions:import
        {--file= : Berkas SQL wilayah lokal (opsional)}
        {--url= : URL dataset SQL (opsional, default dataset cahyadsn/wilayah)}
        {--dry-run : Hitung perubahan tanpa menulis ke database}';

    protected $description = 'Impor/refresh master provinsi, kabupaten/kota, kecamatan, dan desa/kelurahan';

    private const DEFAULT_URL = 'https://raw.githubusercontent.com/cahyadsn/wilayah/master/db/wilayah.sql';

    private const SOURCE = 'Kepmendagri No. 300.2.2-2430 Tahun 2025 via cahyadsn/wilayah (MIT)';

    private const SOURCE_VERSION = '2026-02-13';

    public function handle(): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $content = $this->readSource();

        if ($content === null) {
            return self::FAILURE;
        }

        [$rows, $conflicts, $failed] = $this->parse($content);

        if ($rows === []) {
            $this->error('Tidak ada baris wilayah yang dikenali. Periksa format berkas sumber.');
            return self::FAILURE;
        }

        $counts = ['new' => 0, 'updated' => 0, 'unchanged' => 0, 'missing_from_source' => 0];
        $levels = [
            'provinces' => ['table' => 'indonesia_provinces', 'parent' => null, 'label' => 'Provinsi'],
            'regencies' => ['table' => 'indonesia_regencies', 'parent' => 'province_code', 'label' => 'Kabupaten/Kota'],
            'districts' => ['table' => 'indonesia_districts', 'parent' => 'regency_code', 'label' => 'Kecamatan'],
            'villages' => ['table' => 'indonesia_villages', 'parent' => 'district_code', 'label' => 'Desa/Kelurahan'],
        ];

        $reportLevels = [];
        $allCodes = [
            'provinces' => array_fill_keys(array_keys($rows['provinces']), true),
            'regencies' => array_fill_keys(array_keys($rows['regencies']), true),
            'districts' => array_fill_keys(array_keys($rows['districts']), true),
        ];

        foreach ($levels as $level => $meta) {
            if ($meta['parent'] !== null) {
                foreach ($rows[$level] as $code => $row) {
                    if (!isset($allCodes[$this->parentLevel($level)][$row['parent']])) {
                        $conflicts[] = [
                            'code' => $code,
                            'name' => $row['name'],
                            'issue' => 'parent_missing',
                            'detail' => "Induk {$row['parent']} tidak ada di berkas sumber.",
                        ];
                        $failed++;
                        unset($rows[$level][$code]);
                    }
                }
            }

            [$levelCounts, $levelConflicts] = $this->importLevel(
                $meta['table'],
                $rows[$level],
                $meta['parent'],
                $dryRun
            );

            foreach ($levelCounts as $key => $value) {
                $counts[$key] += $value;
            }
            $conflicts = array_merge($conflicts, $levelConflicts);

            $reportLevels[$meta['label']] = array_merge($levelCounts, [
                'source_count' => count($rows[$level]),
            ]);
        }

        $needsManual = count($conflicts);
        $report = [
            'source' => self::SOURCE,
            'source_version' => self::SOURCE_VERSION,
            'license' => 'MIT',
            'generated_at' => now()->toIso8601String(),
            'dry_run' => $dryRun,
            'counts' => array_merge($counts, [
                'failed' => $failed,
                'needs_manual_review' => $needsManual,
            ]),
            'levels' => $reportLevels,
            'conflicts' => array_slice($conflicts, 0, 500),
            'conflicts_truncated' => max(0, $needsManual - 500),
        ];

        $path = storage_path('app/reports/regions-import-' . now()->format('Ymd-His') . '.json');
        File::ensureDirectoryExists(dirname($path));
        File::put($path, json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

        $this->table(
            ['Hasil', 'Jumlah'],
            [
                ['Baru', $counts['new']],
                ['Diperbarui', $counts['updated']],
                ['Tidak berubah', $counts['unchanged']],
                ['Gagal', $failed],
                ['Ada di database, tidak ada di sumber', $counts['missing_from_source']],
                ['Perlu pemeriksaan manual', $needsManual],
            ]
        );

        foreach ($reportLevels as $label => $data) {
            $this->line(sprintf(
                '%s: %d baru, %d diperbarui, %d tetap',
                $label,
                $data['new'],
                $data['updated'],
                $data['unchanged']
            ));
        }

        $this->info(($dryRun ? 'Simulasi selesai. ' : 'Impor selesai. ') . "Laporan: {$path}");

        if ($needsManual > 0) {
            $this->warn("{$needsManual} baris perlu ditinjau manual. Lihat bagian conflicts pada laporan.");
        }

        return self::SUCCESS;
    }

    private function readSource(): ?string
    {
        $file = $this->option('file');

        if ($file) {
            if (!File::exists($file)) {
                $this->error("Berkas tidak ditemukan: {$file}");
                return null;
            }

            return File::get($file);
        }

        $url = $this->option('url') ?: self::DEFAULT_URL;
        $this->line("Mengunduh dataset wilayah dari {$url} ...");

        try {
            $response = Http::retry(3, 1000)->timeout(120)->get($url);
        } catch (\Throwable $e) {
            $this->error('Gagal mengunduh dataset: ' . $e->getMessage());
            return null;
        }

        if ($response->failed()) {
            $this->error("Gagal mengunduh dataset: HTTP {$response->status()}");
            return null;
        }

        return $response->body();
    }

    /**
     * @return array{0: array<string, array<string, array<string, mixed>>>, 1: array<int, array<string, string>>, 2: int}
     */
    private function parse(string $content): array
    {
        preg_match_all(
            "/\('(\d{2}(?:\.\d{2}){0,2}(?:\.\d{4})?)'\s*,\s*'((?:[^']|'')*)'\)/u",
            $content,
            $matches,
            PREG_SET_ORDER
        );

        $rows = ['provinces' => [], 'regencies' => [], 'districts' => [], 'villages' => []];
        $conflicts = [];
        $failed = 0;

        foreach ($matches as $match) {
            $code = str_replace('.', '', $match[1]);
            $name = trim(str_replace("''", "'", $match[2]));
            $length = strlen($code);

            $level = match ($length) {
                2 => 'provinces',
                4 => 'regencies',
                6 => 'districts',
                10 => 'villages',
                default => null,
            };

            if ($level === null || $name === '' || !ctype_digit($code)) {
                $failed++;
                $conflicts[] = [
                    'code' => $code,
                    'name' => $name,
                    'issue' => 'invalid_row',
                    'detail' => 'Kode atau nama tidak sesuai format Kemendagri.',
                ];
                continue;
            }

            $parent = match ($level) {
                'provinces' => null,
                'regencies' => substr($code, 0, 2),
                'districts' => substr($code, 0, 4),
                'villages' => substr($code, 0, 6),
            };

            if (isset($rows[$level][$code]) && $rows[$level][$code]['name'] !== $name) {
                $failed++;
                $conflicts[] = [
                    'code' => $code,
                    'name' => $name,
                    'issue' => 'duplicate_code',
                    'detail' => 'Kode muncul lebih dari sekali dengan nama berbeda: ' . $rows[$level][$code]['name'],
                ];
                continue;
            }

            $rows[$level][$code] = [
                'code' => $code,
                'name' => $name,
                'parent' => $parent,
                'type' => $this->typeFor($level, $code, $name),
            ];
        }

        return [$rows, $conflicts, $failed];
    }

    /**
     * @param array<string, array<string, mixed>> $rows
     * @return array{0: array{new: int, updated: int, unchanged: int, missing_from_source: int}, 1: array<int, array<string, string>>}
     */
    private function importLevel(string $table, array $rows, ?string $parentColumn, bool $dryRun): array
    {
        $counts = ['new' => 0, 'updated' => 0, 'unchanged' => 0, 'missing_from_source' => 0];
        $conflicts = [];

        foreach (array_chunk($rows, 500, true) as $chunk) {
            $existing = DB::table($table)
                ->whereIn('code', array_keys($chunk))
                ->get()
                ->keyBy('code');

            $upsertRows = [];

            foreach ($chunk as $code => $row) {
                $payload = [
                    'code' => $code,
                    'name' => $row['name'],
                    'type' => $row['type'],
                    'is_active' => true,
                    'source' => self::SOURCE,
                    'source_version' => self::SOURCE_VERSION,
                ];
                if ($parentColumn !== null) {
                    $payload[$parentColumn] = $row['parent'];
                }

                $current = $existing->get($code);

                if (!$current) {
                    $counts['new']++;
                } else {
                    $changed = $current->name !== $row['name']
                        || $current->type !== $row['type']
                        || ($parentColumn !== null && $current->{$parentColumn} !== $row['parent']);

                    if ($changed) {
                        $counts['updated']++;

                        if ($parentColumn !== null && $current->{$parentColumn} !== $row['parent']) {
                            $conflicts[] = [
                                'code' => $code,
                                'name' => $row['name'],
                                'issue' => 'parent_changed',
                                'detail' => "Induk berubah dari {$current->{$parentColumn}} menjadi {$row['parent']}.",
                            ];
                        }
                    } else {
                        $counts['unchanged']++;
                    }
                }

                $upsertRows[] = $payload;
            }

            if (!$dryRun) {
                DB::table($table)->upsert(
                    $upsertRows,
                    ['code'],                    array_values(array_diff(
                        array_keys($upsertRows[0]),
                        // is_active tidak ditimpa: status nonaktif manual tetap.
                        ['code', 'is_active']
                    )));
            }
        }

        // Baris lama yang tidak ada lagi di sumber tidak dihapus. Catat sebagai
        // konflik agar Admin dapat meninjau kemungkinan penggabungan/pemekaran.
        $existingCodes = DB::table($table)->pluck('code')->all();
        $missing = array_values(array_diff($existingCodes, array_keys($rows)));
        $counts['missing_from_source'] = count($missing);

        foreach (array_slice($missing, 0, 100) as $code) {
            $conflicts[] = [
                'code' => $code,
                'name' => '',
                'issue' => 'missing_from_source',
                'detail' => 'Masih ada di database tetapi tidak ditemukan di berkas sumber. Tidak dihapus; tinjau sebelum menonaktifkan.',
            ];
        }

        return [$counts, $conflicts];
    }

    private function parentLevel(string $level): string
    {
        return match ($level) {
            'regencies' => 'provinces',
            'districts' => 'regencies',
            'villages' => 'districts',
        };
    }

    private function typeFor(string $level, string $code, string $name): string
    {
        return match ($level) {
            'provinces' => 'provinsi',
            'regencies' => str_starts_with($name, 'Kota ') ? 'kota' : 'kabupaten',
            'districts' => 'kecamatan',
            // Segmen keempat kode Kemendagri: 1xxx kelurahan, 2xxx desa.
            'villages' => $code[6] === '1' ? 'kelurahan' : 'desa',
        };
    }
}
