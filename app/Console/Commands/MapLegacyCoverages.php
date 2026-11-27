<?php

namespace App\Console\Commands;

use App\Models\ServiceCoverage;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;

/**
 * Memetakan cakupan lama (tanpa village_code) ke desa/kelurahan master.
 *
 * Hanya kecocokan persis dan tunggal pada seluruh hierarki yang diterapkan.
 * Nama ganda, wilayah tidak ditemukan, atau hierarki tidak lengkap masuk
 * laporan untuk dikonfirmasi Admin. Tidak ada nama cakupan yang diubah.
 */
class MapLegacyCoverages extends Command
{
    protected $signature = 'regions:map-coverages
        {--apply : Terapkan pemetaan yang cocok persis dan tunggal}
        {--id= : Batasi ke satu ID cakupan}';

    protected $description = 'Petakan cakupan wilayah lama ke desa/kelurahan master tanpa memaksa kecocokan';

    public function handle(): int
    {
        $query = ServiceCoverage::query()->whereNull('village_code');

        if ($this->option('id')) {
            $query->whereKey($this->option('id'));
        }

        $coverages = $query->orderBy('id')->get();
        $apply = (bool) $this->option('apply');
        $results = [];

        foreach ($coverages as $coverage) {
            $candidates = $this->findCandidates($coverage);

            $issue = match (true) {
                $candidates->count() === 1 => 'exact_match',
                $candidates->count() > 1 => 'ambiguous',
                default => 'not_found',
            };

            if ($issue === 'exact_match' && $apply) {
                $village = $candidates->first();
                $coverage->update([
                    'village_code' => $village->code,
                    'province_code' => $village->province_code,
                    'regency_code' => $village->regency_code,
                    'district_code' => $village->district_code,
                ]);
            }

            $results[] = [
                'coverage_id' => $coverage->id,
                'area_name' => $coverage->area_name,
                'legacy_hierarchy' => [
                    $coverage->province,
                    $coverage->city,
                    $coverage->district,
                ],
                'issue' => $issue,
                'candidates' => $candidates->map(fn ($village) => [
                    'code' => $village->code,
                    'village' => $village->name,
                    'district' => $village->district_name,
                    'city' => $village->regency_name,
                    'province' => $village->province_name,
                ])->all(),
                'applied' => $issue === 'exact_match' && $apply,
            ];
        }

        $path = storage_path('app/reports/coverage-mapping-' . now()->format('Ymd-His') . '.json');
        File::ensureDirectoryExists(dirname($path));
        File::put($path, json_encode([
            'generated_at' => now()->toIso8601String(),
            'applied' => $apply,
            'results' => $results,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

        $this->table(
            ['ID', 'Area', 'Hasil', 'Kandidat'],
            array_map(fn ($row) => [
                $row['coverage_id'],
                $row['area_name'],
                $row['issue'],
                count($row['candidates']),
            ], $results)
        );

        $matched = count(array_filter($results, fn ($row) => $row['issue'] === 'exact_match'));
        $manual = count($results) - $matched;

        $this->info(($apply ? 'Pemetaan diterapkan. ' : 'Simulasi saja. ') . "Cocok persis: {$matched}. Perlu tinjauan manual: {$manual}. Laporan: {$path}");

        if (!$apply && $matched > 0) {
            $this->warn('Jalankan ulang dengan --apply untuk menerapkan kecocokan persis.');
        }

        return self::SUCCESS;
    }

    private function findCandidates(ServiceCoverage $coverage)
    {
        $province = mb_strtolower(trim((string) $coverage->province));
        $city = mb_strtolower(trim((string) $coverage->city));
        $district = mb_strtolower(trim((string) $coverage->district));
        $area = mb_strtolower(trim((string) $coverage->area_name));

        return DB::table('indonesia_villages as v')
            ->join('indonesia_districts as d', 'd.code', '=', 'v.district_code')
            ->join('indonesia_regencies as r', 'r.code', '=', 'd.regency_code')
            ->join('indonesia_provinces as p', 'p.code', '=', 'r.province_code')
            ->whereRaw('LOWER(v.name) = ?', [$area])
            ->whereRaw('LOWER(d.name) = ?', [$district])
            ->whereRaw('LOWER(r.name) = ?', [$city])
            ->whereRaw('LOWER(p.name) = ?', [$province])
            ->get([
                'v.code',
                'v.name',
                'v.district_code',
                'd.name as district_name',
                'd.regency_code',
                'r.name as regency_name',
                'r.province_code',
                'p.name as province_name',
            ]);
    }
}
