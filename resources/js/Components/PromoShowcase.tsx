import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, usePage } from "@inertiajs/react";
import { route } from "ziggy-js";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import { ArrowRight, ChevronLeft, ChevronRight, Clock, ImageOff, MessageSquare } from "lucide-react";
import { SectionHeading } from "@/Components/SectionHeading";
import { HomePromoPopup } from "@/Components/HomePromoPopup";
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
import { promoWhatsAppUrl } from "@/utils/waLink";
import type { PromoItem } from "@/types";

// Showcase promo Beranda: satu penawaran utama dengan visual lanskap besar dan
// kolom redaksi di sisinya, lalu penawaran pendukung sebagai daftar berindeks.
// Sengaja bukan grid kartu, supaya tidak menyerupai katalog padat di /promo.
//
// Promo berputar seperti antrean: setelah 6 detik promo unggulan bergeser ke
// kiri, promo pertama di "Penawaran Lainnya" naik ke posisi unggulan, dan promo
// yang baru turun mengisi urutan terakhir. Seluruh lapisan promo ditumpuk di
// satu sel grid yang sama, jadi tinggi showcase selalu ditentukan promo
// terpanjang dan tidak meloncat saat berganti (lihat catatan di komposisi).

const ROTATE_INTERVAL_MS = 6000;
const SLIDE_DURATION = 0.58;
// Kurva smooth ease-in-out: keluar cepat, masuk melambat tanpa pantulan/overshoot.
const PREMIUM_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

function PromoArtwork({
    promo,
    className,
    paddingClassName,
    compact = false,
}: {
    promo: PromoItem;
    className: string;
    paddingClassName: string;
    compact?: boolean;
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
                className={`absolute inset-0 h-full w-full object-contain transition-transform duration-500 ease-out group-hover:scale-[1.015] motion-reduce:transition-none motion-reduce:transform-none ${paddingClassName}`}
            />
        </div>
    );
}

