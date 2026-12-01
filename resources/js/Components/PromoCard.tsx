import { useEffect, useState } from "react";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { ArrowRight, Clock } from "lucide-react";
import { promoWhatsAppMessage, promoWhatsAppUrl, waNumber } from "@/utils/waLink";
import { storageUrl } from "@/utils/assets";
import type { PromoItem } from "@/types";

/**
 * Format tanggal ke format lokal Indonesia (contoh: 31 Des 2026)
 */
export function formatDate(date?: string | null): string {
    if (!date) return "";
    return new Date(date).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });
}

/**
 * Format angka ke format mata uang Rupiah (contoh: Rp176.000)
 */
export function formatRupiah(value?: number | null): string {
    if (value === undefined || value === null || isNaN(value)) return "";
    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(value);
}

// Resolusi src gambar promo: blob/dataURI/http tetap apa adanya, path storage
// dipetakan lewat helper terpusat agar tetap benar di root maupun subfolder.
export function getPromoImageSrc(promo: PromoItem): string | undefined {
    if (!promo.image) return undefined;
    return storageUrl(promo.image);
}

/**
 * Resolusi nama kategori promo: kategori tersemat dari Admin (kategori layanan),
 * atau inferensi teks untuk promo yang belum diberi kategori.
 */
export function getPromoCategory(promo: PromoItem): string {
    if (promo.category?.name) {
        return promo.category.name;
    }
    const text = `${promo.title} ${promo.description || ""}`.toLowerCase();
    const applicationKeywords = ["web", "website", "aplikasi", "software", "sistem", "app"];
    if (applicationKeywords.some((keyword) => text.includes(keyword))) {
        return "Application";
    }
    return "Solution";
}

/**
 * Struktur data harga & penghematan terpadu
 */
export interface PromoPricingInfo {
    hasPricing: boolean;
    finalPrice: number | null;
    originalPrice: number | null;
    savingsAmount: number | null;
    discountPercentage: number | null;
    combinedBadge: string | null;
    headerBadge: string | null;
}

/**
 * Kalkulasi harga normal, harga promo, persentase diskon, dan nominal penghematan
 */
export function getPromoPricingInfo(promo: PromoItem): PromoPricingInfo {
    const orig =
        typeof promo.original_price === "number" && !isNaN(promo.original_price) && promo.original_price > 0
            ? promo.original_price
            : null;

    let final =
        typeof promo.final_price === "number" && !isNaN(promo.final_price) && promo.final_price >= 0
            ? promo.final_price
            : null;

    // Kalkulasi otomatis jika final_price belum terisi tetapi tipe diskon & harga normal ada
    if (final === null && orig !== null) {
        if (promo.discount_type === "percentage" && promo.discount_percentage && promo.discount_percentage > 0) {
            final = Math.max(0, Math.round(orig * (1 - promo.discount_percentage / 100)));
        } else if (promo.discount_type === "fixed" && promo.discount_amount && promo.discount_amount > 0) {
            final = Math.max(0, orig - promo.discount_amount);
        }
    }

    const hasPricing = final !== null || orig !== null;

    let savingsAmount: number | null = null;
    let discountPercentage: number | null = null;

    if (orig !== null && final !== null && orig > final) {
        savingsAmount = orig - final;
        discountPercentage = Math.round((savingsAmount / orig) * 100);
    } else if (promo.discount_type === "percentage" && promo.discount_percentage && promo.discount_percentage > 0) {
        discountPercentage = Math.round(promo.discount_percentage);
    } else if (promo.discount_type === "fixed" && promo.discount_amount && promo.discount_amount > 0) {
        savingsAmount = promo.discount_amount;
    }

    // Badge ringkas untuk header promo (kanan atas)
    let headerBadge: string | null = null;
    if (discountPercentage !== null && discountPercentage > 0) {
        headerBadge = `DISKON ${discountPercentage}%`;
    } else if (savingsAmount !== null && savingsAmount > 0) {
        headerBadge = `HEMAT ${formatRupiah(savingsAmount)}`;
    } else if (promo.discount_type === "special_price") {
        headerBadge = "HARGA SPESIAL";
    } else {
        const text = `${promo.title} ${promo.description || ""}`.toLowerCase();
        if (text.includes("gratis") || text.includes("tanpa biaya") || text.includes("free") || text.includes("100%")) {
            headerBadge = "DISKON 100%";
        } else {
            const match = promo.title.match(/(\d+%\s*(?:OFF|diskon)?|\b\d+%\b)/i);
            if (match) headerBadge = match[0].toUpperCase();
        }
    }

    // Combined Badge: DISKON X% · Hemat Rp...
    let combinedBadge: string | null = null;
    if (discountPercentage !== null && discountPercentage > 0 && savingsAmount !== null && savingsAmount > 0) {
        combinedBadge = `DISKON ${discountPercentage}% · Hemat ${formatRupiah(savingsAmount)}`;
    } else if (discountPercentage !== null && discountPercentage > 0) {
        combinedBadge = `DISKON ${discountPercentage}%`;
    } else if (savingsAmount !== null && savingsAmount > 0) {
        combinedBadge = `Hemat ${formatRupiah(savingsAmount)}`;
    }

    return {
        hasPricing,
        finalPrice: final,
        originalPrice: orig,
        savingsAmount,
        discountPercentage,
        combinedBadge,
        headerBadge,
    };
}

