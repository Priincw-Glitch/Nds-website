/**
 * Mengubah area potong pada piksel gambar asli menjadi File yang siap diunggah. Hasil dipotong pada resolusi area, lalu diperkecil
 * bertahap hanya bila melebihi batas dimensi atau ukuran berkas server.
 */

export interface CropArea {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface CropToFileOptions {
    src: string;
    crop: CropArea;
    fileName: string;
    mimeType: string;
    maxDimension: number;
    maxBytes: number;
}

const JPEG_QUALITY = 0.92;
const MIN_JPEG_QUALITY = 0.72;
const MIN_DIMENSION = 480;

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Gambar tidak dapat dibaca."));
        image.src = src;
    });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (blob) resolve(blob);
                else reject(new Error("Gambar gagal diproses. Coba pilih ulang berkasnya."));
            },
            type,
            quality
        );
    });
}

function getSourceRect(image: HTMLImageElement, crop: CropArea) {
    const sourceX = Math.max(0, crop.x);
    const sourceY = Math.max(0, crop.y);
    const sourceWidth = Math.min(crop.width, image.naturalWidth - sourceX);
    const sourceHeight = Math.min(crop.height, image.naturalHeight - sourceY);

    if (sourceWidth <= 0 || sourceHeight <= 0) {
        throw new Error("Area potong tidak valid. Geser atau perbesar gambar lalu coba lagi.");
    }

    return { sourceX, sourceY, sourceWidth, sourceHeight };
}

/**
 * Pratinjau kecil dari area potong yang sedang dipilih, dipakai dialog supaya
 * pengguna melihat hasil akhirnya sebelum menekan tombol gunakan.
 */
export async function cropPreviewDataUrl(src: string, crop: CropArea, maxSize = 240): Promise<string> {
    const image = await loadImage(src);
    const { sourceX, sourceY, sourceWidth, sourceHeight } = getSourceRect(image, crop);
    const scale = Math.min(1, maxSize / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("Browser ini tidak mendukung pemrosesan gambar.");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);

    return canvas.toDataURL("image/png");
}

export async function cropImageToFile({
    src,
    crop,
    fileName,
    mimeType,
    maxDimension,
    maxBytes,
}: CropToFileOptions): Promise<File> {
    const image = await loadImage(src);
    const { sourceX, sourceY, sourceWidth, sourceHeight } = getSourceRect(image, crop);

    // PNG dipertahankan sebagai PNG agar logo berlatar transparan tidak berubah.
    const outputType = mimeType === "image/png" ? "image/png" : "image/jpeg";
    const extension = outputType === "image/png" ? "png" : "jpg";
    const baseName = fileName.replace(/\.[^.]+$/, "").trim() || "gambar";

    const initialScale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
    let width = Math.max(1, Math.round(sourceWidth * initialScale));
    let height = Math.max(1, Math.round(sourceHeight * initialScale));
    let quality = JPEG_QUALITY;

    for (let attempt = 0; attempt < 12; attempt += 1) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext("2d");
        if (!context) {
            throw new Error("Browser ini tidak mendukung pemrosesan gambar.");
        }

        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";

        // JPEG tidak mendukung transparansi; latar putih mencegah area gelap.
        if (outputType === "image/jpeg") {
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, width, height);
        }

        context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);

        const blob = await canvasToBlob(canvas, outputType, quality);
        if (blob.size <= maxBytes) {
            return new File([blob], `${baseName}.${extension}`, {
                type: outputType,
                lastModified: Date.now(),
            });
        }

        // Turunkan kualitas lebih dulu untuk JPEG, baru perkecil dimensi.
        if (outputType === "image/jpeg" && quality > MIN_JPEG_QUALITY) {
            quality = Math.max(MIN_JPEG_QUALITY, quality - 0.06);
            continue;
        }

        if (Math.max(width, height) <= MIN_DIMENSION) break;

        width = Math.max(1, Math.round(width * 0.85));
        height = Math.max(1, Math.round(height * 0.85));
    }

    throw new Error("Gambar masih terlalu besar setelah dipotong. Pilih area potong yang lebih kecil.");
}
