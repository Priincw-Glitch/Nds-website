<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CoveragePolicy;
use App\Support\CoverageHierarchy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * API peta jangkauan administratif bertingkat untuk Admin Panel.
 *
 * Semua perubahan status hanya menulis satu baris pengaturan langsung pada
 * wilayah yang dipilih. Tidak ada status warisan yang disalin ke ribuan
 * wilayah turunan, sehingga pengecualian tetap utuh saat status induk berubah.
 */
class CoverageHierarchyController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'level' => 'required|in:province,regency,district,village',
            'code' => 'required|string|max:16',
        ]);

        $level = $validated['level'];
        $code = preg_replace('/\D+/', '', $validated['code']) ?? '';

        if (! CoverageHierarchy::codeMatchesLevel($level, $code)) {
            throw ValidationException::withMessages([
                'code' => 'Kode wilayah tidak sesuai dengan tingkat yang dipilih.',
            ]);
        }

        $data = CoverageHierarchy::mapData($level, $code);

        if ($data === null) {
            return response()->json([
                'message' => 'Wilayah tidak ditemukan pada data wilayah resmi.',
            ], 404);
        }

        $baseStatus = CoverageHierarchy::inheritedStatus($level, $code);
        $policy = CoveragePolicy::where('level', $level)
            ->where('region_code', $code)
            ->first();

        // Status langsung tiap anak (untuk membedakan warisan dari pengecualian).
        $childLevel = $data['child_level'];
        $childPolicies = collect();

        if ($childLevel) {
            $childCodes = array_filter(array_map(
                fn (array $child) => (string) $child['code'],
                $data['children']
            ));

            $childPolicies = CoveragePolicy::where('level', $childLevel)
                ->whereIn('region_code', $childCodes)
                ->get()
                ->keyBy('region_code');
        }

        $children = array_map(function (array $child) use ($childPolicies, $childLevel) {
            if ($child['level'] === 'hamlet') {
                return $child;
            }

            $policy = $childPolicies->get((string) $child['code']);

            return $child + [
                'direct_status' => $policy?->status,
                'is_exception' => $policy !== null,
                'notes' => $policy?->notes,
            ];
        }, $data['children']);

        return response()->json([
            ...$data,
            'children' => $children,
            'policy' => [
                'status' => $policy?->status,
                'notes' => $policy?->notes,
                'base_status' => $baseStatus,
                'inherited' => $policy === null,
                'status_label' => CoverageHierarchy::statusLabel($policy?->status ?? $baseStatus),
            ],
            'can_manage' => true,
        ]);
    }

    public function updatePolicy(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'level' => 'required|in:province,regency,district,village',
            'code' => 'required|string|max:16',
            'status' => 'nullable|in:reachable,not_reachable',
            'notes' => 'nullable|string|max:500',
        ]);

        $level = $validated['level'];
        $code = preg_replace('/\D+/', '', $validated['code']) ?? '';

        if (! CoverageHierarchy::codeMatchesLevel($level, $code)) {
            throw ValidationException::withMessages([
                'code' => 'Kode wilayah tidak sesuai dengan tingkat yang dipilih.',
            ]);
        }

        if (CoverageHierarchy::region($level, $code) === null) {
            throw ValidationException::withMessages([
                'code' => 'Wilayah tidak ditemukan pada data wilayah resmi.',
            ]);
        }

        $status = $validated['status'] ?? null;
        $notes = isset($validated['notes']) ? trim((string) $validated['notes']) : null;
        $notes = $notes !== '' ? $notes : null;

        DB::transaction(function () use ($level, $code, $status, $notes): void {
            $existing = CoveragePolicy::where('level', $level)
                ->where('region_code', $code)
                ->first();

            // Status null berarti "ikuti induk": hapus pengaturan langsung,
            // bukan menulis nilai warisan sebagai pengaturan baru.
            if ($status === null) {
                $existing?->delete();

                return;
            }

            CoveragePolicy::updateOrCreate(
                ['level' => $level, 'region_code' => $code],
                ['status' => $status, 'notes' => $notes]
            );
        });

        ActivityLog::log(
            'coverage_policy_updated',
            $status === null
                ? "Admin mengembalikan jangkauan {$level} {$code} ke status induk"
                : "Admin menetapkan jangkauan {$level} {$code} menjadi {$status}",
        );

        CoverageHierarchy::flushMemo();
        Cache::forget('home_data');

        $region = CoverageHierarchy::region($level, $code);
        $effective = CoverageHierarchy::resolve($level, $code);

        return response()->json([
            'message' => $status === null
                ? 'Pengaturan langsung dihapus. Wilayah kembali mengikuti status induk.'
                : 'Status jangkauan wilayah berhasil disimpan.',
            'region' => $region,
            'effective_status' => $effective,
            'status_meta' => CoverageHierarchy::statusMeta($effective),
            'base_status' => CoverageHierarchy::inheritedStatus($level, $code),
            'policy' => [
                'status' => $status,
                'notes' => $notes,
                'inherited' => $status === null,
            ],
        ]);
    }
}