/**
 * Backward compatibility helper untuk badge diskon
 */
export function getPromoDiscountBadge(promo: PromoItem): string | null {
    return getPromoPricingInfo(promo).headerBadge;
}

/**
 * Backward compatibility helper untuk sisa hari
 */
export function getRemainingDays(endDate?: string | null): number | null {
    if (!endDate) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endParts = endDate.split("T")[0].split("-");
    const end = new Date(Number(endParts[0]), Number(endParts[1]) - 1, Number(endParts[2]));
    const diff = Math.round((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return diff >= 0 ? diff : null;
}

/**
 * Status masa berlaku dinamis & badge urgensi yang fleksibel
 */
export interface PromoValidityStatus {
    dateLabel: string;
    urgencyBadge?: {
        label: string;
        className: string;
        iconClassName: string;
    } | null;
}

export function getPromoValidityStatus(promo: PromoItem): PromoValidityStatus {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    let dateLabel = "Waktu terbatas";
    if (promo.end_date) {
        dateLabel = `Berlaku s/d ${formatDate(promo.end_date)}`;
    } else if (promo.start_date) {
        dateLabel = `Mulai ${formatDate(promo.start_date)}`;
    }

    if (!promo.end_date) {
        return { dateLabel, urgencyBadge: null };
    }

    const endParts = promo.end_date.split("T")[0].split("-");
    const endDate = new Date(Number(endParts[0]), Number(endParts[1]) - 1, Number(endParts[2]));
    const diffDays = Math.round((endDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
        return {
            dateLabel,
            urgencyBadge: {
                label: "Telah Berakhir",
                className: "bg-surface-muted text-body-text border border-border-soft",
                iconClassName: "text-body-text/70",
            },
        };
    }

    // Sistem tema biru konsisten untuk masa berlaku (7 hari lagi, 3 hari lagi, besok berakhir, berakhir hari ini)
    const blueBadge = {
        className: "bg-tech-blue/10 text-navy border border-tech-blue/30 font-semibold",
        iconClassName: "text-tech-blue",
    };

    if (diffDays === 0) {
        return {
            dateLabel,
            urgencyBadge: {
                label: "Berakhir hari ini",
                className: "bg-tech-blue/10 text-navy border border-tech-blue/50 font-bold",
                iconClassName: "text-tech-blue",
            },
        };
    }

    if (diffDays === 1) {
        return {
            dateLabel,
            urgencyBadge: {
                label: "Besok berakhir",
                ...blueBadge,
            },
        };
    }

    if (diffDays <= 30) {
        return {
            dateLabel,
            urgencyBadge: {
                label: `${diffDays} hari lagi`,
                ...blueBadge,
            },
        };
    }

    return { dateLabel, urgencyBadge: null };
}

/**
 * Resolusi tujuan tombol CTA (Mendukung URL eksternal, WhatsApp, internal link, & fallback kontak)
 */
export interface ResolvedCta {
    text: string;
    href: string;
    isExternal: boolean;
    isWhatsApp: boolean;
}

export function resolvePromoCta(
    promo: PromoItem,
    isPreview = false,
    /**
     * Nomor WhatsApp resmi NDS dari Pengaturan Situs. CTA promo tanpa tautan
     * sendiri selalu membuka WhatsApp lewat nomor ini, bukan halaman kontak.
     */
    whatsappNumber?: string | null
): ResolvedCta {
    if (isPreview) {
        return {
            text: promo.cta_text?.trim() || "Hubungi Kami",
            href: "#",
            isExternal: false,
            isWhatsApp: false,
        };
    }

    const defaultText = "Hubungi Kami";
    let text = promo.cta_text?.trim() || defaultText;
    const rawUrl = promo.cta_url?.trim() || "";

    // Cek apakah cta_text sendiri berupa nomor telepon
    const textDigits = text.replace(/[^0-9+]/g, "");
    const isTextPhone = /^(\+?62|08)[0-9]{8,15}$/.test(textDigits);

    // Cek apakah cta_url berupa nomor telepon atau tautan WA
    const urlDigits = rawUrl.replace(/[^0-9+]/g, "");
    const isUrlPhone = /^(\+?62|08)[0-9]{8,15}$/.test(urlDigits);
    const isWaLink = rawUrl.includes("wa.me") || rawUrl.includes("whatsapp.com");

    // Satu isi pesan untuk semua promo; nama promo diambil dari data promo.
    const message = encodeURIComponent(promoWhatsAppMessage(promo.title));

    if (isUrlPhone || isWaLink) {
        const phone = waNumber(urlDigits);
        const href =
            isWaLink && rawUrl.startsWith("http")
                ? rawUrl.includes("?")
                    ? `${rawUrl}&text=${message}`
                    : `${rawUrl}?text=${message}`
                : `https://wa.me/${phone}?text=${message}`;
        return {
            text: isTextPhone ? "Hubungi via WhatsApp" : text,
            href,
            isExternal: true,
            isWhatsApp: true,
        };
    }

    if (!rawUrl && isTextPhone) {
        return {
            text: "Hubungi via WhatsApp",
            href: promoWhatsAppUrl(textDigits, promo.title) || route("contact"),
            isExternal: true,
            isWhatsApp: true,
        };
    }

    if (rawUrl) {
        if (rawUrl.startsWith("tel:") || rawUrl.startsWith("mailto:")) {
            return { text, href: rawUrl, isExternal: true, isWhatsApp: false };
        }
        if (/^https?:\/\//i.test(rawUrl)) {
            const isExt = typeof window !== "undefined" ? !rawUrl.includes(window.location.hostname) : true;
            return { text, href: rawUrl, isExternal: isExt, isWhatsApp: false };
        }
        return { text, href: rawUrl, isExternal: false, isWhatsApp: false };
    }

    // Fallback WhatsApp resmi: CTA promo harus membuka percakapan langsung.
    const waHref = promoWhatsAppUrl(whatsappNumber, promo.title);
    if (waHref) {
        return {
            text,
            href: waHref,
            isExternal: true,
            isWhatsApp: true,
        };
    }

    // Tanpa nomor terkonfigurasi, tetap arahkan ke halaman Kontak NDS.
    return {
        text,
        href: route("contact"),
        isExternal: false,
        isWhatsApp: false,
    };
}

/**
 * Hitung sisa waktu promo dari end_date. Tanggal tanpa jam dihitung sampai
 * akhir hari tersebut, sesuai cara Admin mengisi masa berlaku.
 */
export function getPromoCountdown(promo: PromoItem, now: number = Date.now()): string | null {
    if (!promo.end_date) return null;
    const parts = promo.end_date.split("T")[0].split("-");
    const end = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 23, 59, 59);
    if (isNaN(end.getTime())) return null;

    const diff = end.getTime() - now;
    if (diff <= 0) return "Promo berakhir";

    const hours = diff / (1000 * 60 * 60);
    if (hours < 1) return "Kurang dari 1 jam lagi";
    if (hours < 24) {
        const h = Math.floor(hours);
        const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        return m > 0 ? `Sisa ${h} jam ${m} menit` : `Sisa ${h} jam`;
    }

    const days = Math.floor(hours / 24);
    return days <= 1 ? "Sisa 1 hari" : `Sisa ${days} hari`;
}

// Satu timer per kartu, cukup presisi menit. Timer membersihkan diri saat kartu
// dilepas (pindah halaman / pagination).
export function usePromoNow(): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 60000);
        return () => window.clearInterval(timer);
    }, []);
    return now;
}

