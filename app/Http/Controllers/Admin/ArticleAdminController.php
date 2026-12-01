<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreArticleRequest;
use App\Models\Article;
use App\Models\ArticleCategory;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;

class ArticleAdminController extends Controller
{
    public function index(Request $request): Response
    {
        $query = Article::with('category');

        if ($request->filled('q')) {
            $q = $request->input('q');
            $query->where(fn ($b) => $b->where('title', 'like', "%{$q}%")->orWhere('slug', 'like', "%{$q}%"));
        }

        if ($request->filled('category')) {
            $query->where('article_category_id', $request->input('category'));
        }

        $articles = $query->orderByDesc('published_at')->paginate(10)->withQueryString();

        return Inertia::render('Admin/Articles/Index', [
            'articles' => $articles,
            'categories' => ArticleCategory::orderBy('name')->get(),
            'filters' => $request->only(['q', 'category']),
        ]);
    }

    public function create(): Response
    {
        return Inertia::render('Admin/Articles/Form', [
            'article' => null,
            'categories' => ArticleCategory::orderBy('name')->get(),
        ]);
    }

    public function store(StoreArticleRequest $request): RedirectResponse
    {
        $data = $request->validated();
        $data['is_published'] = $request->boolean('is_published');

        if ($request->hasFile('image')) {
            $data['image'] = $request->file('image')->store('articles', 'public');
        }

        Article::create($data);
        Cache::forget('home_data');
        return redirect()->route('admin.articles.index')->with('success', 'Artikel berhasil ditambahkan.');
    }

    public function edit(Article $article): Response
    {
        return Inertia::render('Admin/Articles/Form', [
            'article' => $article,
            'categories' => ArticleCategory::orderBy('name')->get(),
        ]);
    }

    public function update(StoreArticleRequest $request, Article $article): RedirectResponse
    {
        $data = $request->validated();
        $data['is_published'] = $request->boolean('is_published');

        // Urutan aman: simpan gambar baru dulu, baru ubah database, dan hapus
        // gambar lama paling akhir. Bila penyimpanan gagal, artikel tetap
        // memakai gambar lama dan tidak ada data yang berubah.
        $newImage = null;
        if ($request->hasFile('image')) {
            $newImage = $request->file('image')->store('articles', 'public');

            if (! $newImage) {
                return back()->withErrors([
                    'image' => 'Gambar baru gagal disimpan. Gambar lama artikel tetap dipertahankan.',
                ]);
            }
        }

        $oldImage = $article->image;
        $removeImage = $request->boolean('remove_image');

        if ($newImage) {
            $data['image'] = $newImage;
        } elseif ($removeImage) {
            $data['image'] = null;
        } else {
            unset($data['image']);
        }

        unset($data['remove_image']);

        $article->update($data);

        $currentImage = array_key_exists('image', $data) ? $data['image'] : $oldImage;

        if ($oldImage && $oldImage !== $currentImage) {
            $this->deleteImageIfUnused($oldImage, $article->id);
        }

        Cache::forget('home_data');
        return redirect()->route('admin.articles.index')->with('success', 'Artikel berhasil diperbarui.');
    }

    public function destroy(Article $article): RedirectResponse
    {
        if ($article->image) {
            $this->deleteImageIfUnused($article->image, $article->id);
        }
        $article->delete();
        Cache::forget('home_data');
        return redirect()->route('admin.articles.index')->with('success', 'Artikel berhasil dihapus.');
    }

    /** File gambar dibiarkan bila artikel lain masih memakainya. */
    private function deleteImageIfUnused(string $path, int $ignoreArticleId): void
    {
        $usedElsewhere = Article::where('image', $path)
            ->whereKeyNot($ignoreArticleId)
            ->exists();

        if (! $usedElsewhere) {
            Storage::disk('public')->delete($path);
        }
    }
}
