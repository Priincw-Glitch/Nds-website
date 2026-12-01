import {
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { Crop, Loader2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/Components/ui/dialog";
import { cropImageToFile, cropPreviewDataUrl } from "@/utils/cropImage";

interface ImageCropDialogProps {
    file: File;
    /**
     * Rasio bingkai awal saat dialog dibuka. Hanya titik mulai: pengguna tetap
     * bebas mengubah lebar dan tinggi kotak potong secara terpisah.
     */
    aspect?: number;
    maxDimension: number;
    maxBytes: number;
    title?: string;
    description?: string;
    onCancel: () => void;
    onApply: (file: File) => void;
}

interface Size {
    width: number;
    height: number;
}

interface Point {
    x: number;
    y: number;
}

interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface Bounds {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

interface Geometry {
    /** Skala piksel gambar asli ke piksel layar pada zoom 1. */
    fit: number;
    displayWidth: number;
    displayHeight: number;
    left: number;
    top: number;
}

type DragHandle = "move" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

interface DragState {
    kind: DragHandle | "pan";
    startX: number;
    startY: number;
    startCrop: Rect;
    startPan: Point;
}

const MIN_CROP_SIZE = 24;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

const HANDLES: Array<{
    kind: Exclude<DragHandle, "move">;
    label: string;
    className: string;
    style: CSSProperties;
}> = [
    {
        kind: "nw",
        label: "Atur sudut kiri atas",
        className: "h-[18px] w-[18px] cursor-nwse-resize rounded-sm",
        style: { left: 0, top: 0, transform: "translate(-50%, -50%)" },
    },
    {
        kind: "ne",
        label: "Atur sudut kanan atas",
        className: "h-[18px] w-[18px] cursor-nesw-resize rounded-sm",
        style: { left: "100%", top: 0, transform: "translate(-50%, -50%)" },
    },
    {
        kind: "se",
        label: "Atur sudut kanan bawah",
        className: "h-[18px] w-[18px] cursor-nwse-resize rounded-sm",
        style: { left: "100%", top: "100%", transform: "translate(-50%, -50%)" },
    },
    {
        kind: "sw",
        label: "Atur sudut kiri bawah",
        className: "h-[18px] w-[18px] cursor-nesw-resize rounded-sm",
        style: { left: 0, top: "100%", transform: "translate(-50%, -50%)" },
    },
    {
        kind: "n",
        label: "Atur sisi atas",
        className: "h-2.5 w-7 cursor-ns-resize rounded-full",
        style: { left: "50%", top: 0, transform: "translate(-50%, -50%)" },
    },
    {
        kind: "s",
        label: "Atur sisi bawah",
        className: "h-2.5 w-7 cursor-ns-resize rounded-full",
        style: { left: "50%", top: "100%", transform: "translate(-50%, -50%)" },
    },
    {
        kind: "w",
        label: "Atur sisi kiri",
        className: "h-7 w-2.5 cursor-ew-resize rounded-full",
        style: { left: 0, top: "50%", transform: "translate(-50%, -50%)" },
    },
    {
        kind: "e",
        label: "Atur sisi kanan",
        className: "h-7 w-2.5 cursor-ew-resize rounded-full",
        style: { left: "100%", top: "50%", transform: "translate(-50%, -50%)" },
    },
];

function formatMegabytes(bytes: number): string {
    const megabytes = bytes / (1024 * 1024);
    return `${Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1)} MB`;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

function getGeometry(natural: Size, viewport: Size, zoom: number, pan: Point): Geometry {
    const fit = Math.min(viewport.width / natural.width, viewport.height / natural.height);
    const displayWidth = natural.width * fit * zoom;
    const displayHeight = natural.height * fit * zoom;
    return {
        fit,
        displayWidth,
        displayHeight,
        left: (viewport.width - displayWidth) / 2 + pan.x,
        top: (viewport.height - displayHeight) / 2 + pan.y,
    };
}

function getBounds(geometry: Geometry, viewport: Size): Bounds {
    return {
        left: Math.max(geometry.left, 0),
        top: Math.max(geometry.top, 0),
        right: Math.min(geometry.left + geometry.displayWidth, viewport.width),
        bottom: Math.min(geometry.top + geometry.displayHeight, viewport.height),
    };
}

function clampPan(pan: Point, geometry: Geometry, viewport: Size): Point {
    const maxX = Math.max(0, (geometry.displayWidth - viewport.width) / 2);
    const maxY = Math.max(0, (geometry.displayHeight - viewport.height) / 2);
    return {
        x: clamp(pan.x, -maxX, maxX),
        y: clamp(pan.y, -maxY, maxY),
    };
}

function clampRect(rect: Rect, bounds: Bounds): Rect {
    const availableWidth = Math.max(1, bounds.right - bounds.left);
    const availableHeight = Math.max(1, bounds.bottom - bounds.top);
    const minWidth = Math.min(MIN_CROP_SIZE, availableWidth);
    const minHeight = Math.min(MIN_CROP_SIZE, availableHeight);
    const width = clamp(rect.width, minWidth, availableWidth);
    const height = clamp(rect.height, minHeight, availableHeight);

    return {
        x: clamp(rect.x, bounds.left, bounds.right - width),
        y: clamp(rect.y, bounds.top, bounds.bottom - height),
        width,
        height,
    };
}

function defaultCrop(geometry: Geometry, viewport: Size, initialAspect?: number): Rect {
    const bounds = getBounds(geometry, viewport);
    const availableWidth = Math.max(1, bounds.right - bounds.left);
    const availableHeight = Math.max(1, bounds.bottom - bounds.top);
    const aspect =
        initialAspect && Number.isFinite(initialAspect) && initialAspect > 0
            ? initialAspect
            : availableWidth / availableHeight;

    let width = availableWidth * 0.8;
    let height = width / aspect;

    if (height > availableHeight * 0.8) {
        height = availableHeight * 0.8;
        width = height * aspect;
    }

    width = Math.min(width, availableWidth);
    height = Math.min(height, availableHeight);

    return {
        x: bounds.left + (availableWidth - width) / 2,
        y: bounds.top + (availableHeight - height) / 2,
        width: Math.max(1, width),
        height: Math.max(1, height),
    };
}

function resizeRect(
    start: Rect,
    kind: Exclude<DragHandle, "move">,
    dx: number,
    dy: number,
    bounds: Bounds
): Rect {
    let left = start.x;
    let top = start.y;
    let right = start.x + start.width;
    let bottom = start.y + start.height;
    const minWidth = Math.min(MIN_CROP_SIZE, Math.max(1, bounds.right - bounds.left));
    const minHeight = Math.min(MIN_CROP_SIZE, Math.max(1, bounds.bottom - bounds.top));

    if (kind.includes("w")) {
        left = clamp(start.x + dx, bounds.left, right - minWidth);
    }
    if (kind.includes("e")) {
        right = clamp(start.x + start.width + dx, left + minWidth, bounds.right);
    }
    if (kind.includes("n")) {
        top = clamp(start.y + dy, bounds.top, bottom - minHeight);
    }
    if (kind.includes("s")) {
        bottom = clamp(start.y + start.height + dy, top + minHeight, bounds.bottom);
    }

    return { x: left, y: top, width: right - left, height: bottom - top };
}

export function ImageCropDialog({
    file,
    aspect,
    maxDimension,
    maxBytes,
    title = "Atur Potongan Gambar",
    description = "Atur sendiri area potong yang diinginkan: tarik sudut atau sisi kotak untuk mengubah ukuran, lalu geser kotaknya ke bagian foto yang tepat.",
    onCancel,
    onApply,
}: ImageCropDialogProps) {
    const [src, setSrc] = useState<string | null>(null);
    const [natural, setNatural] = useState<Size | null>(null);
    const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
    const [crop, setCrop] = useState<Rect | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [viewportNode, setViewportNode] = useState<HTMLDivElement | null>(null);
    const initializedForRef = useRef<string | null>(null);
    const dragRef = useRef<DragState | null>(null);

    useEffect(() => {
        const url = URL.createObjectURL(file);
        setError(null);
        setPreview(null);
        setSrc(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    useEffect(() => {
        if (!src) return;

        let cancelled = false;
        const image = new Image();
        image.onload = () => {
            if (cancelled) return;
            if (image.naturalWidth > 0 && image.naturalHeight > 0) {
                setNatural({ width: image.naturalWidth, height: image.naturalHeight });
            }
        };
        image.onerror = () => {
            if (!cancelled) {
                setError("Gambar tidak dapat dibaca. Pilih berkas JPG, PNG, atau WebP lain.");
            }
        };
        image.src = src;

        return () => {
            cancelled = true;
        };
    }, [src]);

    useEffect(() => {
        if (!viewportNode) return;

        const measure = () =>
            setViewport({
                width: viewportNode.clientWidth,
                height: viewportNode.clientHeight,
            });
        measure();

        const observer = new ResizeObserver(measure);
        observer.observe(viewportNode);
        return () => observer.disconnect();
    }, [viewportNode]);

    const initialAspect = aspect ?? (natural ? natural.width / natural.height : undefined);

    useEffect(() => {
        if (!src || !natural || viewport.width < 1 || viewport.height < 1) return;
        if (initializedForRef.current === src) return;

        initializedForRef.current = src;
        const geometry = getGeometry(natural, viewport, MIN_ZOOM, { x: 0, y: 0 });
        setZoom(MIN_ZOOM);
        setPan({ x: 0, y: 0 });
        setCrop(defaultCrop(geometry, viewport, initialAspect));
    }, [src, natural, viewport, initialAspect]);

    // Ukuran dialog bisa berubah (rotasi layar / jendela). Kotak potong dijaga
    // tetap di dalam gambar dan area yang terlihat.
    useEffect(() => {
        if (!natural || viewport.width < 1 || viewport.height < 1) return;
        const geometry = getGeometry(natural, viewport, zoom, pan);
        setCrop((current) => (current ? clampRect(current, getBounds(geometry, viewport)) : current));
        // Sengaja hanya bergantung pada ukuran; zoom dan geser sudah dijaga
        // oleh handler masing-masing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [natural, viewport]);

    const geometry = useMemo(
        () =>
            natural && viewport.width > 0 && viewport.height > 0
                ? getGeometry(natural, viewport, zoom, pan)
                : null,
        [natural, viewport, zoom, pan]
    );

    const bounds = useMemo(
        () => (geometry ? getBounds(geometry, viewport) : null),
        [geometry, viewport]
    );

    const naturalCrop = useMemo(() => {
        if (!crop || !geometry) return null;
        const unit = geometry.fit * zoom;
        if (!Number.isFinite(unit) || unit <= 0) return null;

        const x = Math.max(0, (crop.x - geometry.left) / unit);
        const y = Math.max(0, (crop.y - geometry.top) / unit);
        const width = Math.min(natural?.width ?? 0, crop.width / unit);
        const height = Math.min(natural?.height ?? 0, crop.height / unit);

        if (width < 1 || height < 1) return null;
        return { x, y, width, height };
    }, [crop, geometry, zoom, natural]);

    useEffect(() => {
        if (!src || !naturalCrop) {
            setPreview(null);
            return;
        }

        let cancelled = false;
        const timer = window.setTimeout(() => {
            cropPreviewDataUrl(src, naturalCrop)
                .then((url) => {
                    if (!cancelled) setPreview(url);
                })
                .catch(() => {
                    if (!cancelled) setPreview(null);
                });
        }, 120);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [src, naturalCrop]);

    const canSkip = file.size <= maxBytes;

    const outputSize = useMemo(() => {
        if (!naturalCrop) return null;
        const scale = Math.min(
            1,
            maxDimension / Math.max(naturalCrop.width, naturalCrop.height)
        );
        return `${Math.round(naturalCrop.width * scale)} x ${Math.round(
            naturalCrop.height * scale
        )} px`;
    }, [naturalCrop, maxDimension]);

    const changeZoom = (nextZoom: number) => {
        if (!natural) {
            setZoom(clamp(nextZoom, MIN_ZOOM, MAX_ZOOM));
            return;
        }

        const zoomValue = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
        const nextPan = clampPan(
            pan,
            getGeometry(natural, viewport, zoomValue, { x: 0, y: 0 }),
            viewport
        );
        const nextGeometry = getGeometry(natural, viewport, zoomValue, nextPan);

        setZoom(zoomValue);
        setPan(nextPan);
        setCrop((current) =>
            current ? clampRect(current, getBounds(nextGeometry, viewport)) : current
        );
    };

    const resetFrame = () => {
        setPan({ x: 0, y: 0 });
        setZoom(MIN_ZOOM);
        if (natural && viewport.width > 0) {
            const resetGeometry = getGeometry(natural, viewport, MIN_ZOOM, { x: 0, y: 0 });
            setCrop(defaultCrop(resetGeometry, viewport, initialAspect));
        }
    };

    const beginHandleDrag = (
        event: ReactPointerEvent<HTMLElement>,
        kind: DragHandle
    ) => {
        if (!crop || !bounds) return;
        event.preventDefault();
        event.stopPropagation();

        const target = event.currentTarget;
        target.setPointerCapture?.(event.pointerId);
        dragRef.current = {
            kind,
            startX: event.clientX,
            startY: event.clientY,
            startCrop: crop,
            startPan: pan,
        };
    };

    const beginPanDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!natural || !geometry) return;
        if (event.button !== 0 && event.pointerType === "mouse") return;

        event.preventDefault();
        const target = event.currentTarget;
        target.setPointerCapture?.(event.pointerId);
        dragRef.current = {
            kind: "pan",
            startX: event.clientX,
            startY: event.clientY,
            startCrop: crop ?? { x: 0, y: 0, width: 0, height: 0 },
            startPan: pan,
        };
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || !natural || !geometry) return;

        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        const viewportBounds = getBounds(geometry, viewport);

        if (drag.kind === "pan") {
            const nextPan = clampPan(
                { x: drag.startPan.x + dx, y: drag.startPan.y + dy },
                getGeometry(natural, viewport, zoom, { x: 0, y: 0 }),
                viewport
            );
            const nextGeometry = getGeometry(natural, viewport, zoom, nextPan);
            const nextBounds = getBounds(nextGeometry, viewport);
            setPan(nextPan);
            setCrop((current) => (current ? clampRect(current, nextBounds) : current));
            return;
        }

        if (drag.kind === "move") {
            const moved: Rect = {
                ...drag.startCrop,
                x: clamp(
                    drag.startCrop.x + dx,
                    viewportBounds.left,
                    viewportBounds.right - drag.startCrop.width
                ),
                y: clamp(
                    drag.startCrop.y + dy,
                    viewportBounds.top,
                    viewportBounds.bottom - drag.startCrop.height
                ),
            };
            setCrop(moved);
            return;
        }

        setCrop(resizeRect(drag.startCrop, drag.kind, dx, dy, viewportBounds));
    };

    const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!dragRef.current) return;
        dragRef.current = null;
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };

    const handleApply = async () => {
        if (!src || !naturalCrop || isProcessing) return;

        setIsProcessing(true);
        setError(null);
        try {
            const croppedFile = await cropImageToFile({
                src,
                crop: naturalCrop,
                fileName: file.name,
                mimeType: file.type,
                maxDimension,
                maxBytes,
            });
            onApply(croppedFile);
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Gambar gagal dipotong. Coba lagi.");
        } finally {
            setIsProcessing(false);
        }
    };

    const handleSkip = () => {
        if (!canSkip || isProcessing) return;
        onApply(file);
    };

    return (
        <Dialog
            open
            onOpenChange={(nextOpen) => {
                if (!nextOpen && !isProcessing) onCancel();
            }}
        >
            <DialogContent className="flex max-h-[92dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6 pb-4">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 pr-8">
                            <Crop className="h-4 w-4 text-tech-blue" aria-hidden="true" />
                            <span>{title}</span>
                        </DialogTitle>
                        <DialogDescription>{description}</DialogDescription>
                    </DialogHeader>

                    <div
                        ref={setViewportNode}
                        onPointerDown={beginPanDrag}
                        onPointerMove={handlePointerMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        className="relative h-[min(44dvh,360px)] w-full shrink-0 touch-none select-none overflow-hidden rounded-xl border border-border-soft bg-navy sm:h-[min(52vh,420px)]"
                    >
                        {src && geometry ? (
                            <img
                                src={src}
                                alt="Gambar yang akan dipotong"
                                draggable={false}
                                className="pointer-events-none absolute max-w-none select-none"
                                style={{
                                    left: geometry.left,
                                    top: geometry.top,
                                    width: geometry.displayWidth,
                                    height: geometry.displayHeight,
                                }}
                            />
                        ) : (
                            <div className="flex h-full w-full items-center justify-center px-6 text-center text-xs text-white/70">
                                {error ? "Pratinjau gambar tidak tersedia." : "Memuat gambar..."}
                            </div>
                        )}

                        {crop && (
                            <div
                                role="group"
                                aria-label="Area potong. Tarik kotak untuk memindah, tarik handle untuk mengubah ukuran."
                                className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(11,37,69,0.66)]"
                                style={{
                                    left: crop.x,
                                    top: crop.y,
                                    width: crop.width,
                                    height: crop.height,
                                }}
                                onPointerDown={(event) => beginHandleDrag(event, "move")}
                            >
                                <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/35"
                                />
                                <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/35"
                                />
                                <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/35"
                                />
                                <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/35"
                                />

                                {HANDLES.map((handle) => (
                                    <button
                                        key={handle.kind}
                                        type="button"
                                        aria-label={handle.label}
                                        title={handle.label}
                                        onPointerDown={(event) =>
                                            beginHandleDrag(event, handle.kind)
                                        }
                                        className={`absolute touch-none border-2 border-navy bg-white shadow-sm after:absolute after:-inset-2 after:content-[''] ${handle.className}`}
                                        style={handle.style}
                                    />
                                ))}
                            </div>
                        )}
                    </div>

                    <p className="text-[11px] leading-relaxed text-body-text">
                        Tarik kotak untuk memindah area potong, tarik sudut atau sisinya untuk
                        melebarkan dan mengecilkan area secara bebas. Geser di luar kotak untuk
                        memindah foto.
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <label htmlFor="image-crop-zoom" className="shrink-0 text-xs font-semibold text-navy">
                            Zoom
                        </label>
                        <button
                            type="button"
                            onClick={() => changeZoom(zoom - 0.25)}
                            disabled={zoom <= MIN_ZOOM}
                            aria-label="Perkecil tampilan foto"
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-soft text-navy transition-colors hover:border-navy/25 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <input
                            id="image-crop-zoom"
                            type="range"
                            min={MIN_ZOOM}
                            max={MAX_ZOOM}
                            step={0.01}
                            value={zoom}
                            onChange={(event) => changeZoom(Number(event.target.value))}
                            aria-valuetext={`${zoom.toFixed(1)} kali`}
                            className="h-1.5 min-w-[6rem] flex-1 cursor-pointer accent-tech-blue"
                        />
                        <button
                            type="button"
                            onClick={() => changeZoom(zoom + 0.25)}
                            disabled={zoom >= MAX_ZOOM}
                            aria-label="Perbesar tampilan foto"
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-soft text-navy transition-colors hover:border-navy/25 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span className="w-9 shrink-0 text-right text-[11px] font-semibold tabular-nums text-navy">
                            {zoom.toFixed(1)}x
                        </span>
                        <button
                            type="button"
                            onClick={resetFrame}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border-soft px-2 py-1 text-[11px] font-semibold text-body-text transition-colors hover:border-navy/20 hover:text-navy"
                        >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Reset Crop</span>
                        </button>
                    </div>

                    <div className="flex flex-wrap items-start gap-4">
                        <figure className="w-28 shrink-0 sm:w-32">
                            <div
                                className="relative overflow-hidden rounded-lg border border-border-soft bg-light-gray"
                                style={{ aspectRatio: crop ? `${crop.width} / ${crop.height}` : "1" }}
                            >
                                {preview ? (
                                    <img
                                        src={preview}
                                        alt="Pratinjau hasil potong"
                                        className="h-full w-full object-contain"
                                    />
                                ) : (
                                    <span className="absolute inset-0 flex items-center justify-center text-[10px] text-body-text">
                                        Memuat pratinjau...
                                    </span>
                                )}
                            </div>
                            <figcaption className="mt-1 text-[10px] font-medium text-body-text">
                                Pratinjau hasil
                            </figcaption>
                        </figure>

                        <div className="min-w-0 flex-1 space-y-1 text-[11px] text-body-text">
                            <p>
                                Format hasil:{" "}
                                <span className="font-semibold text-navy">
                                    {file.type === "image/png" ? "PNG" : "JPG"}
                                </span>
                                {outputSize ? `, sekitar ${outputSize}` : ""}
                            </p>
                            <p>Ukuran mengikuti kotak pilihan Anda, tanpa rasio tetap.</p>
                            <p>Batas unggah {formatMegabytes(maxBytes)}.</p>
                            {!canSkip && (
                                <p className="text-crimson-dark">
                                    Ukuran asli {formatMegabytes(file.size)} melebihi batas. Potong foto untuk
                                    melanjutkan.
                                </p>
                            )}
                        </div>
                    </div>

                    {error && (
                        <p className="form-error" role="alert">
                            {error}
                        </p>
                    )}
                </div>

                <div className="flex flex-col-reverse gap-2 border-t border-border-soft bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={isProcessing}
                        className="btn-secondary min-h-11 w-full py-2 text-xs sm:min-h-0 sm:w-auto"
                    >
                        Batal
                    </button>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <button
                            type="button"
                            onClick={handleSkip}
                            disabled={!canSkip || isProcessing}
                            title={
                                canSkip
                                    ? "Pakai foto apa adanya tanpa dipotong."
                                    : "Ukuran gambar asli melebihi batas unggah. Potong foto terlebih dahulu."
                            }
                            className="btn-secondary min-h-11 w-full py-2 text-xs disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:w-auto"
                        >
                            Gunakan Gambar Asli
                        </button>
                        <button
                            type="button"
                            onClick={handleApply}
                            disabled={!naturalCrop || isProcessing}
                            className="btn-primary min-h-11 w-full py-2 text-xs sm:min-h-0 sm:w-auto"
                        >
                            {isProcessing ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <Crop className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>{isProcessing ? "Memproses..." : "Pakai Hasil Pangkas"}</span>
                        </button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}

export default ImageCropDialog;
