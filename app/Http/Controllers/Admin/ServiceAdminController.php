<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreServiceRequest;
use App\Models\Service;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

/**
 * Manajemen Layanan: admin mengelola informasi dasar layanan saja.
 *
 * Konten detail halaman (hero, section, FAQ, benefits, proses) berasal dari
 * service_sections dan preset developer, sehingga tidak ada field konten
 * yang disentuh dari sini. Update hanya mengubah kolom yang dikirim form.
 */
class ServiceAdminController extends Controller
{
    private const HERO_UPLOAD_FAILED = 'Background hero gagal diunggah. Coba lagi; background lama tidak diubah.';

    private const SAVE_FAILED = 'Layanan gagal disimpan. Background lama tetap dipakai; silakan coba lagi.';

    public function index(Request $request): Response
    {
        $query = Service::fixed();

        if ($request->filled('q')) {
            $q = $request->input('q');
            $query->where(fn ($builder) => $builder->where('name', 'like', "%{$q}%")->orWhere('slug', 'like', "%{$q}%"));
        }

        $services = $query
            ->select([
                'id', 'name', 'slug', 'short_description',
                'is_published', 'sort_order', 'hero_background_image',
            ])
            ->orderBy('sort_order')
            ->orderBy('name')
            ->paginate(10)
            ->withQueryString();

        return Inertia::render('Admin/Services/Index', [
            'services' => $services,
            'filters' => $request->only(['q']),
        ]);
    }

    public function edit(Service $service): Response
    {
        $this->ensureFixedService($service);

        return Inertia::render('Admin/Services/Form', ['service' => $service]);
    }

    public function update(StoreServiceRequest $request, Service $service): RedirectResponse
    {
        $this->ensureFixedService($service);

        $data = $this->guardHeroFields($request, $request->validated());

        // Slug tidak ikut berubah agar URL halaman layanan tetap stabil.
        $data['is_published'] = $request->boolean('is_published');
        $data['sort_order'] = $data['sort_order'] ?? $service->sort_order;

        if ($request->hasFile('image')) {
            if ($service->image) {
                Storage::disk('public')->delete($service->image);
            }
            $data['image'] = $request->file('image')->store('services', 'public');
        }

        // Background hero: file baru disimpan dulu, kolom diperbarui dalam
        // transaksi, file lama baru dihapus setelah commit. Bila penyimpanan
        // gagal, file baru dibuang dan kolom tetap menunjuk file lama.
        $newHeroPath = null;
        $oldHeroPath = null;

        if ($request->hasFile('hero_background_image')) {
            $newHeroPath = $request->file('hero_background_image')->store('services-bg', 'public');

            if (! $newHeroPath) {
                return back()->withInput()->withErrors(['hero_background_image' => self::HERO_UPLOAD_FAILED]);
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

            return back()->withInput()->with('error', self::SAVE_FAILED);
        }

        if ($oldHeroPath && $oldHeroPath !== $newHeroPath) {
            Storage::disk('public')->delete($oldHeroPath);
        }

        Cache::forget('home_data');

        return redirect()->route('admin.services.index')->with('success', 'Layanan berhasil diperbarui.');
    }

    private function ensureFixedService(Service $service): void
    {
        abort_unless($service->isFixed(), 404);
    }

    /**
     * Field upload hero tidak pernah ikut mass-assignment: nilainya diatur
     * eksplisit setelah file benar-benar tersimpan.
     */
    private function guardHeroFields(StoreServiceRequest $request, array $data): array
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
