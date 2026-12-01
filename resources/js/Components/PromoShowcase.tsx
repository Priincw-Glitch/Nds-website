import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import { ArrowRight, ChevronLeft, ChevronRight, Clock, ImageOff } from "lucide-react";
import { SectionHeading } from "@/Components/SectionHeading";
import { PromoDetailModal } from "@/Components/PromoDetailModal";
import { Button } from "@/Components/ui/button";
import {
    formatRupiah,
    getPromoCategory,
    getPromoCountdown,
    getPromoImageSrc,
    getPromoPricingInfo,
    getPromoValidityStatus,
    usePromoNow,
} from "@/Components/PromoCard";
import type { PromoItem } from "@/types";

// Showcase promo Beranda: satu penawaran utama dengan visual lanskap besar dan
// kolom redaksi di sisinya, lalu penawaran pendukung sebagai daftar berindeks.
// Sengaja bukan grid kartu, supaya tidak menyerupai katalog padat di /promo.
//
// Promo berputar seperti antrean: setelah 8 detik promo unggulan bergeser ke
// kiri, promo pertama di "Penawaran lainnya" naik ke posisi unggulan, dan promo
// yang baru turun mengisi urutan terakhir. Rotasi berhenti saat kursor atau
// fokus berada di section, dan tidak berjalan bila pengguna memilih reduced
// motion. Lapisan slide ditumpuk absolut di dalam bingkai yang tingginya diukur
// dari slide aktif, jadi section mengikuti tinggi promo saat ini.

const ROTATE_INTERVAL_MS = 8000;
const SLIDE_DURATION = 0.58;
// Kurva smooth ease-in-out: keluar cepat, masuk melambat tanpa pantulan/overshoot.
const PREMIUM_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function PromoArtwork({
    promo,
    className,
    paddingClassName,
    compact = false,
    onImageRatio,
}: {
    promo: PromoItem;
    className: string;
    paddingClassName: string;
    compact?: boolean;
    onImageRatio?: (ratio: number) => void;
}) {
    const [failed, setFailed] = useState(false);
    const src = getPromoImageSrc(promo);

    if (!src || failed) {
        return (
            <div className={`flex items-center justify-center bg-light-gray ${className}`}>
                {compact ? (
                    <>
                        <ImageOff className="h-4 w-4 text-slate" aria-hidden="true" />
                        <span className="sr-only">Gambar promo belum tersedia</span>
                    </>
                ) : (
                    <span className="px-4 text-center text-[11px] font-medium text-body-text">
                        Gambar promo belum tersedia
                    </span>
                )}
            </div>
        );
    }

    // Poster Admin tampil utuh (object-contain) agar teks dan harga di dalam
    // artwork tidak terpotong; matte light-gray memberi bingkai yang tenang.
    return (
        <div className={`relative overflow-hidden bg-light-gray ${className}`}>
            <img
                src={src}
                alt=""
                aria-hidden="true"
                loading="lazy"
                onError={() => setFailed(true)}
                onLoad={(event) => {
                    const { naturalWidth, naturalHeight } = event.currentTarget;
                    if (naturalWidth > 0 && naturalHeight > 0) {
                        onImageRatio?.(naturalWidth / naturalHeight);
                    }
                }}
                className={`absolute inset-0 h-full w-full object-contain ${paddingClassName}`}
            />
        </div>
    );
}

