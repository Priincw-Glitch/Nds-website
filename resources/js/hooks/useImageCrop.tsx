import { useCallback, useEffect, useRef, useState } from "react";
import { Crop, Image as ImageIcon } from "lucide-react";
import { ImageCropDialog } from "@/Components/admin/ImageCropDialog";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/Components/ui/dialog";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

interface UseImageCropOptions {
    /**
     * Rasio bingkai awal saat editor dibuka. Pengguna tetap bebas mengubah
     * lebar dan tinggi kotak potong. Bila kosong, mengikuti rasio gambar.
     */
    aspect?: number;
    maxDimension: number;
    maxBytes: number;
    title?: string;
    description?: string;
    onApply: (file: File) => void;
}

function formatMegabytes(bytes: number): string {
    const megabytes = bytes / (1024 * 1024);
    return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)} MB`;
}

/**
 * Menyatukan validasi berkas, pilihan Pangkas / Gambar Asli, dan pratinjau
 * untuk satu input gambar admin. Nilai form hanya berubah setelah pengguna
 * menekan tombol gunakan, sehingga Batal tidak menyentuh gambar tersimpan.
 */
export function useImageCrop({
    aspect,
    maxDimension,
    maxBytes,
    title,
    description,
    onApply,
}: UseImageCropOptions) {
    const [pendingFile, setPendingFile] = useState<File | null>(null);
    const [mode, setMode] = useState<"choose" | "crop" | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const previewRef = useRef<string | null>(null);

    const revokePreview = useCallback(() => {
        if (previewRef.current) {
            URL.revokeObjectURL(previewRef.current);
            previewRef.current = null;
        }
    }, []);

    useEffect(() => revokePreview, [revokePreview]);

    const select = (file: File | null | undefined) => {
        if (!file) return;

        if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
            setError("Format gambar harus JPG, PNG, atau WebP.");
            return;
        }
        if (file.size > MAX_SOURCE_BYTES) {
            setError("Ukuran gambar asli maksimal 25MB. Pilih berkas lain.");
            return;
        }

        setError(null);
        setPendingFile(file);
        setMode("choose");
    };

    const cancel = () => {
        setPendingFile(null);
        setMode(null);
    };

    const apply = (file: File) => {
        revokePreview();
        const url = URL.createObjectURL(file);
        previewRef.current = url;
        setPreviewUrl(url);
        setPendingFile(null);
        setMode(null);
        setError(null);
        onApply(file);
    };

    // File asli tetap melewati validasi batas unggah field. Bila terlalu besar,
    // pengguna diarahkan memangkas agar ukurannya turun.
    const useOriginal = () => {
        if (!pendingFile) return;

        if (!ALLOWED_IMAGE_TYPES.includes(pendingFile.type)) {
            setError("Format gambar harus JPG, PNG, atau WebP.");
            return;
        }
        if (pendingFile.size > maxBytes) {
            setError(
                `Ukuran file ${formatMegabytes(pendingFile.size)} melebihi batas ${formatMegabytes(maxBytes)}. Pangkas gambar untuk melanjutkan.`
            );
            return;
        }

        apply(pendingFile);
    };

    const reset = () => {
        revokePreview();
        setPreviewUrl(null);
        setError(null);
    };

    const originalTooLarge = pendingFile ? pendingFile.size > maxBytes : false;

    const dialog =
        pendingFile && mode === "choose" ? (
            <Dialog
                open
                onOpenChange={(nextOpen) => {
                    if (!nextOpen) cancel();
                }}
            >
                <DialogContent className="max-w-md p-0">
                    <div className="space-y-4 p-6 pb-4">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 pr-8">
                                <ImageIcon className="h-4 w-4 text-tech-blue" aria-hidden="true" />
                                <span>Cara Memakai Foto</span>
                            </DialogTitle>
                            <DialogDescription>
                                Tentukan sendiri area dan ukuran potongan foto, atau gunakan file
                                asli tanpa perubahan.
                            </DialogDescription>
                        </DialogHeader>

                        <div className="rounded-lg border border-border-soft bg-light-gray p-3">
                            <p className="truncate text-xs font-semibold text-navy">
                                {pendingFile.name}
                            </p>
                            <p className="mt-0.5 text-[11px] text-body-text">
                                {formatMegabytes(pendingFile.size)} dari batas{" "}
                                {formatMegabytes(maxBytes)}.
                            </p>
                        </div>

                        {originalTooLarge && (
                            <p className="text-xs text-crimson-dark">
                                Ukuran file melebihi batas unggah. Pangkas gambar agar bisa dipakai.
                            </p>
                        )}
                    </div>

                    <div className="flex flex-col-reverse gap-2 border-t border-border-soft p-4 sm:flex-row sm:justify-end sm:px-6">
                        <button
                            type="button"
                            onClick={cancel}
                            className="btn-secondary min-h-11 py-2 text-xs sm:min-h-0"
                        >
                            Batal
                        </button>
                        <button
                            type="button"
                            onClick={useOriginal}
                            disabled={originalTooLarge}
                            title={
                                originalTooLarge
                                    ? "Ukuran file melebihi batas unggah. Pangkas gambar terlebih dahulu."
                                    : "Pakai file apa adanya tanpa dipotong."
                            }
                            className="btn-secondary min-h-11 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
                        >
                            <ImageIcon className="h-4 w-4" aria-hidden="true" />
                            <span>Gunakan Gambar Asli</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode("crop")}
                            className="btn-primary min-h-11 py-2 text-xs sm:min-h-0"
                        >
                            <Crop className="h-4 w-4" aria-hidden="true" />
                            <span>Pangkas Gambar</span>
                        </button>
                    </div>
                </DialogContent>
            </Dialog>
        ) : pendingFile && mode === "crop" ? (
            <ImageCropDialog
                file={pendingFile}
                aspect={aspect}
                maxDimension={maxDimension}
                maxBytes={maxBytes}
                title={title}
                description={description}
                onCancel={cancel}
                onApply={apply}
            />
        ) : null;

    return {
        select,
        previewUrl,
        error,
        dialog,
        reset,
        clearError: () => setError(null),
    };
}

export default useImageCrop;
