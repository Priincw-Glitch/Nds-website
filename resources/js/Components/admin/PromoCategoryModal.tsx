import { useState, useEffect } from "react";
import { router } from "@inertiajs/react";
import { route } from "ziggy-js";
import {
    Tag,
    Plus,
    Pencil,
    Trash2,
    X,
    Check,
    AlertCircle,
    Info,
    RotateCcw,
    Layers,
    Lock,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/Components/ui/dialog";
import type { PromoCategoryItem } from "@/types";

interface PromoCategoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    categories: PromoCategoryItem[];
}

function slugify(text: string): string {
    return text
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .replace(/[\s_-]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

export function PromoCategoryModal({
    isOpen,
    onClose,
    categories,
}: PromoCategoryModalProps) {
    const [editingCategory, setEditingCategory] = useState<PromoCategoryItem | null>(null);
    const [name, setName] = useState("");
    const [slug, setSlug] = useState("");
    const [sortOrder, setSortOrder] = useState<number | string>(1);
    const [description, setDescription] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formErrors, setFormErrors] = useState<Record<string, string>>({});
    const [categoryToDelete, setCategoryToDelete] = useState<PromoCategoryItem | null>(null);

    // Otomatis tentukan nilai urutan berikutnya untuk kategori baru
    useEffect(() => {
        if (!editingCategory) {
            const nextOrder = categories.length > 0
                ? Math.max(...categories.map((c) => c.sort_order || 0)) + 1
                : 1;
            setSortOrder(nextOrder);
        }
    }, [categories, editingCategory]);

    const handleNameChange = (val: string) => {
        setName(val);
        if (!editingCategory) {
            setSlug(slugify(val));
        }
    };

    const startEdit = (cat: PromoCategoryItem) => {
        setEditingCategory(cat);
        setName(cat.name);
        setSlug(cat.slug);
        setSortOrder(cat.sort_order ?? 0);
        setDescription(cat.description || "");
        setFormErrors({});
    };

    const cancelEdit = () => {
        setEditingCategory(null);
        setName("");
        setSlug("");
        const nextOrder = categories.length > 0
            ? Math.max(...categories.map((c) => c.sort_order || 0)) + 1
            : 1;
        setSortOrder(nextOrder);
        setDescription("");
        setFormErrors({});
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const errors: Record<string, string> = {};

        if (!name.trim()) {
            errors.name = "Nama kategori wajib diisi.";
        }

        if (Object.keys(errors).length > 0) {
            setFormErrors(errors);
            return;
        }

        setFormErrors({});
        setIsSubmitting(true);

        const payload = {
            name: name.trim(),
            slug: slug.trim() || slugify(name),
            sort_order: Number(sortOrder) || 0,
            description: description.trim() || undefined,
        };

        if (editingCategory) {
            router.put(
                route("admin.promo-categories.update", editingCategory.id),
                payload,
                {
                    preserveScroll: true,
                    onSuccess: () => {
                        cancelEdit();
                    },
                    onError: (errs) => {
                        setFormErrors(errs);
                    },
                    onFinish: () => {
                        setIsSubmitting(false);
                    },
                }
            );
        } else {
            router.post(
                route("admin.promo-categories.store"),
                payload,
                {
                    preserveScroll: true,
                    onSuccess: () => {
                        cancelEdit();
                    },
                    onError: (errs) => {
                        setFormErrors(errs);
                    },
                    onFinish: () => {
                        setIsSubmitting(false);
                    },
                }
            );
        }
    };

    const confirmDelete = (cat: PromoCategoryItem) => {
        if ((cat.promos_count || 0) > 0) {
            return;
        }
        setCategoryToDelete(cat);
    };

    const executeDelete = () => {
        if (!categoryToDelete) return;

        router.delete(
            route("admin.promo-categories.destroy", categoryToDelete.id),
            {
                preserveScroll: true,
                onSuccess: () => {
                    setCategoryToDelete(null);
                    if (editingCategory?.id === categoryToDelete.id) {
                        cancelEdit();
                    }
                },
                onFinish: () => {
                    setCategoryToDelete(null);
                },
            }
        );
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-hidden flex flex-col p-0 sm:rounded-2xl border border-border-soft bg-white">
                {/* Header */}
                <div className="px-6 pt-6 pb-4 border-b border-border-soft bg-surface-muted/30">
                    <DialogHeader>
                        <div className="flex items-center gap-2">
                            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy text-white shadow-xs">
                                <Tag className="h-4 w-4" />
                            </div>
                            <div>
                                <DialogTitle className="text-lg font-bold text-navy">
                                    Kelola Kategori Promo
                                </DialogTitle>
                                <DialogDescription className="text-xs text-body-text">
                                    Atur kategori dinamis untuk mengelompokkan penawaran promo di katalog publik dan admin.
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>
                </div>

                {/* Content Body with Scroll */}
                <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
                    {/* Form Section */}
                    <div className={`rounded-xl border p-4 transition-colors ${
                        editingCategory
                            ? "border-tech-blue/40 bg-electric-light/40"
                            : "border-border-soft bg-white shadow-2xs"
                    }`}>
                        <div className="flex items-center justify-between mb-3">
                            <h3 className="text-xs font-bold text-navy flex items-center gap-1.5 uppercase tracking-wider">
                                {editingCategory ? (
                                    <>
                                        <Pencil className="h-3.5 w-3.5 text-tech-blue" />
                                        <span>Edit Kategori: {editingCategory.name}</span>
                                    </>
                                ) : (
                                    <>
                                        <Plus className="h-3.5 w-3.5 text-navy" />
                                        <span>Tambah Kategori Baru</span>
                                    </>
                                )}
                            </h3>
                            {editingCategory && (
                                <button
                                    type="button"
                                    onClick={cancelEdit}
                                    className="text-xs text-body-text hover:text-navy inline-flex items-center gap-1 cursor-pointer"
                                >
                                    <X className="h-3.5 w-3.5" />
                                    <span>Batal Edit</span>
                                </button>
                            )}
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                                {/* Nama Kategori */}
                                <div className="sm:col-span-6">
                                    <label className="block text-[11px] font-semibold text-navy mb-1">
                                        Nama Kategori <span className="text-crimson">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => handleNameChange(e.target.value)}
                                        placeholder="Contoh: WiFi & Internet"
                                        className="input text-xs py-1.5 w-full"
                                        required
                                    />
                                    {formErrors.name && (
                                        <p className="mt-1 text-[11px] text-crimson">{formErrors.name}</p>
                                    )}
                                </div>

                                {/* Slug */}
                                <div className="sm:col-span-4">
                                    <label className="block text-[11px] font-semibold text-navy mb-1">
                                        Slug (URL)
                                    </label>
                                    <input
                                        type="text"
                                        value={slug}
                                        onChange={(e) => setSlug(slugify(e.target.value))}
                                        placeholder="wifi-internet"
                                        className="input text-xs font-mono py-1.5 w-full"
                                    />
                                    {formErrors.slug && (
                                        <p className="mt-1 text-[11px] text-crimson">{formErrors.slug}</p>
                                    )}
                                </div>

                                {/* Urutan / Posisi */}
                                <div className="sm:col-span-2">
                                    <label className="block text-[11px] font-semibold text-navy mb-1">
                                        Urutan
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        value={sortOrder}
                                        onChange={(e) => setSortOrder(e.target.value)}
                                        className="input text-xs py-1.5 w-full text-center"
                                    />
                                </div>
                            </div>

                            {/* Deskripsi Singkat */}
                            <div>
                                <label className="block text-[11px] font-semibold text-navy mb-1">
                                    Deskripsi (Opsional)
                                </label>
                                <input
                                    type="text"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Deskripsi singkat topik promo ini..."
                                    className="input text-xs py-1.5 w-full"
                                />
                                {formErrors.description && (
                                    <p className="mt-1 text-[11px] text-crimson">{formErrors.description}</p>
                                )}
                            </div>

                            {/* Form Action Button */}
                            <div className="flex items-center justify-end gap-2 pt-1">
                                {editingCategory && (
                                    <button
                                        type="button"
                                        onClick={cancelEdit}
                                        className="btn-secondary py-1.5 px-3 text-xs cursor-pointer"
                                    >
                                        Batal
                                    </button>
                                )}
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="btn-primary py-1.5 px-4 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {editingCategory ? (
                                        <>
                                            <Check className="h-3.5 w-3.5" />
                                            <span>Simpan Perubahan</span>
                                        </>
                                    ) : (
                                        <>
                                            <Plus className="h-3.5 w-3.5" />
                                            <span>Tambah Kategori</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>

                    {/* Category List Section */}
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <h4 className="text-xs font-bold text-navy uppercase tracking-wider flex items-center gap-1.5">
                                <span>Daftar Kategori Promo</span>
                                <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-semibold text-body-text">
                                    {categories.length}
                                </span>
                            </h4>
                            <p className="text-[11px] text-body-text">
                                Kategori aktif digunakan di filter dan seksi promo publik.
                            </p>
                        </div>

                        {categories.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-border-soft py-8 text-center bg-surface-muted/20">
                                <Tag className="h-6 w-6 text-slate mx-auto opacity-50" />
                                <p className="mt-2 text-xs font-semibold text-navy">Belum ada kategori promo</p>
                                <p className="text-[11px] text-body-text">Buat kategori pertama Anda melalui formulir di atas.</p>
                            </div>
                        ) : (
                            <div className="rounded-xl border border-border-soft overflow-hidden">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="border-b border-border-soft bg-surface-muted/50 text-[11px] font-semibold text-body-text">
                                            <th className="py-2.5 px-3 w-16 text-center">Urutan</th>
                                            <th className="py-2.5 px-3">Kategori & Slug</th>
                                            <th className="py-2.5 px-3 w-28 text-center">Jumlah Promo</th>
                                            <th className="py-2.5 px-3 w-24 text-right">Tindakan</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border-soft text-xs">
                                        {categories.map((cat) => {
                                            const promosCount = cat.promos_count || 0;
                                            const isSelected = editingCategory?.id === cat.id;

                                            return (
                                                <tr
                                                    key={cat.id}
                                                    className={`transition-colors ${
                                                        isSelected
                                                            ? "bg-electric-light/50"
                                                            : "hover:bg-row-hover bg-white"
                                                    }`}
                                                >
                                                    {/* Sort Order */}
                                                    <td className="py-3 px-3 text-center">
                                                        <span className="inline-flex items-center justify-center h-6 min-w-6 px-1.5 rounded-md bg-surface-muted text-navy font-bold text-[11px]">
                                                            #{cat.sort_order ?? 0}
                                                        </span>
                                                    </td>

                                                    {/* Name & Slug */}
                                                    <td className="py-3 px-3">
                                                        <div className="flex flex-col">
                                                            <span className="font-semibold text-navy">
                                                                {cat.name}
                                                            </span>
                                                            <span className="text-[11px] font-mono text-body-text">
                                                                /{cat.slug}
                                                            </span>
                                                            {cat.description && (
                                                                <span className="mt-0.5 text-[11px] text-body-text line-clamp-1">
                                                                    {cat.description}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>

                                                    {/* Promos Count */}
                                                    <td className="py-3 px-3 text-center">
                                                        {promosCount > 0 ? (
                                                            <span className="inline-flex items-center gap-1 rounded-full bg-electric-light px-2.5 py-0.5 text-[11px] font-semibold text-tech-blue">
                                                                <Layers className="h-3 w-3" />
                                                                <span>{promosCount} Promo</span>
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center rounded-full bg-surface-muted px-2 py-0.5 text-[11px] text-body-text">
                                                                0 promo
                                                            </span>
                                                        )}
                                                    </td>

                                                    {/* Actions */}
                                                    <td className="py-3 px-3 text-right">
                                                        <div className="inline-flex items-center justify-end gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => startEdit(cat)}
                                                                title="Edit Kategori"
                                                                className="rounded-md p-1.5 text-body-text hover:bg-navy/5 hover:text-navy cursor-pointer transition-colors"
                                                            >
                                                                <Pencil className="h-3.5 w-3.5" />
                                                            </button>

                                                            {promosCount > 0 ? (
                                                                <button
                                                                    type="button"
                                                                    disabled
                                                                    title={`Kategori digunakan oleh ${promosCount} promo. Pindahkan promo terlebih dahulu sebelum menghapus.`}
                                                                    className="rounded-md p-1.5 text-body-text/40 cursor-not-allowed"
                                                                >
                                                                    <Lock className="h-3.5 w-3.5" />
                                                                </button>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => confirmDelete(cat)}
                                                                    title="Hapus Kategori"
                                                                    className="rounded-md p-1.5 text-crimson hover:bg-crimson/10 cursor-pointer transition-colors"
                                                                >
                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>

                {/* Footer Notice */}
                <div className="px-6 py-3 border-t border-border-soft bg-surface-muted/30 flex items-center justify-between text-xs text-body-text">
                    <div className="flex items-center gap-1.5 text-[11px]">
                        <Info className="h-3.5 w-3.5 text-tech-blue shrink-0" />
                        <span>Kategori dengan promo aktif tidak dapat dihapus untuk mencegah data rusak.</span>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="btn-secondary py-1 px-3 text-xs cursor-pointer"
                    >
                        Tutup
                    </button>
                </div>

                {/* Safe Delete Confirmation Dialog */}
                {categoryToDelete && (
                    <div className="fixed inset-0 z-60 flex items-center justify-center bg-navy/60 backdrop-blur-xs p-4">
                        <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-border-soft space-y-4">
                            <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-crimson/10 text-crimson">
                                    <AlertCircle className="h-5 w-5" />
                                </div>
                                <div>
                                    <h4 className="text-sm font-bold text-navy">Hapus Kategori Promo?</h4>
                                    <p className="text-xs text-body-text">
                                        Kategori <span className="font-semibold text-navy">"{categoryToDelete.name}"</span> akan dihapus permanen.
                                    </p>
                                </div>
                            </div>
                            <p className="text-[11px] text-body-text">
                                Tindakan ini aman karena kategori ini saat ini tidak memiliki promo yang terhubung.
                            </p>
                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setCategoryToDelete(null)}
                                    className="btn-secondary py-1.5 px-3 text-xs cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="button"
                                    onClick={executeDelete}
                                    className="btn-danger py-1.5 px-3 text-xs font-semibold cursor-pointer"
                                >
                                    Ya, Hapus
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