function FeaturedPromo({
    promo,
    onOpen,
    now,
    active,
    imageRatio,
    onImageRatio,
}: {
    promo: PromoItem;
    onOpen: (promo: PromoItem) => void;
    now: number;
    // Lapisan yang sedang tidak tayang tetap ada di DOM (untuk transisi), jadi
    // kontrolnya harus keluar dari urutan Tab agar tidak bisa difokus diam-diam.
    active: boolean;
    // Rasio disimpan di induk per id promo, jadi bingkai tidak berubah dari 4:3
    // ke rasio asli setiap kali slide baru dipasang.
    imageRatio: number | null;
    onImageRatio: (promoId: number, ratio: number) => void;
}) {
    const pricing = getPromoPricingInfo(promo);
    const validity = getPromoValidityStatus(promo);
    const countdown = getPromoCountdown(promo, now);
    const showOriginalPrice =
        pricing.originalPrice !== null &&
        pricing.finalPrice !== null &&
        pricing.originalPrice > pricing.finalPrice;

    // Bingkai mengikuti rasio asli gambar promo. Batas lebar berbasis tinggi
    // layar menjaga poster portrait tidak memanjang melebihi area pandang,
    // sementara gambar landscape tetap memakai lebar kolom penuh.
    const frameRatio = imageRatio ?? 4 / 3;

    // Poster portrait dan square memakai kolom gambar lebih ramping supaya
    // detail tetap dekat dengan gambar dan separator tidak menyisakan celah.
    const isNarrowFrame = frameRatio < 1.05;

    return (
        <>
            {/* Bingkai visual promo: satu-satunya permukaan bergambar besar di section ini. */}
            <button
                type="button"
                onClick={() => onOpen(promo)}
                tabIndex={active ? undefined : -1}
                // Hanya lapisan tayang yang menandai diri sebagai kartu promo;
                // lapisan tunggu cukup aria-hidden dan tidak ikut terhitung.
                data-promo-id={active ? promo.id : undefined}
                data-promo-card={active ? true : undefined}
                aria-label={`Lihat detail promo ${promo.title}`}
                style={
                    {
                        aspectRatio: frameRatio,
                        "--promo-ratio": frameRatio,
                    } as CSSProperties
                }
                className={`group relative mx-auto block w-full max-w-[calc(58vh*var(--promo-ratio))] cursor-pointer overflow-hidden rounded-lg border border-border-soft bg-light-gray text-left shadow-subtle transition-colors duration-300 hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none sm:max-w-[min(calc(62vh*var(--promo-ratio)),calc(560px*var(--promo-ratio)))] lg:mx-0 lg:self-center ${
                    isNarrowFrame ? "lg:col-span-5" : "lg:col-span-7 xl:col-span-8"
                }`}
            >
                <PromoArtwork
                    promo={promo}
                    className="absolute inset-0 h-full w-full"
                    paddingClassName="p-5 sm:p-8 lg:p-10"
                    onImageRatio={(ratio) => onImageRatio(promo.id, ratio)}
                />
            </button>

            <div
                className={`flex flex-col lg:self-center lg:border-l lg:border-border-soft lg:py-1 lg:pl-8 xl:pl-10 ${
                    isNarrowFrame ? "lg:col-span-7" : "lg:col-span-5 xl:col-span-4"
                }`}
            >
                <p className="text-xs font-medium text-tech-blue">
                    {getPromoCategory(promo)}
                </p>

                <h3 className="mt-2.5 text-balance text-[26px] font-semibold leading-[1.12] tracking-[-0.02em] text-navy sm:text-[32px]">
                    {promo.title}
                </h3>

                {promo.description && (
                    <p className="mt-3 line-clamp-4 text-[15px] leading-relaxed text-body-text">
                        {promo.description}
                    </p>
                )}

                {pricing.hasPricing && (
                    <div className="mt-5 border-t border-border-soft pt-4">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                            <span className="text-[26px] font-semibold tracking-tight tabular-nums text-navy sm:text-[30px]">
                                {formatRupiah(pricing.finalPrice ?? pricing.originalPrice)}
                            </span>
                            {showOriginalPrice && (
                                <span className="text-sm font-medium text-slate line-through">
                                    {formatRupiah(pricing.originalPrice)}
                                </span>
                            )}
                        </div>
                        {pricing.savingsAmount !== null && pricing.savingsAmount > 0 ? (
                            <p className="mt-1.5 text-sm font-semibold text-crimson-dark">
                                Hemat {formatRupiah(pricing.savingsAmount)}
                            </p>
                        ) : (
                            pricing.discountPercentage !== null &&
                            pricing.discountPercentage > 0 && (
                                <p className="mt-1.5 text-sm font-semibold text-crimson-dark">
                                    Diskon {pricing.discountPercentage}%
                                </p>
                            )
                        )}
                    </div>
                )}

                <p className="mt-3.5 flex items-center gap-1.5 text-[13px] text-body-text">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-slate" aria-hidden="true" />
                    <span>{countdown ?? validity.dateLabel}</span>
                </p>

                <Button
                    type="button"
                    variant="primary"
                    tabIndex={active ? undefined : -1}
                    onClick={() => onOpen(promo)}
                    className="mt-5 w-full sm:w-auto sm:self-start"
                >
                    Lihat Detail Promo
                </Button>
            </div>
        </>
    );
}

