import { useEffect, useState } from "react";
import { router } from "@inertiajs/react";
import { Trash2, AlertTriangle, X } from "lucide-react";

export function DeleteButton({
    action,
    label = "item ini",
}: {
    action: string;
    label?: string;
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-danger-border bg-white px-2.5 py-1.5 text-xs font-semibold text-danger-fg transition-colors hover:bg-danger-bg hover:border-danger-fg"
                title={`Hapus ${label}`}
            >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Hapus</span>
            </button>

            {open && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/50 backdrop-blur-xs"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="delete-dialog-title"
                    aria-describedby="delete-dialog-description"
                >
                    <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-modal border border-border-soft">
                        <div className="flex items-start gap-4">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-danger-bg text-danger-fg">
                                <AlertTriangle className="h-5 w-5" />
                            </div>
                            <div className="flex-1">
                                <h3 id="delete-dialog-title" className="text-base font-bold text-navy">
                                    Konfirmasi Hapus
                                </h3>
                                <p id="delete-dialog-description" className="mt-1 text-sm text-body-text">
                                    Apakah Anda yakin ingin menghapus <strong className="text-navy">{label}</strong>? Tindakan ini tidak dapat dibatalkan.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={close}
                                className="text-body-text hover:text-navy rounded-md p-1"
                                aria-label="Tutup dialog"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {error && (
                            <div
                                className="mt-4 rounded-lg border border-danger-border bg-danger-bg p-3 text-xs font-medium text-danger-fg"
                                role="alert"
                            >
                                {error}
                            </div>
                        )}

                        <div className="mt-6 flex justify-end gap-2.5">
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={close}
                                className="btn-secondary py-2 text-xs"
                                autoFocus
                            >
                                Batal
                            </button>
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={confirm}
                                className="btn-danger py-2 text-xs"
                            >
                                {isDeleting ? "Menghapus..." : "Ya, Hapus Sekarang"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
