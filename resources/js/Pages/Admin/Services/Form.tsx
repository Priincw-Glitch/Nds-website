import { Head, Link, useForm } from "@inertiajs/react";
import { route } from "ziggy-js";
import { ArrowLeft, Save, ExternalLink, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import AdminLayout from "@/Layouts/AdminLayout";
import { useImageCrop } from "@/hooks/useImageCrop";
import { storageUrl } from "@/utils/assets";
import type { ServiceItem } from "@/types";

interface Props {
    service: ServiceItem;
}

export default function ServiceForm({ service }: Props) {
    const [heroBgFailed, setHeroBgFailed] = useState(false);
    const [removeHeroBackground, setRemoveHeroBackground] = useState(false);

    const { data, setData, post, transform, processing, errors } = useForm({
        name: service.name || "",
        short_description: service.short_description || "",
        is_published: service.is_published ?? true,
        sort_order: service.sort_order ?? 0,
        image: null as File | null,
        hero_background_image: null as File | null,
        remove_hero_background: "0",
    });

    const imageCrop = useImageCrop({
        aspect: 16 / 10,
        maxDimension: 1600,
        maxBytes: 2 * 1024 * 1024,
        title: "Atur Thumbnail Layanan",
        description:
            "Thumbnail layanan tampil dengan rasio 16:10 di kartu layanan dan galeri beranda. Atur sendiri area, ukuran, dan posisi potongan foto.",
        onApply: (file) => setData("image", file),
    });

    const heroCrop = useImageCrop({
        aspect: 16 / 9,
        maxDimension: 1920,
        maxBytes: 4 * 1024 * 1024,
        title: "Atur Background Hero Layanan",
        description:
            "Background hero tampil selebar layar dengan rasio 16:9. Atur sendiri area, ukuran, dan posisi potongan gambar.",
        onApply: (file) => {
            setHeroBgFailed(false);
            setRemoveHeroBackground(false);
            setData("hero_background_image", file);
            setData("remove_hero_background", "0");
        },
    });

    const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        imageCrop.select(e.target.files?.[0]);
        e.target.value = "";
    };

    const handleHeroBgChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        heroCrop.select(e.target.files?.[0]);
        e.target.value = "";
    };

    const handleHeroBgRemove = () => {
        if (!window.confirm("Hapus background hero layanan ini? Halaman detail akan memakai warna navy polos.")) {
            return;
        }
        heroCrop.reset();
        setRemoveHeroBackground(true);
        setHeroBgFailed(false);
        setData("hero_background_image", null);
        setData("remove_hero_background", "1");
    };

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        transform((payload) => ({ ...payload, _method: "put" }));
        post(route("admin.services.update", service.id), { forceFormData: true });
    };

    const currentImage = service.image ? storageUrl(service.image) : null;
    const shownImage = imageCrop.previewUrl ?? currentImage;
    const currentHeroBg = service.hero_background_image ? storageUrl(service.hero_background_image) : null;
    const shownHeroBg = heroBgFailed
        ? null
        : heroCrop.previewUrl ?? (removeHeroBackground ? null : currentHeroBg);
    const heroBgMissingText = heroBgFailed
        ? "Background tersimpan tidak dapat dimuat. Unggah ulang untuk menggantinya."
        : "Belum ada background. Hero halaman layanan akan menggunakan warna navy polos.";

    return (
        <AdminLayout title="Edit Layanan">
            <Head title="Edit Layanan | NDS Admin" />

            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <Link
                    href={route("admin.services.index")}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-tech-blue hover:underline"
                >
                    <ArrowLeft className="h-4 w-4" />
                    <span>Kembali ke Daftar Layanan</span>
                </Link>
                {service.is_published && (
                    <a
                        href={route("services.show", service.slug)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-body-text hover:text-navy"
                    >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Lihat halaman publik</span>
                    </a>
                )}
            </div>

            <form onSubmit={submit} className="max-w-3xl space-y-5">
                <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                    <h1 className="text-lg font-bold text-navy">Informasi Layanan</h1>
                    <p className="mt-1 text-xs leading-relaxed text-body-text">
                        Isi data dasar layanan. Isi halaman detail (hero, fitur, alur kerja, FAQ) dikelola
                        developer dan tidak berubah dari form ini.
                    </p>

                    <div className="mt-6 grid gap-5 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                            <label htmlFor="service-name" className="label">
                                Nama Layanan <span className="text-danger-fg">*</span>
                            </label>
                            <input
                                id="service-name"
                                value={data.name}
                                onChange={(e) => setData("name", e.target.value)}
                                className="input"
                                required
                                aria-invalid={!!errors.name}
                                aria-describedby={errors.name ? "service-name-error" : undefined}
                            />
                            {errors.name ? (
                                <p id="service-name-error" className="form-error">
                                    {errors.name}
                                </p>
                            ) : (
                                <p className="form-hint">Alamat halaman: /services/{service.slug}</p>
                            )}
                        </div>

                        <div className="sm:col-span-2">
                            <label htmlFor="service-description" className="label">
                                Deskripsi Singkat
                            </label>
                            <textarea
                                id="service-description"
                                value={data.short_description}
                                onChange={(e) => setData("short_description", e.target.value)}
                                className="input"
                                rows={3}
                                maxLength={1000}
                                placeholder="Satu sampai dua kalimat yang tampil di kartu layanan."
                                aria-invalid={!!errors.short_description}
                            />
                            {errors.short_description ? (
                                <p className="form-error">{errors.short_description}</p>
                            ) : (
                                <p className="form-hint">Maksimal 1000 karakter.</p>
                            )}
                        </div>

                        <div className="sm:col-span-2">
                            <label htmlFor="service-image" className="label">
                                Thumbnail
                            </label>
                            {shownImage && (
                                <div className="mb-3">
                                    <img
                                        src={shownImage}
                                        alt={imageCrop.previewUrl ? "Pratinjau gambar baru" : `Thumbnail ${service.name}`}
                                        className="h-28 w-full max-w-xs rounded-xl border border-border-soft object-cover"
                                    />
                                    {imageCrop.previewUrl && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                imageCrop.reset();
                                                setData("image", null);
                                            }}
                                            className="mt-1 text-xs font-semibold text-tech-blue hover:underline"
                                        >
                                            Batalkan gambar baru
                                        </button>
                                    )}
                                </div>
                            )}
                            <input
                                id="service-image"
                                type="file"
                                accept="image/jpeg,image/jpg,image/png,image/webp"
                                onChange={handleImageChange}
                                className="input text-xs"
                                aria-describedby="service-image-hint"
                            />
                            <p id="service-image-hint" className="form-hint">
                                JPG, PNG, atau WebP, maksimal 2MB.
                                {currentImage ? " Unggah gambar baru untuk menggantinya." : ""}
                            </p>
                            {(imageCrop.error || errors.image) && (
                                <p className="form-error">{imageCrop.error || errors.image}</p>
                            )}
                            {imageCrop.dialog}
                        </div>

                        <div>
                            <label htmlFor="service-order" className="label">
                                Urutan Tampil
                            </label>
                            <input
                                id="service-order"
                                type="number"
                                min={0}
                                value={data.sort_order}
                                onChange={(e) => setData("sort_order", Number(e.target.value))}
                                className="input"
                                aria-invalid={!!errors.sort_order}
                            />
                            {errors.sort_order ? (
                                <p className="form-error">{errors.sort_order}</p>
                            ) : (
                                <p className="form-hint">Angka kecil tampil lebih dulu.</p>
                            )}
                        </div>

                        <div>
                            <span className="label">Status</span>
                            <div className="flex flex-col gap-2 pt-1">
                                <label className="flex cursor-pointer items-center gap-2.5 py-2.5 text-sm text-navy">
                                    <input
                                        type="checkbox"
                                        checked={data.is_published}
                                        onChange={(e) => setData("is_published", e.target.checked)}
                                        className="h-4 w-4 rounded text-tech-blue focus:ring-primary"
                                    />
                                    <span>Tampilkan di website publik</span>
                                </label>
                                <p className="text-xs text-body-text">
                                    Jika dimatikan, layanan hilang dari daftar layanan, dropdown navbar, dan
                                    halaman detailnya tidak dapat dibuka.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                    <h2 className="text-lg font-bold text-navy">Background Hero</h2>
                    <p className="mt-1 text-xs leading-relaxed text-body-text">
                        Latar belakang hero halaman detail layanan ini. Berbeda dari thumbnail layanan
                        dan gambar pada section konten — perubahan di sini tidak menyentuh keduanya.
                    </p>

                    <div className="mt-6">
                        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border-soft bg-navy">
                            {shownHeroBg ? (
                                <img
                                    src={shownHeroBg}
                                    alt={heroCrop.previewUrl ? "Pratinjau background baru" : `Background hero ${service.name}`}
                                    className="h-full w-full object-cover"
                                    onError={() => setHeroBgFailed(true)}
                                />
                            ) : (
                                <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center">
                                    <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 text-electric-light/70">
                                        <Upload className="h-5 w-5" aria-hidden="true" />
                                    </span>
                                    <span className="text-xs font-semibold text-white/70">
                                        {heroBgMissingText}
                                    </span>
                                </div>
                            )}
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-3">
                            <input
                                id="service-hero-background"
                                type="file"
                                accept="image/jpeg,image/jpg,image/png,image/webp"
                                onChange={handleHeroBgChange}
                                className="hidden"
                            />
                            <label
                                htmlFor="service-hero-background"
                                className="btn-secondary inline-flex cursor-pointer items-center gap-1.5 py-2 text-xs"
                            >
                                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{shownHeroBg ? "Ganti Background" : "Unggah Background"}</span>
                            </label>
                            {(currentHeroBg || heroCrop.previewUrl) && !removeHeroBackground && (
                                <button
                                    type="button"
                                    onClick={handleHeroBgRemove}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft px-3 py-2 text-xs font-semibold text-crimson-dark transition-colors hover:bg-crimson/5"
                                >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Hapus Background</span>
                                </button>
                            )}
                            {heroCrop.previewUrl && !removeHeroBackground && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        heroCrop.reset();
                                        setData("hero_background_image", null);
                                    }}
                                    className="text-xs font-semibold text-tech-blue hover:underline"
                                >
                                    Batalkan background baru
                                </button>
                            )}
                        </div>

                        <p className="form-hint mt-3">
                            Format: <span className="font-semibold text-navy">JPG, JPEG, PNG, WEBP</span>. Maksimal ukuran:
                            <span className="font-semibold text-navy"> 4 MB</span>. Rekomendasi resolusi:
                            <span className="font-semibold text-navy"> 1920 × 1080 px</span>.
                        </p>
                        {(heroCrop.error || errors.hero_background_image) && (
                            <p className="form-error">{heroCrop.error || errors.hero_background_image}</p>
                        )}
                        {heroCrop.dialog}
                        {removeHeroBackground && (
                            <p className="form-hint text-crimson-dark">
                                Background akan dihapus saat perubahan disimpan.
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-3">
                    <button type="submit" disabled={processing} className="btn-primary py-2.5">
                        <Save className="h-4 w-4" aria-hidden="true" />
                        <span>{processing ? "Menyimpan..." : "Simpan Perubahan"}</span>
                    </button>
                    <Link href={route("admin.services.index")} className="btn-secondary py-2.5">
                        Batal
                    </Link>
                </div>
            </form>
        </AdminLayout>
    );
}
