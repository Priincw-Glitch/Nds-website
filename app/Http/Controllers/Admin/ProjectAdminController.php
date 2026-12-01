<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreProjectRequest;
use App\Models\Project;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Throwable;
use Inertia\Inertia;
use Inertia\Response;

class ProjectAdminController extends Controller
{
    public function index(Request $request): Response
    {
        $query = Project::query();

        if ($request->filled('q')) {
            $query->where('title', 'like', '%' . $request->input('q') . '%');
        }

        $projects = $query->orderBy('sort_order')->paginate(10)->withQueryString();

        return Inertia::render('Admin/Projects/Index', [
            'projects' => $projects,
            'filters' => $request->only(['q']),
        ]);
    }

    public function create(): Response
    {
        return Inertia::render('Admin/Projects/Form', ['project' => null]);
    }

    public function store(StoreProjectRequest $request): RedirectResponse
    {
        $data = $request->validated();
        $data['is_published'] = $request->boolean('is_published');

        if ($request->hasFile('thumbnail')) {
            $data['thumbnail'] = $this->storeThumbnail($request);
        }

        Project::create($data);
        $this->forgetHomeCache();
        return redirect()->route('admin.projects.index')->with('success', 'Proyek berhasil ditambahkan.');
    }

    public function edit(Project $project): Response
    {
        return Inertia::render('Admin/Projects/Form', ['project' => $project]);
    }

    public function update(StoreProjectRequest $request, Project $project): RedirectResponse
    {
        $data = $request->validated();
        $data['is_published'] = $request->boolean('is_published');

        $oldThumbnail = $project->thumbnail;
        $newThumbnail = null;

        if ($request->hasFile('thumbnail')) {
            // Simpan berkas baru lebih dulu supaya thumbnail lama tetap utuh bila unggahan gagal.
            $newThumbnail = $this->storeThumbnail($request);
            $data['thumbnail'] = $newThumbnail;
        }

        try {
            $project->update($data);
        } catch (Throwable $e) {
            if ($newThumbnail) Storage::disk('public')->delete($newThumbnail);
            throw $e;
        }

        if ($newThumbnail && $oldThumbnail) {
            Storage::disk('public')->delete($oldThumbnail);
        }

        $this->forgetHomeCache();
        return redirect()->route('admin.projects.index')->with('success', 'Proyek berhasil diperbarui.');
    }

    public function destroy(Project $project): RedirectResponse
    {
        // Baris dihapus lebih dulu supaya kegagalan menghapus berkas tidak
        // meninggalkan proyek tanpa foto. Berkas baru dibuang setelah baris
        // benar-benar terhapus.
        $thumbnail = $project->thumbnail;
        $project->delete();

        if ($thumbnail) {
            try {
                Storage::disk('public')->delete($thumbnail);
            } catch (Throwable $e) {
                Log::warning('Gagal menghapus thumbnail proyek', ['error' => $e->getMessage()]);
            }
        }

        $this->forgetHomeCache();
        return redirect()->route('admin.projects.index')->with('success', 'Proyek berhasil dihapus.');
    }

    private function storeThumbnail(StoreProjectRequest $request): string
    {
        try {
            $path = Storage::disk('public')->putFile('projects', $request->file('thumbnail'));
        } catch (Throwable $e) {
            Log::error('Gagal menyimpan thumbnail proyek', ['error' => $e->getMessage()]);
            $path = false;
        }

        if (!is_string($path) || $path === '') {
            throw ValidationException::withMessages([
                'thumbnail' => 'Foto proyek gagal disimpan. Periksa ruang penyimpanan server lalu coba lagi.',
            ]);
        }

        return $path;
    }

    private function forgetHomeCache(): void
    {
        try {
            Cache::forget('home_data');
        } catch (Throwable $e) {
            // Cache yang gagal dibersihkan tidak boleh membatalkan perubahan yang sudah tersimpan.
            Log::warning('Gagal menghapus cache home_data', ['error' => $e->getMessage()]);
        }
    }
}
