import { Head, useForm } from "@inertiajs/react";
import { route } from "ziggy-js";
import { logoUrl, assetUrl } from "@/utils/assets";
import { useState } from "react";
import {
    Settings,
    Image as ImageIcon,
    Save,
    Building,
    Upload,
    Home,
    Phone,
    Share2,
    Search,
    Eye,
    MessageSquare,
    CheckCircle2,
    Monitor,
    Smartphone,
    RotateCcw,
} from "lucide-react";
import AdminLayout from "@/Layouts/AdminLayout";
import { useImageCrop } from "@/hooks/useImageCrop";
import { Navbar } from "@/Components/Navbar";

interface Props {
    fields: Record<string, { label: string; type: string; group?: string }>;
    values: Record<string, string>;
    activeTab?: string;
}

export default function SettingsEdit({ fields, values, activeTab = "company" }: Props) {
    const [currentTab, setCurrentTab] = useState<string>(activeTab);
    // Status gulir pratinjau navbar. Default menampilkan kondisi sebelum scroll.
    const [previewScrolled, setPreviewScrolled] = useState(false);

    const { data, setData, post, processing, errors, reset } = useForm<Record<string, string | File | null>>({
        ...values,
        logo: null,
        hero_image: null,
        _method: "put",
        _tab: currentTab,
    });

    const logoCrop = useImageCrop({
        maxDimension: 1024,
        maxBytes: 2 * 1024 * 1024,
        title: "Atur Logo Website",
        description:
            "Atur sendiri area dan ukuran potongan logo. Bingkai awal mengikuti rasio asli agar bentuknya tidak terpotong.",
        onApply: (file) => setData("logo", file),
    });

    const heroCrop = useImageCrop({
        aspect: 16 / 9,
        maxDimension: 1920,
        maxBytes: 4 * 1024 * 1024,
        title: "Atur Gambar Latar Hero",
        description:
            "Gambar latar hero tampil selebar layar dengan rasio 16:9. Atur sendiri area, ukuran, dan posisi potongan gambar.",
        onApply: (file) => setData("hero_image", file),
    });

    const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        logoCrop.select(e.target.files?.[0]);
        e.target.value = "";
    };

    const handleHeroImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        heroCrop.select(e.target.files?.[0]);
        e.target.value = "";
    };

    const handleTabChange = (tabId: string) => {
        setCurrentTab(tabId);
        setData("_tab", tabId);
    };

    // Batalkan seluruh perubahan yang belum disimpan: form kembali ke nilai
    // terakhir yang tersimpan dan pratinjau logo baru ikut dilepas.
    const cancelChanges = () => {
        reset();
        logoCrop.reset();
        heroCrop.reset();
        setData("_tab", currentTab);
    };

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        post(route("admin.settings.update"), {
            preserveScroll: true,
            forceFormData: true,
            onSuccess: () => {
                logoCrop.reset();
                heroCrop.reset();
            },
        });
    };

    const tabs = [
        { id: "company", label: "Profil Perusahaan", icon: Building },
        { id: "homepage", label: "Konten Beranda", icon: Home },
        { id: "contact", label: "Kontak & Alamat", icon: Phone },
        { id: "social", label: "Media Sosial", icon: Share2 },
        { id: "seo", label: "SEO Default", icon: Search },
        { id: "integration", label: "Integrasi", icon: MessageSquare },
    ];

    // Ukuran logo punya kontrol slider sendiri di kartu logo, bukan input teks biasa.
    const companyFields = Object.entries(fields).filter(
        ([key, m]) => m.group === "company" && !key.startsWith("navbar_")
    );
    const logoHeight = Number(data.navbar_logo_height) || 40;
    const mobileLogoHeight = Number(data.navbar_logo_height_mobile) || 32;
    const previewLogoSrc = logoCrop.previewUrl || logoUrl(values.logo_path);
    // Atribut inert belum ada di tipe React 18 yang dipakai proyek ini.
    const inertPreview = { inert: "" } as unknown as React.HTMLAttributes<HTMLDivElement>;
    const logoSizeFields = [
        {
            key: "navbar_logo_height",
            label: "Tinggi logo — desktop",
            hint: "Navbar desktop setinggi 64px, jadi logo tetap proporsional di kisaran 20–48px.",
            value: logoHeight,
            min: 20,
            max: 48,
        },
        {
            key: "navbar_logo_height_mobile",
            label: "Tinggi logo — mobile",
            hint: "Berlaku di navbar dan header drawer mobile, dengan batas yang sama seperti validasi server (20–48px).",
            value: mobileLogoHeight,
            min: 20,
            max: 48,
        },
    ] as const;
    const homepageFields = Object.entries(fields).filter(([_, m]) => m.group === "homepage" && m.type !== "checkbox");
    const homepageCheckboxes = Object.entries(fields).filter(([_, m]) => m.group === "homepage" && m.type === "checkbox");
    const contactFields = Object.entries(fields).filter(([_, m]) => m.group === "contact");
    const socialFields = Object.entries(fields).filter(([_, m]) => m.group === "social");
    const seoFields = Object.entries(fields).filter(([_, m]) => m.group === "seo");
    const integrationFields = Object.entries(fields).filter(([_, m]) => m.group === "integration");

    // Pratinjau URL embed Tawk.to dari ID yang diisi admin.
    const tawkPropertyId = ((data.tawk_property_id as string) || "").trim();
    const tawkWidgetId = ((data.tawk_widget_id as string) || "").trim();
    const tawkPreviewUrl =
        tawkPropertyId && tawkWidgetId
            ? `https://embed.tawk.to/${tawkPropertyId}/${tawkWidgetId}`
            : "";

    return (
        <AdminLayout title="Pengaturan Situs">
            <Head title="Pengaturan Situs | NDS Admin" />

            {/* Header */}
            <div className="mb-6">
                <h1 className="text-xl font-bold text-navy sm:text-2xl">Pengaturan Website & Integrasi Konten</h1>
                <p className="mt-1 text-xs text-body-text">
                    Kelola profil korporat, konten beranda dinamis, visibilitas section, kontak resmi, dan metadata SEO.
                </p>
            </div>

            {/* Navigation Tabs */}
            <div className="mb-6 flex flex-wrap gap-2 border-b border-border-soft pb-3">
                {tabs.map((tab) => {
                    const active = currentTab === tab.id;
                    const Icon = tab.icon;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => handleTabChange(tab.id)}
                            className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-all ${
                                active
                                    ? "bg-navy text-white shadow-xs"
                                    : "bg-white text-body-text border border-border-soft hover:bg-navy/5 hover:text-navy"
                            }`}
                        >
                            <Icon className={`h-4 w-4 ${active ? "text-electric-light" : "text-body-text/70"}`} />
                            <span>{tab.label}</span>
                        </button>
                    );
                })}
            </div>

            <form onSubmit={submit} className="max-w-4xl space-y-6">
                {/* 1. TAB: PROFIL PERUSAHAAN */}
                {currentTab === "company" && (
                    <div className="space-y-6">
                        {/* Logo Upload Card */}
                        <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                            <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                                <ImageIcon className="h-4 w-4 text-tech-blue" />
                                <h2 className="text-sm font-bold text-navy">Logo Resmi Website</h2>
                            </div>

                            <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                                <div className="flex h-24 w-40 items-center justify-center rounded-xl border border-dashed border-border-strong bg-light-gray p-3">
                                    <img
                                        src={logoCrop.previewUrl || logoUrl(values.logo_path)}
                                        alt="Logo Preview"
                                        className="max-h-full max-w-full object-contain"
                                    />
                                </div>

                                <div className="flex-1 space-y-2">
                                    <p className="text-xs text-body-text">
                                        Format file yang diterima: <span className="font-semibold text-navy">PNG, JPG, JPEG, WEBP</span> (maks. 2MB). Disarankan menggunakan file berlatar transparan.
                                    </p>
                                    <div>
                                        <input
                                            type="file"
                                            id="logo"
                                            accept="image/png,image/jpeg,image/jpg,image/webp"
                                            onChange={handleLogoChange}
                                            className="hidden"
                                        />
                                        <label
                                            htmlFor="logo"
                                            className="btn-secondary inline-flex items-center gap-1.5 cursor-pointer py-2 text-xs"
                                        >
                                            <Upload className="h-3.5 w-3.5" />
                                            <span>Unggah Logo Baru</span>
                                        </label>
                                        {logoCrop.previewUrl && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    logoCrop.reset();
                                                    setData("logo", null);
                                                }}
                                                className="ml-2 text-xs font-semibold text-tech-blue hover:underline"
                                            >
                                                Batalkan logo baru
                                            </button>
                                        )}
                                        {logoCrop.error && <p className="form-error mt-2">{logoCrop.error}</p>}
                                        {errors.logo && <p className="form-error mt-2">{errors.logo}</p>}
                                        {logoCrop.dialog}
                                    </div>
                                </div>
                            </div>

                            {/* Ukuran logo navbar: satu sumber untuk navbar publik dan pratinjau. */}
                            <div className="mt-6 grid gap-5 border-t border-border-soft pt-5 sm:grid-cols-2">
                                {logoSizeFields.map((field) => (
                                    <div key={field.key}>
                                        <div className="flex items-baseline justify-between gap-3">
                                            <label
                                                htmlFor={field.key}
                                                className="text-xs font-semibold text-navy"
                                            >
                                                {field.label}
                                            </label>
                                            <span className="text-xs font-semibold tabular-nums text-tech-blue">
                                                {field.value}px
                                            </span>
                                        </div>
                                        <input
                                            id={field.key}
                                            type="range"
                                            min={field.min}
                                            max={field.max}
                                            step={1}
                                            value={field.value}
                                            onChange={(e) =>
                                                setData(field.key, e.target.value)
                                            }
                                            className="mt-2 h-1.5 w-full cursor-pointer accent-tech-blue"
                                        />
                                        <p className="mt-2 text-[11px] leading-relaxed text-body-text">
                                            {field.hint}
                                        </p>
                                        {errors[field.key] && (
                                            <p className="form-error">{errors[field.key]}</p>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Pratinjau navbar memakai komponen Navbar yang sama dengan
                            situs publik, diumpani nilai form yang belum disimpan. */}
                        <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-soft pb-4 mb-5">
                                <div className="flex items-center gap-2">
                                    <Eye className="h-4 w-4 text-tech-blue" />
                                    <h2 className="text-sm font-bold text-navy">Pratinjau Navbar Langsung</h2>
                                </div>
                                <div className="flex gap-1 rounded-lg border border-border-soft bg-light-gray p-1">
                                    {[
                                        { scrolled: false, label: "Sebelum scroll" },
                                        { scrolled: true, label: "Setelah scroll" },
                                    ].map((option) => (
                                        <button
                                            key={option.label}
                                            type="button"
                                            onClick={() => setPreviewScrolled(option.scrolled)}
                                            aria-pressed={previewScrolled === option.scrolled}
                                            className={`rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                                                previewScrolled === option.scrolled
                                                    ? "bg-white text-navy shadow-xs"
                                                    : "text-body-text hover:text-navy"
                                            }`}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <p className="mb-5 text-xs leading-relaxed text-body-text">
                                Pratinjau belum diterapkan ke website publik. Perubahan tampil di sana
                                setelah Anda menekan Simpan, dan tombol Batalkan Perubahan
                                mengembalikan ke pengaturan tersimpan.
                            </p>

                            <div className="space-y-5">
                                <div>
                                    <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-body-text">
                                        <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                                        Desktop
                                    </p>
                                    <div className="overflow-x-auto rounded-xl border border-border-soft">
                                        <div
                                            {...inertPreview}
                                            aria-hidden="true"
                                            className={`pointer-events-none min-w-[44rem] select-none ${
                                                previewScrolled ? "bg-white" : "bg-navy"
                                            }`}
                                        >
                                            <Navbar
                                                preview={{
                                                    mode: "desktop",
                                                    scrolled: previewScrolled,
                                                    logoHeight,
                                                    mobileLogoHeight,
                                                    logoSrc: previewLogoSrc,
                                                }}
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div>
                                    <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-body-text">
                                        <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                                        Mobile
                                    </p>
                                    <div className="overflow-hidden rounded-xl border border-border-soft">
                                        <div
                                            {...inertPreview}
                                            aria-hidden="true"
                                            className={`pointer-events-none mx-auto w-full max-w-[24rem] select-none ${
                                                previewScrolled ? "bg-white" : "bg-navy"
                                            }`}
                                        >
                                            <Navbar
                                                preview={{
                                                    mode: "mobile",
                                                    scrolled: previewScrolled,
                                                    logoHeight,
                                                    mobileLogoHeight,
                                                    logoSrc: previewLogoSrc,
                                                }}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Profil Fields */}
                        <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                            <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                                <Building className="h-4 w-4 text-tech-blue" />
                                <h2 className="text-sm font-bold text-navy">Informasi Korporat</h2>
                            </div>

                            <div className="grid gap-5 sm:grid-cols-2">
                                {companyFields.map(([key, meta]) => (
                                    <div key={key} className={meta.type === "textarea" ? "sm:col-span-2" : ""}>
                                        <label className="label">{meta.label}</label>
                                        {meta.type === "textarea" ? (
                                            <textarea
                                                value={(data[key] as string) || ""}
                                                onChange={(e) => setData(key, e.target.value)}
                                                className="input"
                                                rows={3}
                                            />
                                        ) : (
                                            <input
                                                value={(data[key] as string) || ""}
                                                onChange={(e) => setData(key, e.target.value)}
                                                className="input"
                                            />
                                        )}
                                        {errors[key] && <p className="form-error">{errors[key]}</p>}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {/* 2. TAB: KONTEN BERANDA (HOMEPAGE) */}
                {currentTab === "homepage" && (
                    <div className="space-y-6">
                        {/* Hero Background Image */}
                        <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                            <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                                <ImageIcon className="h-4 w-4 text-tech-blue" />
                                <h2 className="text-sm font-bold text-navy">Gambar Latar Hero (Hero Background)</h2>
                            </div>

                            <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                                <div className="relative h-28 w-48 overflow-hidden rounded-xl border border-border-soft bg-navy">
                                    <img
                                        src={heroCrop.previewUrl || assetUrl(values.hero_bg_image || "images/hero-bg.jpg")}
                                        alt="Hero Background Preview"
                                        className="h-full w-full object-cover opacity-60"
                                    />
                                    <span className="absolute bottom-1 right-2 text-[10px] font-bold text-white/80 bg-black/50 px-1.5 py-0.5 rounded">
                                        Preview
                                    </span>
                                </div>

                                <div className="flex-1 space-y-2">
                                    <p className="text-xs text-body-text">
                                        Gambar latar hero website. Format: <span className="font-semibold text-navy">PNG, JPG, WEBP</span> (maks. 4MB, rekomendasi resolusi minimal 1920x1080px).
                                    </p>
                                    <div>
                                        <input
                                            type="file"
                                            id="hero_image"
                                            accept="image/png,image/jpeg,image/jpg,image/webp"
                                            onChange={handleHeroImageChange}
                                            className="hidden"
                                        />
                                        <label
                                            htmlFor="hero_image"
                                            className="btn-secondary inline-flex items-center gap-1.5 cursor-pointer py-2 text-xs"
                                        >
                                            <Upload className="h-3.5 w-3.5" />
                                            <span>Unggah Gambar Latar Hero</span>
                                        </label>
                                        {heroCrop.previewUrl && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    heroCrop.reset();
                                                    setData("hero_image", null);
                                                }}
                                                className="ml-2 text-xs font-semibold text-tech-blue hover:underline"
                                            >
                                                Batalkan gambar baru
                                            </button>
                                        )}
                                        {heroCrop.error && <p className="form-error mt-2">{heroCrop.error}</p>}
                                        {errors.hero_image && <p className="form-error mt-2">{errors.hero_image}</p>}
                                        {heroCrop.dialog}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Hero Text Fields */}
                        <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                            <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                                <Home className="h-4 w-4 text-tech-blue" />
                                <h2 className="text-sm font-bold text-navy">Teks & Panggilan Aksi (Hero Section)</h2>
                            </div>

                            <div className="grid gap-5 sm:grid-cols-2">
                                {homepageFields.map(([key, meta]) => (
                                    <div key={key} className={meta.type === "textarea" ? "sm:col-span-2" : ""}>
                                        <label className="label">{meta.label}</label>
                                        {meta.type === "textarea" ? (
                                            <textarea
                                                value={(data[key] as string) || ""}
                                                onChange={(e) => setData(key, e.target.value)}
                                                className="input"
                                                rows={3}
                                            />
                                        ) : (
                                            <input
                                                value={(data[key] as string) || ""}
                                                onChange={(e) => setData(key, e.target.value)}
                                                className="input"
                                            />
                                        )}
                                        {errors[key] && <p className="form-error">{errors[key]}</p>}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Section Visibility Switches */}
                        <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                            <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                                <Eye className="h-4 w-4 text-tech-blue" />
                                <h2 className="text-sm font-bold text-navy">Pengaturan Tampilan Section Beranda</h2>
                            </div>
                            <p className="text-xs text-body-text mb-4">
                                Hanya section yang diaktifkan yang tampil di halaman beranda publik.
                            </p>

                            <div className="grid gap-4 sm:grid-cols-2">
                                {homepageCheckboxes.map(([key, meta]) => {
                                    const isChecked = data[key] === "1";
                                    return (
                                        <label
                                            key={key}
                                            className={`flex items-center justify-between rounded-lg border p-4 cursor-pointer transition-colors ${
                                                isChecked
                                                    ? "border-tech-blue/30 bg-tech-blue/5"
                                                    : "border-border-soft bg-light-gray"
                                            }`}
                                        >
                                            <span className="text-xs font-semibold text-navy">{meta.label}</span>
                                            <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={(e) => setData(key, e.target.checked ? "1" : "0")}
                                                className="h-4 w-4 rounded border-border-strong text-tech-blue focus:ring-primary"
                                            />
                                        </label>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* 4. TAB: KONTAK & ALAMAT */}
                {currentTab === "contact" && (
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                            <Phone className="h-4 w-4 text-tech-blue" />
                            <h2 className="text-sm font-bold text-navy">Informasi Kontak & Jam Kerja</h2>
                        </div>

                        <div className="grid gap-5 sm:grid-cols-2">
                            {contactFields.map(([key, meta]) => (
                                <div key={key} className={meta.type === "textarea" ? "sm:col-span-2" : ""}>
                                    <label className="label">{meta.label}</label>
                                    {meta.type === "textarea" ? (
                                        <textarea
                                            value={(data[key] as string) || ""}
                                            onChange={(e) => setData(key, e.target.value)}
                                            className="input"
                                            rows={3}
                                        />
                                    ) : (
                                        <input
                                            value={(data[key] as string) || ""}
                                            onChange={(e) => setData(key, e.target.value)}
                                            className="input"
                                        />
                                    )}
                                    {errors[key] && <p className="form-error">{errors[key]}</p>}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* 5. TAB: MEDIA SOSIAL */}
                {currentTab === "social" && (
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                            <Share2 className="h-4 w-4 text-tech-blue" />
                            <h2 className="text-sm font-bold text-navy">Tautan Media Sosial Resmi</h2>
                        </div>

                        <div className="grid gap-5 sm:grid-cols-2">
                            {socialFields.map(([key, meta]) => (
                                <div key={key}>
                                    <label className="label">{meta.label}</label>
                                    <input
                                        value={(data[key] as string) || ""}
                                        onChange={(e) => setData(key, e.target.value)}
                                        className="input"
                                        placeholder="https://..."
                                    />
                                    {errors[key] && <p className="form-error">{errors[key]}</p>}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* 6. TAB: SEO DEFAULT */}
                {currentTab === "seo" && (
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                            <Search className="h-4 w-4 text-tech-blue" />
                            <h2 className="text-sm font-bold text-navy">Metadata SEO Default Website</h2>
                        </div>

                        <div className="grid gap-5">
                            {seoFields.map(([key, meta]) => (
                                <div key={key}>
                                    <label className="label">{meta.label}</label>
                                    {meta.type === "textarea" ? (
                                        <textarea
                                            value={(data[key] as string) || ""}
                                            onChange={(e) => setData(key, e.target.value)}
                                            className="input"
                                            rows={3}
                                        />
                                    ) : (
                                        <input
                                            value={(data[key] as string) || ""}
                                            onChange={(e) => setData(key, e.target.value)}
                                            className="input"
                                        />
                                    )}
                                    {errors[key] && <p className="form-error">{errors[key]}</p>}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* 7. TAB: INTEGRASI */}
                {currentTab === "integration" && (
                    <div className="rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
                        <div className="flex items-center gap-2 border-b border-border-soft pb-4 mb-5">
                            <MessageSquare className="h-4 w-4 text-tech-blue" />
                            <h2 className="text-sm font-bold text-navy">Live Chat Tawk.to</h2>
                        </div>
                        <p className="text-xs text-body-text mb-5">
                            Widget live chat dimuat di website publik dan portal pelanggan, tidak di halaman admin.
                            Isi Property ID dan Widget ID dari dashboard Tawk.to. Bila salah satu kosong atau
                            sakelar dimatikan, widget tidak dimuat dan website tetap berjalan normal.
                        </p>

                        <div className="grid gap-4 sm:grid-cols-2">
                            {integrationFields
                                .filter(([, meta]) => meta.type === "checkbox")
                                .map(([key, meta]) => {
                                    const isChecked = data[key] === "1";
                                    return (
                                        <label
                                            key={key}
                                            className={`flex items-center justify-between rounded-lg border p-4 cursor-pointer transition-colors ${
                                                isChecked
                                                    ? "border-tech-blue/30 bg-tech-blue/5"
                                                    : "border-border-soft bg-light-gray"
                                            }`}
                                        >
                                            <span className="text-xs font-semibold text-navy">{meta.label}</span>
                                            <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={(e) => setData(key, e.target.checked ? "1" : "0")}
                                                className="h-4 w-4 rounded border-border-strong text-tech-blue focus:ring-primary"
                                            />
                                        </label>
                                    );
                                })}
                        </div>

                        <div className="mt-5 grid gap-5 sm:grid-cols-2">
                            {integrationFields
                                .filter(([, meta]) => meta.type !== "checkbox")
                                .map(([key, meta]) => (
                                    <div key={key}>
                                        <label className="label">{meta.label}</label>
                                        <input
                                            value={(data[key] as string) || ""}
                                            onChange={(e) => setData(key, e.target.value)}
                                            className="input"
                                            placeholder="contoh: 6ad87b3937d69234b56b64ab"
                                            autoComplete="off"
                                        />
                                        {errors[key] && <p className="form-error">{errors[key]}</p>}
                                    </div>
                                ))}
                        </div>

                        <div className="mt-5 rounded-lg border border-border-soft bg-light-gray p-4">
                            <p className="text-[11px] font-semibold text-navy">URL widget yang akan dimuat</p>
                            <p className="mt-1 break-all font-mono text-[11px] text-body-text">
                                {tawkPreviewUrl || "Belum lengkap — widget tidak akan dimuat."}
                            </p>
                        </div>
                    </div>
                )}

                {/* Submit button bar */}
                <div className="flex flex-col gap-3 rounded-2xl border border-border-soft bg-white p-4 shadow-subtle sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-body-text">
                        Pastikan seluruh data yang diubah telah diverifikasi sebelum disimpan.
                    </p>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <button
                            type="button"
                            onClick={cancelChanges}
                            disabled={processing}
                            className="btn-secondary py-2.5"
                        >
                            <RotateCcw className="h-4 w-4" />
                            <span>Batalkan Perubahan</span>
                        </button>
                        <button type="submit" disabled={processing} className="btn-primary py-2.5">
                            <Save className="h-4 w-4" />
                            <span>{processing ? "Menyimpan pengaturan..." : "Simpan Perubahan Pengaturan"}</span>
                        </button>
                    </div>
                </div>
            </form>
        </AdminLayout>
    );
}
