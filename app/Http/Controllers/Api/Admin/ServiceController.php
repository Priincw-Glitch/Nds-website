<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\ServiceResource;
use App\Models\ActivityLog;
use App\Models\Service;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Manajemen layanan via API mobile. Aturan bisnis sama dengan
 * ServiceAdminController web: admin hanya mengelola informasi dasar,
 * slug tidak berubah saat update, dan hapus ditolak bila masih dipakai
 * data pelanggan.
 */
class ServiceController extends Controller
{
    private const HERO_UPLOAD_FAILED = 'Background hero gagal disimpan di server. Background lama tidak diubah.';

    private const SAVE_FAILED = 'Layanan gagal disimpan. Background lama tetap dipakai; silakan coba lagi.';

    public function index(Request $request): JsonResponse
    {
        $query = Service::fixed()->with('category');

        if ($request->filled('q')) {
            $q = trim($request->input('q'));
            $query->where(fn ($builder) => $builder
                ->where('name', 'like', "%{$q}%")
                ->orWhere('slug', 'like', "%{$q}%"));
        }

        if ($request->filled('category')) {
            $query->where('service_category_id', (int) $request->input('category'));
        }

        $services = $query->orderBy('sort_order')->orderBy('name')
            ->paginate($request->integer('per_page', 15) ?: 15);

        return response()->json([
            'data' => ServiceResource::collection($services->items()),
            'meta' => [
                'current_page' => $services->currentPage(),
                'last_page' => $services->lastPage(),
                'per_page' => $services->perPage(),
                'total' => $services->total(),
            ],
        ]);
    }

    public function show(Service $service): JsonResponse
    {
        $this->ensureFixedService($service);

        return response()->json(['data' => new ServiceResource($service->load(['category', 'sections']))]);
    }

    public function update(Request $request, Service $service): JsonResponse
    {
        $this->ensureFixedService($service);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'service_category_id' => ['nullable', 'integer', 'exists:service_categories,id'],
            'short_description' => ['nullable', 'string', 'max:1000'],
            'icon' => ['nullable', 'string', 'max:255'],
            'image' => ['nullable', 'file', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
            'hero_background_image' => ['nullable', 'file', 'mimes:jpg,jpeg,png,webp', 'max:4096'],
            'remove_hero_background' => ['nullable', 'boolean'],
            'is_published' => ['nullable', 'boolean'],
            'is_featured' => ['nullable', 'boolean'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
        ]);

        $data = $this->guardHeroFields($request, $data);

        // Slug tidak ikut berubah agar URL halaman layanan tetap stabil.
        $data['is_published'] = $request->boolean('is_published');
        $data['is_featured'] = $request->boolean('is_featured');
        $data['sort_order'] = $data['sort_order'] ?? $service->sort_order;

        if ($request->hasFile('image')) {
            if ($service->image) {
                Storage::disk('public')->delete($service->image);
            }
            $data['image'] = $request->file('image')->store('services', 'public');
        }

        // Sama seperti controller web: file baru disimpan dulu, kolom diperbarui
        // dalam transaksi, file lama baru dihapus setelah commit.
        $newHeroPath = null;
        $oldHeroPath = null;

        if ($request->hasFile('hero_background_image')) {
            $newHeroPath = $request->file('hero_background_image')->store('services-bg', 'public');

            if (! $newHeroPath) {
                return response()->json([
                    'message' => self::HERO_UPLOAD_FAILED,
                    'errors' => ['hero_background_image' => [self::HERO_UPLOAD_FAILED]],
                ], 500);
            }

            $data['hero_background_image'] = $newHeroPath;
            $oldHeroPath = $service->hero_background_image;
        } elseif ($request->boolean('remove_hero_background')) {
            $data['hero_background_image'] = null;
            $oldHeroPath = $service->hero_background_image;
        }

        try {
            DB::transaction(fn () => $service->update($data));
        } catch (Throwable $e) {
            if ($newHeroPath) {
                Storage::disk('public')->delete($newHeroPath);
            }
            report($e);

            return response()->json(['message' => self::SAVE_FAILED], 500);
        }

        if ($oldHeroPath && $oldHeroPath !== $newHeroPath) {
            Storage::disk('public')->delete($oldHeroPath);
        }

        Cache::forget('home_data');

        ActivityLog::log('service_updated', "Admin updated service via mobile: {$service->name}", $service);

        return response()->json([
            'message' => 'Layanan berhasil diperbarui.',
            'data' => new ServiceResource($service->load('category')),
        ]);
    }

    private function ensureFixedService(Service $service): void
    {
        abort_unless($service->isFixed(), 404);
    }

    /**
     * Field upload hero tidak pernah ikut mass-assignment, dan unggah plus hapus
     * dalam satu request ditolak agar hasilnya tidak ambigu.
     */
    private function guardHeroFields(Request $request, array $data): array
    {
        unset($data['hero_background_image'], $data['remove_hero_background']);

        if ($request->hasFile('hero_background_image') && $request->boolean('remove_hero_background')) {
            throw ValidationException::withMessages([
                'hero_background_image' => 'Pilih salah satu: unggah background baru atau hapus background yang ada.',
            ]);
        }

        return $data;
    }
}