interface PromoCardProps {
    promo: PromoItem;
    isFeatured?: boolean;
    isPreview?: boolean;
    className?: string;
    /** Varian gelap dipertahankan untuk pemakaian lama; halaman publik memakai "light". */
    variant?: "dark" | "light";
}

const TONES = {
    light: {
        surface: "border-border-soft bg-white shadow-subtle",
        hover: "hover:border-primary/30",
        media: "bg-light-gray",
        mediaNote: "text-slate",
        category: "text-tech-blue",
        title: "text-navy",
        divider: "border-border-soft",
        price: "text-navy",
        originalPrice: "text-slate line-through",
        savings: "text-crimson-dark",
        validity: "text-body-text",
        cta: "text-navy group-hover:text-primary",
    },
    dark: {
        surface: "border-white/15 bg-navy shadow-subtle",
        hover: "hover:border-white/35",
        media: "bg-deep-navy",
        mediaNote: "text-white/70",
        category: "text-electric-light",
        title: "text-white",
        divider: "border-white/15",
        price: "text-white",
        originalPrice: "text-white/70 line-through",
        savings: "text-white",
        validity: "text-white/70",
        cta: "text-white group-hover:text-electric-light",
    },
} as const;

type PromoTone = (typeof TONES)[keyof typeof TONES];