function FeaturedPromo({
    promo,
    onOpen,
    now,
    active,
    whatsappNumber,
}: {
    promo: PromoItem;
    onOpen: (promo: PromoItem) => void;
    now: number;
    whatsappNumber?: string | null;
    // Lapisan yang sedang tidak tayang tetap ada di DOM (untuk transisi), jadi
    // kontrolnya harus keluar dari urutan Tab agar tidak bisa difokus diam-diam.
    active: boolean;
}) {
    const pricing = getPromoPricingInfo(promo);
    const validity = getPromoValidityStatus(promo);
    const countdown = getPromoCountdown(promo, now);
    // Aksi WhatsApp langsung dari kartu unggulan, memakai helper yang sama
    // dengan popup sehingga nomor dan isi pesannya identik.
    const waHref = promoWhatsAppUrl(whatsappNumber, promo.title);
    const showOriginalPrice =
        pricing.originalPrice !== null &&
        pricing.finalPrice !== null &&
        pricing.originalPrice > pricing.finalPrice;

    return (
        <>
            {/* Visual lanskap: satu-satunya permukaan bergambar besar di section ini. */}
            <button
                type="button"
                onClick={() => onOpen(promo)}
                tabIndex={active ? undefined : -1}
                // Hanya lapisan tayang yang menandai diri sebagai kartu promo;
                // lapisan tunggu cukup aria-hidden dan tidak ikut terhitung.
                data-promo-id={active ? promo.id : undefined}
                data-promo-card={active ? true : undefined}
                aria-label={`Lihat detail promo ${promo.title}`}
                className="group relative block aspect-[4/3] w-full cursor-pointer overflow-hidden rounded-lg border border-border-soft bg-light-gray text-left shadow-subtle transition-colors duration-300 hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none sm:aspect-[3/2] lg:col-span-7 lg:aspect-[16/10] xl:col-span-8"
            >
                <PromoArtwork
                    promo={promo}
                    className="absolute inset-0 h-full w-full"
                    paddingClassName="p-5 sm:p-8 lg:p-10"
                />
            </button>

            <div className="flex flex-col lg:col-span-5 lg:border-l lg:border-border-soft lg:pl-8 xl:col-span-4 xl:pl-10">
                <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-tech-blue">
                    {getPromoCategory(promo)}
                </p>

                <h3 className="mt-3 text-balance text-[26px] font-extrabold leading-[1.12] tracking-[-0.02em] text-navy sm:text-[32px]">
                    {promo.title}
                </h3>

                {pricing.hasPricing && (
                    <div className="mt-6 border-t border-border-soft pt-5">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                            <span className="text-[26px] font-extrabold tracking-tight tabular-nums text-navy sm:text-[30px]">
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

                <p className="mt-4 flex items-center gap-1.5 text-xs text-body-text">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-slate" aria-hidden="true" />
                    <span>{countdown ?? validity.dateLabel}</span>
                </p>

                <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <Button
                        type="button"
                        variant="primary"
                        tabIndex={active ? undefined : -1}
                        onClick={() => onOpen(promo)}
                        className="w-full sm:w-auto"
                    >
                        Lihat Detail Promo
                    </Button>
                    {waHref && (
                        <Button asChild variant="secondary" className="w-full sm:w-auto">
                            <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                tabIndex={active ? undefined : -1}
                            >
                                <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span>Hubungi Kami</span>
                            </a>
                        </Button>
                    )}
                </div>
            </div>
        </>
    );
}

function SupportingPromo({
    promo,
    onOpen,
    now,
    whatsappNumber,
}: {
    promo: PromoItem;
    onOpen: () => void;
    now: number;
    whatsappNumber?: string | null;
}) {
    const pricing = getPromoPricingInfo(promo);
    const validity = getPromoValidityStatus(promo);
    const countdown = getPromoCountdown(promo, now);
    // Baris pendukung tetap membuka detail saat diklik; tombol WhatsApp di
    // sisinya menjadi jalan pintas langsung dengan nama promo yang sama.
    const waHref = promoWhatsAppUrl(whatsappNumber, promo.title);

    return (
        <div className="flex items-center gap-1">
            <button
                type="button"
                onClick={onOpen}
                data-promo-id={promo.id}
                data-promo-card
                aria-label={`Lihat detail promo ${promo.title}`}
                className="group flex min-w-0 flex-1 cursor-pointer items-center gap-4 py-4 text-left transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none"
            >
                <PromoArtwork
                    promo={promo}
                    className="h-16 w-16 shrink-0 rounded-md border border-border-soft"
                    paddingClassName="p-1.5"
                    compact
                />

                <div className="min-w-0 flex-1">
                    <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-tech-blue">
                        {getPromoCategory(promo)}
                    </span>
                    <h4 className="mt-0.5 line-clamp-2 text-sm font-bold leading-snug tracking-[-0.01em] text-navy">
                        {promo.title}
                    </h4>
                    <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px] text-body-text">
                        {pricing.hasPricing && (
                            <span className="font-bold tabular-nums text-navy">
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

        {waHref && (
            <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Hubungi Kami via WhatsApp untuk promo ${promo.title}`}
                title="Hubungi Kami via WhatsApp"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate transition-colors duration-200 hover:bg-light-gray hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none"
            >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </a>
        )}
        </div>
    );
}

export function PromoShowcase({ promos }: { promos: PromoItem[] }) {
    const inertiaPage = usePage();
    const settings = (inertiaPage.props as any).settings || {};
    // Nomor resmi NDS dari Pengaturan Situs, sumber yang sama dengan footer dan
    // popup promo. Tanpa nomor, tombol WhatsApp tidak dirender sama sekali.
    const whatsappNumber = settings.contact_whatsapp || settings.contact_phone;

    const [activePromo, setActivePromo] = useState<PromoItem | null>(null);
    const [[page, direction], setPage] = useState<[number, number]>([0, 1]);
    const now = usePromoNow();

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

    // Mengatur ulang timer rotasi otomatis 6 detik. Rotasi berjalan terus
    // selama halaman tayang; posisi kursor tidak menghentikannya. Timer hanya
    // diatur ulang oleh navigasi manual dan saat tab kembali aktif, jadi
    // pengunjung yang mengarahkan kursor ke area promo tetap melihat promo
    // berganti tiap 6 detik.
    const resetTimer = useCallback(() => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
        if (!canRotate) return;

        timerRef.current = setInterval(() => {
            paginateRef.current(1);
        }, ROTATE_INTERVAL_MS);
    }, [canRotate]);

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

    // Navigasi manual: pindah promo sekaligus mereset hitungan 6 detik
    const handleManualNavigation = useCallback(
        (newDirection: number) => {
            paginate(newDirection);
            resetTimer();
        },
        [paginate, resetTimer]
    );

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

                    <div className="mt-10 grid gap-8 border-t border-border-soft pt-8 lg:mt-12 lg:grid-cols-12 lg:gap-12 lg:pt-10">
                        {/* Area promo unggulan: kartu promo berputar dengan transisi
                            slide horizontal. Gambar dan teks berpindah bersamaan sebagai
                            satu promo yang utuh. Container diberi overflow-hidden sehingga
                            kartu yang masuk dan keluar terpotong rapi di batas container. */}
                        <div
                            role="group"
                            aria-label="Promo unggulan"
                            className="relative overflow-hidden grid lg:col-span-12"
                        >
                            {/* Stabilizer sizer: menyamakan tinggi track grid dengan promo tertinggi agar transisi bebas lonjakan layout */}
                            {total > 1 && (
                                <div
                                    className="invisible pointer-events-none col-start-1 row-start-1 grid gap-8 select-none lg:grid-cols-12 lg:gap-12"
                                    aria-hidden="true"
                                    tabIndex={-1}
                                >
                                    {promos.map((promo) => (
                                        <div
                                            key={`sizer-${promo.id}`}
                                            className="col-start-1 row-start-1 grid gap-8 lg:grid-cols-12 lg:gap-12"
                                            aria-hidden="true"
                                            tabIndex={-1}
                                        >
                                            <FeaturedPromo
                                                promo={promo}
                                                onOpen={() => {}}
                                                now={now}
                                                active={false}
                                                whatsappNumber={whatsappNumber}
                                            />
                                        </div>
                                    ))}
                                </div>
                            )}

                            <AnimatePresence initial={false} custom={direction} mode="sync">
                                <motion.div
                                    key={page}
                                    custom={direction}
                                    variants={slideVariants}
                                    initial="enter"
                                    animate="center"
                                    exit="exit"
                                    transition={slideTransition}
                                    className="col-start-1 row-start-1 grid gap-8 lg:grid-cols-12 lg:gap-12 w-full"
                                >
                                    <FeaturedPromo
                                        promo={currentPromo}
                                        onOpen={setActivePromo}
                                        now={now}
                                        active={true}
                                        whatsappNumber={whatsappNumber}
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
                                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate">
                                    Penawaran Lainnya
                                </p>
                                <div
                                    className={`mt-1 grid ${
                                        supporting.length > 1 ? "sm:grid-cols-2 sm:gap-x-10" : ""
                                    }`}
                                >
                                    <AnimatePresence initial={false} mode="popLayout">
                                        {supporting.map((item) => (
                                            <motion.div
                                                key={item.id}
                                                layout="position"
                                                initial={{ opacity: 0 }}
                                                animate={{ opacity: 1 }}
                                                exit={{ opacity: 0 }}
                                                transition={{ duration: 0.35, ease: PREMIUM_EASE }}
                                                className="border-b border-border-soft"
                                            >
                                                <SupportingPromo
                                                    promo={item}
                                                    onOpen={() => setActivePromo(item)}
                                                    now={now}
                                                    whatsappNumber={whatsappNumber}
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

            <HomePromoPopup promo={activePromo} onClose={() => setActivePromo(null)} />
        </>
    );
}
