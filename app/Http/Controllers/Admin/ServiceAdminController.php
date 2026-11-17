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
use Illuminate\Support\Str;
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
        $query = Service::query();

        if ($request->filled('q')) {
            $q = $request->input('q');
            $query->where(fn ($builder) => $builder->where('name', 'like', "%{$q}%")->orWhere('slug', 'like', "%{$q}%"));
        }

        $services = $query->orderBy('sort_order')->orderBy('name')->paginate(10)->withQueryString();

        return Inertia::render('Admin/Services/Index', [
            'services' => $services,
            'filters' => $request->only(['q']),
        ]);
    }

    public function create(): Response
    {
        return Inertia::render('Admin/Services/Form', ['service' => null]);
    }

    public function store(StoreServiceRequest $request): RedirectResponse
    {
        $data = $this->guardHeroFields($request, $request->validated());

        $data['slug'] = $this->uniqueSlug($data['name']);
        $data['is_published'] = $request->boolean('is_published');
        $data['sort_order'] = $data['sort_order'] ?? 0;

        if ($request->hasFile('image')) {
            $data['image'] = $request->file('image')->store('services', 'public');
        }

        $newHeroPath = null;

        if ($request->hasFile('hero_background_image')) {
            $newHeroPath = $request->file('hero_background_image')->store('services-bg', 'public');

            if (! $newHeroPath) {
                return back()->withInput()->withErrors(['hero_background_image' => self::HERO_UPLOAD_FAILED]);
            }

            $data['hero_background_image'] = $newHeroPath;
        }

        try {
            Service::create($data);
        } catch (Throwable $e) {
            if ($newHeroPath) {
                Storage::disk('public')->delete($newHeroPath);
            }
            report($e);

            return back()->withInput()->with('error', self::SAVE_FAILED);
        }

        Cache::forget('home_data');

        return redirect()->route('admin.services.index')->with('success', 'Layanan berhasil ditambahkan.');
    }

    public function edit(Service $service): Response
    {
        return Inertia::render('Admin/Services/Form', ['service' => $service]);
    }

    public function update(StoreServiceRequest $request, Service $service): RedirectResponse
    {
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

    public function destroy(Service $service): RedirectResponse
    {
        // Relasi layanan pelanggan memakai cascade di database: menghapus layanan
        // akan ikut menghapus data langganan pelanggan. Tolak sebelum terjadi.
        if ($service->customerServices()->exists() || $service->customerRegistrations()->exists()) {
            return redirect()->route('admin.services.index')
                ->with('error', 'Layanan ini masih terhubung dengan data layanan pelanggan atau pendaftaran. Lepaskan relasinya terlebih dahulu sebelum menghapus.');
        }

        $imagePath = $service->image;
        $heroPath = $service->hero_background_image;

        try {
            DB::transaction(fn () => $service->delete());
        } catch (Throwable $e) {
            report($e);

            return redirect()->route('admin.services.index')
                ->with('error', 'Layanan gagal dihapus. Gambar layanan masih tersimpan; silakan coba lagi.');
        }

        // File hanya dihapus setelah record benar-benar hilang dari database.
        if ($imagePath) {
            Storage::disk('public')->delete($imagePath);
        }
        if ($heroPath) {
            Storage::disk('public')->delete($heroPath);
        }

        Cache::forget('home_data');

        return redirect()->route('admin.services.index')->with('success', 'Layanan berhasil dihapus.');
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

    /**
     * Slug unik dari nama layanan; dipakai saat membuat layanan baru.
     */
    private function uniqueSlug(string $name): string
    {
        $base = Str::slug($name) ?: 'layanan';
        $slug = $base;
        $suffix = 2;

        while (Service::where('slug', $slug)->exists()) {
            $slug = "{$base}-{$suffix}";
            $suffix++;
        }

        return $slug;
    }
}