function SupportingPromo({
    promo,
    onOpen,
    now,
}: {
    promo: PromoItem;
    onOpen: () => void;
    now: number;
}) {
    const pricing = getPromoPricingInfo(promo);
    const validity = getPromoValidityStatus(promo);
    const countdown = getPromoCountdown(promo, now);

    return (
        <button
            type="button"
            onClick={onOpen}
            data-promo-id={promo.id}
            data-promo-card
            aria-label={`Lihat detail promo ${promo.title}`}
            className="group flex w-full cursor-pointer items-center gap-4 py-4 text-left transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none"
        >
            <PromoArtwork
                promo={promo}
                className="h-16 w-16 shrink-0 rounded-md border border-border-soft"
                paddingClassName="p-1.5"
                compact
            />

            <div className="min-w-0 flex-1">
                <span className="block text-[11px] font-medium text-tech-blue">
                    {getPromoCategory(promo)}
                </span>
                <h4 className="mt-0.5 line-clamp-2 text-sm font-semibold leading-snug text-navy">
                    {promo.title}
                </h4>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] text-body-text">
                    {pricing.hasPricing && (
                        <span className="font-semibold tabular-nums text-navy">
                            {formatRupiah(pricing.finalPrice ?? pricing.originalPrice)}
                        </span>
                    )}
                    <span className="flex min-w-0 items-center gap-1">
                        <Clock className="h-3 w-3 shrink-0 text-slate" aria-hidden="true" />
                        <span className="truncate">{countdown ?? validity.dateLabel}</span>
                    </span>
                </div>
            </div>

            <ArrowRight
                className="h-4 w-4 shrink-0 text-slate transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-navy motion-reduce:transition-none motion-reduce:transform-none"
                aria-hidden="true"
            />
        </button>
    );
}