// Panel media berkunci 4:3 agar baris gambar semua kartu sejajar dan tinggi
// kartu tetap pendek. Poster tetap object-contain supaya teks dan harga di
// dalam artwork Admin tidak terpotong; padding tipis hanya memberi bingkai.
function PromoMedia({ src, alt, tone }: { src: string | undefined; alt: string; tone: PromoTone }) {
    const [failed, setFailed] = useState(false);

    if (!src || failed) {
        return (
            <div className={`flex aspect-[4/3] w-full items-center justify-center border-b border-border-soft/60 px-3 ${tone.media}`}>
                <span className={`text-center text-[11px] font-medium ${tone.mediaNote}`}>
                    Gambar promo belum tersedia
                </span>
            </div>
        );
    }

    return (
        <div className={`relative aspect-[4/3] w-full overflow-hidden border-b border-border-soft/60 ${tone.media}`}>
            <img
                src={src}
                alt={alt}
                loading="lazy"
                onError={() => setFailed(true)}
                className="h-full w-full object-contain p-3 transition-transform duration-300 group-hover:scale-[1.02]"
            />
        </div>
    );
}

function PromoContent({ promo, tone }: { promo: PromoItem; tone: PromoTone }) {
    const category = getPromoCategory(promo);
    const pricing = getPromoPricingInfo(promo);
    const validity = getPromoValidityStatus(promo);
    const now = usePromoNow();
    const countdown = getPromoCountdown(promo, now);

    return (
        <div className="flex flex-1 flex-col p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className={`text-[10px] font-bold uppercase tracking-[0.08em] ${tone.category}`}>
                    {category}
                </span>
                {validity.urgencyBadge && (
                    <span
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] ${validity.urgencyBadge.className}`}
                    >
                        <Clock className={`h-2.5 w-2.5 shrink-0 ${validity.urgencyBadge.iconClassName}`} aria-hidden="true" />
                        {validity.urgencyBadge.label}
                    </span>
                )}
            </div>

            <h3
                className={`mt-2 line-clamp-2 text-sm font-bold leading-snug tracking-[-0.02em] sm:text-[15px] ${tone.title} transition-colors group-hover:text-primary`}
            >
                {promo.title}
            </h3>

            {/* Deskripsi promo hanya tampil di popup detail, bukan di kartu. */}

            {/* Harga dan CTA dikunci ke dasar kartu agar sejajar walau judul,
                deskripsi, atau harga antar kartu berbeda panjangnya. */}
            <div className="mt-auto pt-3">
                {pricing.hasPricing && (
                    <div>
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span
                                className={`text-base font-bold tracking-tight tabular-nums sm:text-[17px] ${tone.price}`}
                            >
                                {formatRupiah(pricing.finalPrice ?? pricing.originalPrice)}
                            </span>
                            {pricing.originalPrice !== null &&
                                pricing.finalPrice !== null &&
                                pricing.originalPrice > pricing.finalPrice && (
                                    <span className={`text-[11px] font-medium ${tone.originalPrice}`}>
                                        {formatRupiah(pricing.originalPrice)}
                                    </span>
                                )}
                        </div>
                        {pricing.savingsAmount !== null && pricing.savingsAmount > 0 ? (
                            <div className="mt-1">
                                <span className="inline-flex items-center rounded border border-crimson/15 bg-crimson-tint px-1.5 py-0.5 text-[10px] font-bold text-crimson-dark">
                                    Hemat {formatRupiah(pricing.savingsAmount)}
                                </span>
                            </div>
                        ) : pricing.discountPercentage !== null && pricing.discountPercentage > 0 ? (
                            <div className="mt-1">
                                <span className="inline-flex items-center rounded border border-crimson/15 bg-crimson-tint px-1.5 py-0.5 text-[10px] font-bold text-crimson-dark">
                                    Diskon {pricing.discountPercentage}%
                                </span>
                            </div>
                        ) : null}
                    </div>
                )}

                <div
                    className={`mt-3 flex flex-col gap-1.5 border-t pt-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${tone.divider}`}
                >
                    <div className={`flex min-w-0 items-center gap-1 text-[10px] ${tone.validity}`}>
                        <Clock className="h-3 w-3 shrink-0 text-slate" aria-hidden="true" />
                        <span className="truncate">{countdown ?? validity.dateLabel}</span>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold ${tone.cta}`}>
                        Lihat Detail
                        <ArrowRight
                            className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5"
                            aria-hidden="true"
                        />
                    </span>
                </div>
            </div>
        </div>
    );
}

