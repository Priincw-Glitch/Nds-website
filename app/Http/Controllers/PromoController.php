<?php

namespace App\Http\Controllers;

use App\Models\Promo;
use App\Models\PromoCategory;
use App\Models\ServiceCategory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class PromoController extends Controller
{
    public function index(Request $request): Response
    {
        return Inertia::render('Promo', $this->catalog($request));
    }

    /**
     * Detail satu promo aktif berdasarkan slug. Halaman katalog yang sama
     * dirender dengan prop `promo`, sehingga modal detail terbuka untuk promo
     * yang diklik dan URL-nya bisa dibuka atau dibagikan langsung.
     */
    public function show(Request $request, string $slug): Response
    {
        // Promo non-aktif / berakhir tidak tayang publik, termasuk lewat URL langsung.
        $promo = Promo::active()
            ->with('category')
            ->where('slug', $slug)
            ->firstOrFail();

        return Inertia::render('Promo', $this->catalog($request) + [
            'promo' => $promo,
        ]);
    }

    /**
     * Data katalog promo (daftar + kategori + filter) yang dipakai index maupun show.
     * Mengelompokkan promo ke dalam seksi kategori layanan (section-based categorized catalog).
     */
    private function catalog(Request $request): array
    {
        // 1. Ambil kategori promo (atau fallback service_categories jika belum ada kategori promo)
        $promoCategories = PromoCategory::orderBy('sort_order', 'asc')
            ->orderBy('name', 'asc')
            ->get();

        $usePromoCategories = $promoCategories->isNotEmpty();
        $categories = $usePromoCategories
            ? $promoCategories
            : ServiceCategory::orderBy('sort_order', 'asc')->orderBy('name', 'asc')->get();

        // 2. Query promo aktif
        $promoQuery = Promo::active()->with(['category', 'promoCategory', 'serviceCategory']);

        if ($request->filled('q')) {
            $q = trim($request->input('q'));
            $promoQuery->where(function ($builder) use ($q) {
                $builder->where('title', 'like', "%{$q}%")
                    ->orWhere('description', 'like', "%{$q}%");
            });
        }

        $allPromos = $promoQuery->orderBy('sort_order', 'asc')
            ->orderByDesc('start_date')
            ->get();

        // 3. Kelompokkan promo aktif ke dalam section per kategori
        $sections = [];
        $eligibleCategories = [];

        foreach ($categories as $cat) {
            $catPromos = $allPromos->filter(function ($p) use ($cat, $usePromoCategories) {
                if ($usePromoCategories) {
                    if ($p->promo_category_id) {
                        return $p->promo_category_id === $cat->id;
                    }
                    return $p->service_category_id === $cat->id || ($p->serviceCategory?->slug === $cat->slug);
                }

                return $p->service_category_id === $cat->id;
            })->values();

            if ($catPromos->isNotEmpty()) {
                $eligibleCategories[] = [
                    'id' => $cat->id,
                    'name' => $cat->name,
                    'slug' => $cat->slug,
                    'promos_count' => $catPromos->count(),
                ];

                $sections[] = [
                    'id' => $cat->id,
                    'name' => $cat->name,
                    'slug' => $cat->slug,
                    'description' => $cat->description,
                    'promos' => $catPromos,
                    'promos_count' => $catPromos->count(),
                ];
            }
        }

        // 4. Promo tanpa kategori dikelompokkan ke "Penawaran Lainnya"
        $uncategorized = $allPromos->filter(function ($p) use ($usePromoCategories) {
            if ($usePromoCategories) {
                return is_null($p->promo_category_id) && is_null($p->service_category_id);
            }
            return is_null($p->service_category_id);
        })->values();
        if ($uncategorized->isNotEmpty()) {
            $eligibleCategories[] = [
                'id' => 0,
                'name' => 'Lainnya',
                'slug' => 'lainnya',
                'promos_count' => $uncategorized->count(),
            ];

            $sections[] = [
                'id' => 0,
                'name' => 'Penawaran Lainnya',
                'slug' => 'lainnya',
                'description' => 'Penawaran dan paket spesial lainnya dari Nusantara Digital Solution.',
                'promos' => $uncategorized,
                'promos_count' => $uncategorized->count(),
            ];
        }

        // 5. Query flat paginasi dipertahankan untuk kompatibilitas
        $flatQuery = Promo::active()->with('category');
        if ($request->filled('q')) {
            $q = trim($request->input('q'));
            $flatQuery->where(function ($b) use ($q) {
                $b->where('title', 'like', "%{$q}%")
                    ->orWhere('description', 'like', "%{$q}%");
            });
        }
        if ($request->filled('category')) {
            $cat = $request->input('category');
            if ($cat === 'lainnya') {
                $flatQuery->where(function ($b) {
                    $b->whereNull('promo_category_id')->whereNull('service_category_id');
                });
            } elseif ($cat === 'promo-terbatas' || $cat === 'terbatas') {
                $flatQuery->whereNotNull('end_date');
            } else {
                $flatQuery->where(function ($b) use ($cat) {
                    $b->whereHas('promoCategory', fn ($q) => $q->where('slug', $cat))
                        ->orWhereHas('category', fn ($q) => $q->where('slug', $cat))
                        ->orWhereHas('serviceCategory', fn ($q) => $q->where('slug', $cat));
                });
            }
        }
        $promosPaginated = $flatQuery->orderBy('sort_order', 'asc')
            ->orderByDesc('start_date')
            ->paginate(12)
            ->withQueryString();

        return [
            'promos' => $promosPaginated,
            'categorySections' => $sections,
            'categories' => $eligibleCategories,
            'filters' => $request->only(['category', 'q']),
        ];
    }

    /**
     * Satu promo aktif untuk popup otomatis di situs publik. Promo unggulan
     * didahulukan, lalu urutan tampil. Hasil null berarti tidak ada promo yang
     * sedang berlaku, sehingga popup tidak ditampilkan.
     */
    public function popup(): JsonResponse
    {
        // Tanpa cache: permintaan ini hanya sekali per sesi kunjungan, dan
        // perubahan promo di Admin Panel harus langsung terlihat.
        $promo = Promo::active()
            ->with('category:id,name,slug')
            ->orderByDesc('is_featured')
            ->orderBy('sort_order', 'asc')
            ->orderByDesc('start_date')
            ->first([
                'id', 'title', 'slug', 'description', 'image', 'service_category_id',
                'discount_type', 'original_price', 'discount_percentage',
                'discount_amount', 'final_price', 'start_date', 'end_date',
                'cta_text', 'cta_url', 'is_featured', 'sort_order',
            ]);

        return response()->json(['promo' => $promo]);
    }
}