export function PromoShowcase({ promos }: { promos: PromoItem[] }) {
    const [activePromo, setActivePromo] = useState<PromoItem | null>(null);
    const [[page, direction], setPage] = useState<[number, number]>([0, 1]);
    const [isPaused, setIsPaused] = useState(false);
    const prefersReducedMotion = useReducedMotion();
    const now = usePromoNow();

    // Rasio gambar disimpan per id promo, bukan per lapisan slide, supaya
    // bingkai tidak sempat tampil 4:3 lalu melompat saat slide baru dipasang.
    const [imageRatios, setImageRatios] = useState<Record<number, number>>({});
    const handleImageRatio = useCallback((promoId: number, ratio: number) => {
        setImageRatios((current) =>
            current[promoId] !== undefined && Math.abs(current[promoId] - ratio) <= 0.001
                ? current
                : { ...current, [promoId]: ratio }
        );
    }, []);

    // Tinggi area unggulan diukur dari slide aktif lalu dianimasikan CSS, jadi
    // section menyesuaikan promo portrait/landscape tanpa lompatan mendadak.
    const [slideHeight, setSlideHeight] = useState<number | null>(null);
    const slideRef = useRef<HTMLDivElement | null>(null);

    const total = promos.length;
    const canRotate = total > 1;
    const activeIndex = total > 0 ? ((page % total) + total) % total : 0;
    const currentPromo = promos[activeIndex];

    // "Penawaran Lainnya" adalah ekor dari antrean yang sama, bukan daftar lepas:
    // urutannya dimulai dari promo setelah unggulan, jadi saat unggulan berganti,
    // promo berikutnya naik dan promo yang baru tayang masuk ke urutan terakhir.
    const supporting = useMemo(
        () =>
            Array.from({ length: Math.min(2, total - 1) }, (_, offset) =>
                promos[(activeIndex + offset + 1) % total]
            ),
        [promos, activeIndex, total]
    );

    // Navigasi halaman: selalu menghitung state baru lewat functional updater
    const paginate = useCallback(
        (newDirection: number) => {
            if (!canRotate) return;
            setPage(([prevPage]) => [prevPage + newDirection, newDirection]);
        },
        [canRotate]
    );

    const paginateRef = useRef(paginate);
    paginateRef.current = paginate;

    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // Mengatur ulang timer rotasi otomatis. Timer berhenti saat section di-hover
    // atau menerima fokus, dan diatur ulang oleh navigasi manual maupun saat tab
    // kembali aktif.
    const resetTimer = useCallback(() => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
        if (!canRotate || prefersReducedMotion || isPaused) return;

        timerRef.current = setInterval(() => {
            paginateRef.current(1);
        }, ROTATE_INTERVAL_MS);
    }, [canRotate, isPaused, prefersReducedMotion]);

    // Jalankan timer saat komponen terpasang (mount)
    useEffect(() => {
        resetTimer();
        return () => {
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
        };
    }, [resetTimer]);

    // Sinkronisasi saat tab browser aktif kembali
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (!document.hidden) {
                resetTimer();
            }
        };
        document.addEventListener("visibilitychange", handleVisibilityChange);
        return () => {
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [resetTimer]);

    // Navigasi manual: pindah promo sekaligus mereset hitungan rotasi
    const handleManualNavigation = useCallback(
        (newDirection: number) => {
            paginate(newDirection);
            resetTimer();
        },
        [paginate, resetTimer]
    );

    // useLayoutEffect menulis tinggi sebelum browser melukis, jadi tidak ada
    // kilasan tinggi 0 saat slide baru dipasang.
    useLayoutEffect(() => {
        const node = slideRef.current;
        if (!node) return;

        const measure = () => setSlideHeight(node.getBoundingClientRect().height);
        measure();

        const observer = new ResizeObserver(measure);
        observer.observe(node);
        return () => observer.disconnect();
    }, [page]);

    if (total === 0 || !currentPromo) return null;

    const slideVariants = {
        enter: (dir: number) => ({
            x: dir > 0 ? "100%" : "-100%",
            opacity: 0.4,
        }),
        center: {
            x: 0,
            opacity: 1,
        },
        exit: (dir: number) => ({
            x: dir > 0 ? "-100%" : "100%",
            opacity: 0.4,
        }),
    };

    const slideTransition: Transition = {
        x: { duration: SLIDE_DURATION, ease: PREMIUM_EASE },
        opacity: { duration: 0.45, ease: "easeInOut" },
    };

    return (
        <>
            <section
                aria-label="Promo Pilihan"
                className="overflow-x-clip bg-white py-16 lg:py-24"
                onMouseEnter={() => setIsPaused(true)}
                onMouseLeave={() => setIsPaused(false)}
                onFocusCapture={() => setIsPaused(true)}
                onBlurCapture={() => setIsPaused(false)}
            >
                <div className="container-nds">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                        <SectionHeading
                            title="Promo Pilihan"
                            description="Penawaran aktif untuk layanan dan paket NDS yang sedang berjalan."
                        />
                        <div className="gsap-reveal flex shrink-0 items-center gap-2 self-start sm:self-auto">
                            {canRotate && (
                                <div role="group" aria-label="Navigasi promo" className="flex items-center gap-2">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="icon"
                                        onClick={() => handleManualNavigation(-1)}
                                        aria-label="Promo sebelumnya"
                                    >
                                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="icon"
                                        onClick={() => handleManualNavigation(1)}
                                        aria-label="Promo berikutnya"
                                    >
                                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                    </Button>
                                </div>
                            )}
                            <Button asChild variant="secondary" className="shrink-0">
                                <Link href={route("promo")}>
                                    <span>Lihat Semua Promo</span>
                                </Link>
                            </Button>
                        </div>
                    </div>

                    <div className="mt-10 grid gap-8 border-t border-border-soft pt-8 lg:mt-12 lg:grid-cols-12 lg:gap-10 lg:pt-10 xl:gap-12">
                        {/* Area promo unggulan: kartu promo berputar dengan transisi
                            slide horizontal. Lapisan slide diposisikan absolut di dalam
                            bingkai setinggi slide aktif, jadi tinggi section mengikuti
                            konten dan tetap bergerak halus saat promo berganti. */}
                        <div
                            role="group"
                            aria-label="Promo unggulan"
                            className="relative overflow-hidden lg:col-span-12"
                            style={{ height: slideHeight ?? undefined }}
                        >
                            <AnimatePresence initial={false} custom={direction} mode="sync">
                                <motion.div
                                    key={page}
                                    ref={slideRef}
                                    custom={direction}
                                    variants={slideVariants}
                                    initial="enter"
                                    animate="center"
                                    exit="exit"
                                    transition={slideTransition}
                                    className="absolute inset-x-0 top-0 grid w-full gap-8 lg:grid-cols-12 lg:gap-10 xl:gap-12"
                                >
                                    <FeaturedPromo
                                        promo={currentPromo}
                                        onOpen={setActivePromo}
                                        now={now}
                                        active={true}
                                        imageRatio={imageRatios[currentPromo.id] ?? null}
                                        onImageRatio={handleImageRatio}
                                    />
                                </motion.div>
                            </AnimatePresence>
                        </div>

                        {/* Indikator posisi dots minimal yang terupdate sesuai promo aktif.
                            Mendukung interaksi klik keyboard dan pembaca layar. */}
                        {canRotate && (
                            <div className="flex items-center lg:col-span-12 lg:-mt-4">
                                <div role="tablist" aria-label="Indikator promo" className="flex items-center gap-1.5">
                                    {promos.map((promo, promoIndex) => {
                                        const isCurrent = promoIndex === activeIndex;
                                        return (
                                            <button
                                                key={promo.id}
                                                type="button"
                                                role="tab"
                                                aria-selected={isCurrent}
                                                aria-label={`Pilih promo ${promoIndex + 1}: ${promo.title}`}
                                                onClick={() => {
                                                    if (promoIndex === activeIndex) return;
                                                    const diff = promoIndex - activeIndex;
                                                    handleManualNavigation(diff);
                                                }}
                                                className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none ${
                                                    isCurrent
                                                        ? "w-6 bg-navy"
                                                        : "w-1.5 bg-navy/20 hover:bg-navy/40"
                                                }`}
                                            />
                                        );
                                    })}
                                </div>
                                <span className="sr-only" aria-live="polite">
                                    Promo {activeIndex + 1} dari {total}
                                </span>
                            </div>
                        )}

                        {supporting.length > 0 && (
                            <div className="lg:col-span-12">
                                <p className="text-sm font-medium text-slate">Penawaran lainnya</p>
                                <div
                                    className={`mt-1 grid ${
                                        supporting.length > 1 ? "sm:grid-cols-2 sm:gap-x-10" : ""
                                    }`}
                                >
                                    <AnimatePresence initial={false} mode="popLayout">
                                        {supporting.map((item) => (
                                            <motion.div
                                                key={item.id}
                                                initial={{ opacity: 0 }}
                                                animate={{ opacity: 1 }}
                                                exit={{ opacity: 0 }}
                                                transition={{ duration: 0.25, ease: PREMIUM_EASE }}
                                                className="border-b border-border-soft"
                                            >
                                                <SupportingPromo
                                                    promo={item}
                                                    onOpen={() => setActivePromo(item)}
                                                    now={now}
                                                />
                                            </motion.div>
                                        ))}
                                    </AnimatePresence>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </section>

            <PromoDetailModal promo={activePromo} onClose={() => setActivePromo(null)} />
        </>
    );
}