export function PromoCard({
    promo,
    isFeatured = false,
    isPreview = false,
    className = "",
    variant = "light",
}: PromoCardProps) {
    const tone = TONES[variant];
    const imageSrc = getPromoImageSrc(promo);
    const clickable = !isPreview;
    // Seluruh permukaan kartu menjadi satu tautan ke halaman detail promo
    // (URL /promo/{slug}); modal detail terbuka otomatis di sana. Mode
    // preview di Admin Panel tidak bisa diklik.
    const surfaceClass = `group relative mx-auto flex h-full w-full max-w-[420px] flex-col overflow-hidden rounded-xl border transition-colors duration-300 ${tone.surface} ${
        clickable ? `cursor-pointer ${tone.hover}` : ""
    } ${isFeatured ? "ring-1 ring-primary/20" : ""} ${className}`;
    const focusClass =
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";

    const body = (
        <>
            <PromoMedia key={imageSrc ?? "tanpa-gambar"} src={imageSrc} alt={promo.title} tone={tone} />
            <PromoContent promo={promo} tone={tone} />
        </>
    );

    if (clickable) {
        return (
            <Link
                href={route("promo.show", promo.slug)}
                data-promo-id={promo.id}
                data-promo-card
                aria-label={`Lihat detail promo ${promo.title}`}
                className={`${surfaceClass} ${focusClass}`}
            >
                {body}
            </Link>
        );
    }

    return (
        <article data-promo-id={promo.id} data-promo-card className={surfaceClass}>
            {body}
        </article>
    );
}

