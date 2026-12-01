import { useEffect, useState, type ReactNode } from "react";
import { router } from "@inertiajs/react";
import { Trash2, AlertTriangle, X } from "lucide-react";

export function DeleteButton({
    action,
    label = "item ini",
    title = "Hapus item ini?",
    confirmLabel = "Hapus",
    description,
}: {
    action: string;
    label?: string;
    title?: string;
    confirmLabel?: string;
    description?: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape" && !isDeleting) {
                setOpen(false);
                setError(null);
            }
        };

        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [open, isDeleting]);

    const close = () => {
        if (isDeleting) return;
        setOpen(false);
        setError(null);
    };

    const confirm = () => {
        setIsDeleting(true);
        setError(null);

        // Server produksi menolak verb DELETE di level web server sebelum
        // request mencapai Laravel: halaman 403 yang dilaporkan memakai teks
        // bawaan web server, bukan pesan dari Laravel. Karena itu hapus dikirim
        // sebagai POST dengan _method=DELETE, sama seperti form edit admin yang
        // mengirim PUT lewat POST. forceFormData memastikan _method terkirim di
        // body yang diurai PHP. Route, middleware auth, dan middleware admin
        // tidak berubah; Laravel tetap menjalankan aksi destroy, sehingga
        // otorisasi tidak dilonggarkan.
        router.post(
            action,
            { _method: "DELETE" },
            {
                preserveScroll: true,
                forceFormData: true,
                onSuccess: () => {
                    setOpen(false);
                },
                onError: () => {
                    setError("Item gagal dihapus. Muat ulang halaman lalu coba lagi.");
                },
                onHttpException: (response) => {
                    setError(
                        response.status === 403
                            ? "Server menolak permintaan hapus (403). Pastikan akun Anda masih memiliki akses admin."
                            : `Item gagal dihapus (kode ${response.status}). Coba lagi atau hubungi pengelola server.`
                    );
                    return false;
                },
                onNetworkError: () => {
                    setError("Koneksi terputus. Periksa jaringan lalu coba lagi.");
                    return false;
                },
                onFinish: () => {
                    setIsDeleting(false);
                },
            }
        );
    };

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    setError(null);
                    setOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-danger-border bg-white px-2.5 py-1.5 text-xs font-semibold text-danger-fg transition-colors hover:border-danger-fg hover:bg-danger-bg"
                title={`Hapus ${label}`}
            >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Hapus</span>
            </button>

            {open && (
                <div
                    className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-4 sm:items-center"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) close();
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="delete-dialog-title"
                        aria-describedby="delete-dialog-description"
                        className="w-full max-w-md overflow-hidden rounded-2xl border border-border-soft bg-white shadow-modal"
                    >
                        <div className="flex items-start gap-3.5 p-5 sm:p-6">
                            <span
                                aria-hidden="true"
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger-bg text-danger-fg"
                            >
                                <AlertTriangle className="h-5 w-5" />
                            </span>

                            <div className="min-w-0 flex-1">
                                <h2
                                    id="delete-dialog-title"
                                    className="text-base font-bold leading-snug text-navy"
                                >
                                    {title}
                                </h2>
                                <div
                                    id="delete-dialog-description"
                                    className="mt-1.5 text-sm leading-relaxed text-body-text"
                                >
                                    {description ?? (
                                        <>
                                            Anda akan menghapus <strong className="font-semibold text-navy">{label}</strong>.
                                            Tindakan ini permanen dan tidak dapat dibatalkan.
                                        </>
                                    )}
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={close}
                                disabled={isDeleting}
                                className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-body-text transition-colors hover:bg-light-gray hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50"
                                aria-label="Tutup dialog"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {error && (
                            <div
                                className="mx-5 rounded-lg border border-danger-border bg-danger-bg p-3 text-xs font-medium text-danger-fg sm:mx-6"
                                role="alert"
                            >
                                {error}
                            </div>
                        )}

                        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-border-soft bg-light-gray/60 p-5 sm:mt-6 sm:flex-row sm:justify-end sm:p-6">
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={close}
                                className="btn-secondary min-h-11 w-full sm:w-auto"
                                autoFocus
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={confirm}
                                className="btn-danger min-h-11 w-full sm:w-auto"
                            >
                                {isDeleting ? "Menghapus..." : confirmLabel}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
