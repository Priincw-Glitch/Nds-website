<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\PromoCategory;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class PromoCategoryAdminController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'slug' => ['nullable', 'string', 'max:255', 'unique:promo_categories,slug'],
            'description' => ['nullable', 'string', 'max:1000'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
        ], [
            'name.required' => 'Nama kategori promo wajib diisi.',
            'name.max' => 'Nama kategori promo maksimal 255 karakter.',
            'slug.unique' => 'Slug kategori sudah digunakan, silakan gunakan slug lain.',
            'sort_order.integer' => 'Urutan harus berupa angka bulat positif.',
        ]);

        $slug = !empty($validated['slug'])
            ? Str::slug($validated['slug'])
            : $this->uniqueSlug($validated['name']);

        $sortOrder = isset($validated['sort_order']) && $validated['sort_order'] !== ''
            ? (int) $validated['sort_order']
            : ((int) PromoCategory::max('sort_order') + 1);

        $category = PromoCategory::create([
            'name' => trim($validated['name']),
            'slug' => $slug,
            'description' => $validated['description'] ?? null,
            'sort_order' => $sortOrder,
        ]);

        ActivityLog::log('promo_category_created', "Admin membuat kategori promo: {$category->name}", $category);
        Cache::forget('home_data');

        return back()->with('success', "Kategori '{$category->name}' berhasil ditambahkan.");
    }

    public function update(Request $request, PromoCategory $category): RedirectResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'slug' => [
                'nullable',
                'string',
                'max:255',
                Rule::unique('promo_categories', 'slug')->ignore($category->id),
            ],
            'description' => ['nullable', 'string', 'max:1000'],
            'sort_order' => ['nullable', 'integer', 'min:0'],
        ], [
            'name.required' => 'Nama kategori promo wajib diisi.',
            'name.max' => 'Nama kategori promo maksimal 255 karakter.',
            'slug.unique' => 'Slug kategori sudah digunakan, silakan gunakan slug lain.',
            'sort_order.integer' => 'Urutan harus berupa angka bulat positif.',
        ]);

        $slug = !empty($validated['slug'])
            ? Str::slug($validated['slug'])
            : $category->slug;

        $sortOrder = isset($validated['sort_order']) && $validated['sort_order'] !== ''
            ? (int) $validated['sort_order']
            : $category->sort_order;

        $oldName = $category->name;
        $category->update([
            'name' => trim($validated['name']),
            'slug' => $slug,
            'description' => $validated['description'] ?? null,
            'sort_order' => $sortOrder,
        ]);

        ActivityLog::log('promo_category_updated', "Admin memperbarui kategori promo: {$oldName} -> {$category->name}", $category);
        Cache::forget('home_data');

        return back()->with('success', "Kategori '{$category->name}' berhasil diperbarui.");
    }

    public function destroy(PromoCategory $category): RedirectResponse
    {
        $promosCount = $category->promos()->count();

        if ($promosCount > 0) {
            return back()->with(
                'error',
                "Kategori '{$category->name}' tidak dapat dihapus karena masih digunakan oleh {$promosCount} promo. Pindahkan atau hapus promo terkait terlebih dahulu."
            );
        }

        $name = $category->name;
        $category->delete();

        ActivityLog::log('promo_category_deleted', "Admin menghapus kategori promo: {$name}");
        Cache::forget('home_data');

        return back()->with('success', "Kategori '{$name}' berhasil dihapus.");
    }

    private function uniqueSlug(string $name, ?int $ignoreId = null): string
    {
        $base = Str::slug($name) ?: 'kategori';
        $slug = $base;
        $suffix = 2;

        while (PromoCategory::where('slug', $slug)->when($ignoreId, fn ($q) => $q->where('id', '!=', $ignoreId))->exists()) {
            $slug = "{$base}-{$suffix}";
            $suffix++;
        }

        return $slug;
    }
}