/**
 * Kartu Kampanye Horizontal Editorial (Single Promo Layout — Solusi F-07)
 * Menampilkan poster kampanye utuh di satu sisi dan rincian penawaran di sisi lain
 * dengan proporsi yang seimbang, tanpa whitespace berlebih.
 */
export function PromoHorizontalCard({
    promo,
    isPreview = false,
    className = "",
    variant = "light",
}: PromoCardProps) {
    const tone = TONES[variant];
    const imageSrc = getPromoImageSrc(promo);
    const category = getPromoCategory(promo);
    const pricing = getPromoPricingInfo(promo);
    const validity = getPromoValidityStatus(promo);
    const now = usePromoNow();
    const countdown = getPromoCountdown(promo, now);
    const clickable = !isPreview;
    const [failed, setFailed] = useState(false);

    const surfaceClass = `group relative flex w-full flex-col overflow-hidden rounded-xl border transition-all duration-300 md:flex-row md:items-stretch ${tone.surface} ${
        clickable ? `cursor-pointer ${tone.hover}` : ""
    } ${className}`;
    const focusClass =
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2";

    const body = (
        <>
            {/* Sisi Visual: Menampilkan poster / artwork asli tanpa terpotong */}
            <div
                className={`relative flex w-full shrink-0 items-center justify-center overflow-hidden border-b p-6 sm:p-8 md:w-5/12 md:border-b-0 md:border-r lg:w-1/2 lg:p-10 ${tone.media} ${tone.divider}`}
            >
                <div className="flex aspect-[16/10] sm:aspect-[4/3] md:aspect-auto md:h-full w-full max-h-[320px] md:max-h-[360px] items-center justify-center">
                    {imageSrc && !failed ? (
                        <img
                            src={imageSrc}
                            alt={promo.title}
                            loading="lazy"
                            onError={() => setFailed(true)}
                            className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                    ) : (
                        <span className={`text-xs font-medium ${tone.mediaNote}`}>
                            Gambar promo belum tersedia
                        </span>
                    )}
                </div>
            </div>

            {/* Sisi Informasi Kampanye Editorial */}
            <div className="flex flex-1 flex-col justify-between p-6 sm:p-8 lg:p-10">
                <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <span className={`text-xs font-bold uppercase tracking-[0.1em] ${tone.category}`}>
                            {category}
                        </span>
                        {validity.urgencyBadge && (
                            <span
                                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${validity.urgencyBadge.className}`}
                            >
                                <Clock className={`h-3 w-3 shrink-0 ${validity.urgencyBadge.iconClassName}`} aria-hidden="true" />
                                {validity.urgencyBadge.label}
                            </span>
                        )}
                    </div>

                    <h3
                        className={`mt-3 text-xl font-extrabold leading-tight tracking-tight sm:text-2xl lg:text-3xl ${tone.title} transition-colors group-hover:text-primary`}
                    >
                        {promo.title}
                    </h3>

                </div>

                <div className={`mt-8 border-t pt-6 ${tone.divider}`}>
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            {pricing.hasPricing && (
                                <div>
                                    {pricing.originalPrice !== null &&
                                        pricing.finalPrice !== null &&
                                        pricing.originalPrice > pricing.finalPrice && (
                                            <p className={`text-xs font-medium ${tone.originalPrice}`}>
                                                {formatRupiah(pricing.originalPrice)}
                                            </p>
                                        )}
                                    <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                                        <span
                                            className={`text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl ${tone.price}`}
                                        >
                                            {formatRupiah(pricing.finalPrice ?? pricing.originalPrice)}
                                        </span>
                                        {pricing.savingsAmount !== null && pricing.savingsAmount > 0 ? (
                                            <span className="inline-flex items-center rounded-md border border-crimson/15 bg-crimson-tint px-2.5 py-1 text-xs font-bold text-crimson-dark">
                                                Hemat {formatRupiah(pricing.savingsAmount)}
                                            </span>
                                        ) : pricing.discountPercentage !== null && pricing.discountPercentage > 0 ? (
                                            <span className="inline-flex items-center rounded-md border border-crimson/15 bg-crimson-tint px-2.5 py-1 text-xs font-bold text-crimson-dark">
                                                Diskon {pricing.discountPercentage}%
                                            </span>
                                        ) : null}
                                    </div>
                                </div>
                            )}

                            <div className={`mt-3 flex items-center gap-1.5 text-xs ${tone.validity}`}>
                                <Clock className="h-3.5 w-3.5 shrink-0 text-slate" aria-hidden="true" />
                                <span>{countdown ?? validity.dateLabel}</span>
                            </div>
                        </div>

                        <div className="shrink-0">
                            <span
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white shadow-subtle transition-all duration-200 group-hover:bg-primary-hover sm:w-auto"
                            >
                                Lihat Penawaran
                                <ArrowRight
                                    className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                                    aria-hidden="true"
                                />
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </>
    );

    if (clickable) {
        return (
            <Link
                href={route("promo.show", promo.slug)}
                data-promo-id={promo.id}
                data-promo-card
                aria-label={`Lihat detail promo ${promo.title}`}
                className={`${surfaceClass} ${focusClass}`}
            >
                {body}
            </Link>
        );
    }

    return (
        <article data-promo-id={promo.id} data-promo-card className={surfaceClass}>
            {body}
        </article>
    );
}

/**
 * Katalog promo: menampilkan kartu promo dalam grid responsif dengan desain
 * kartu katalog editorial (artwork di atas, judul, deskripsi, harga, dan CTA di bawah).
 */
export function PromoCollection({
    promos,
    className = "",
    layout = "grid",
}: {
    promos: PromoItem[];
    className?: string;
    layout?: "auto" | "horizontal" | "grid";
}) {
    if (promos.length === 0) return null;

    // Layout horizontal khusus hanya jika secara eksplisit diminta (mis. banner fitur khusus)
    if (promos.length === 1 && (layout === "horizontal" || layout === "auto")) {
        return (
            <div className={`w-full ${className}`}>
                <PromoHorizontalCard promo={promos[0]} variant="light" />
            </div>
        );
    }

    // 1 Promo dalam grid katalog: gunakan kartu katalog standar dalam slot kolom yang proporsional
    if (promos.length === 1) {
        return (
            <div
                className={`grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 lg:gap-5 ${className}`}
            >
                <PromoCard promo={promos[0]} variant="light" />
            </div>
        );
    }

    // 2 Promo: Grid 2 kolom seimbang
    if (promos.length === 2) {
        return (
            <div
                className={`grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 lg:gap-5 ${className}`}
            >
                {promos.map((promo) => (
                    <PromoCard key={promo.id} promo={promo} variant="light" />
                ))}
            </div>
        );
    }

    // 3 atau lebih promo: Grid responsif standar
    return (
        <div
            className={`grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 lg:gap-5 ${className}`}
        >
            {promos.map((promo) => (
                <PromoCard key={promo.id} promo={promo} variant="light" />
            ))}
        </div>
    );
}