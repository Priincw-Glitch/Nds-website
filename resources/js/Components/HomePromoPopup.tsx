import { useEffect, useState } from "react";
import { Link, usePage } from "@inertiajs/react";
import { route } from "ziggy-js";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Calendar, Clock, ExternalLink, ImageOff, MessageSquare, X } from "lucide-react";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogOverlay,
    DialogPortal,
    DialogTitle,
} from "@/Components/ui/dialog";
import { Button } from "@/Components/ui/button";
import { PromoDescription } from "@/Components/PromoDescription";
import {
    formatDate,
    formatRupiah,
    getPromoCategory,
    getPromoImageSrc,
    getPromoPricingInfo,
    getPromoValidityStatus,
    resolvePromoCta,
} from "@/Components/PromoCard";
import type { PromoItem } from "@/types";

// Popup detail promo khusus Beranda. Dipisah dari PromoDetailModal di halaman
// /promo supaya tampilan katalog tidak ikut berubah: di sini gambar dan isi
// berdampingan dengan proporsi seimbang, sementara katalog tetap memakai
// dialog bertumpuk. Seluruh isian berasal dari data promo di database; kolom
// opsional hanya muncul bila Admin mengisinya.
interface HomePromoPopupProps {
    promo: PromoItem | null;
    onClose: () => void;
}

export function HomePromoPopup({ promo, onClose }: HomePromoPopupProps) {
    const page = usePage();
    const settings = (page.props as any).settings || {};
    // Nomor resmi NDS (Pengaturan Situs), sama dengan sumber yang dipakai
    // footer dan halaman kontak. Tidak ada nomor cadangan di kode.
    const whatsappNumber = settings.contact_whatsapp || settings.contact_phone;

    const [shownPromo, setShownPromo] = useState<PromoItem | null>(promo);
    const [open, setOpen] = useState(Boolean(promo));
    const [imageFailed, setImageFailed] = useState(false);

    // Data terakhir dipertahankan selama animasi penutup agar dialog tidak
    // kosong sekejap saat ditutup, dan reset saat promo lain dibuka.
    useEffect(() => {
        if (!promo) return;
        setShownPromo(promo);
        setOpen(true);
        setImageFailed(false);
    }, [promo]);

    if (!shownPromo) return null;

    const pricing = getPromoPricingInfo(shownPromo);
    const validity = getPromoValidityStatus(shownPromo);
    const cta = resolvePromoCta(shownPromo, false, whatsappNumber);
    const imageSrc = getPromoImageSrc(shownPromo);
    const category = getPromoCategory(shownPromo);
    const hasDates = Boolean(shownPromo.start_date || shownPromo.end_date);
    const periodLabel =
        shownPromo.start_date && shownPromo.end_date
            ? `${formatDate(shownPromo.start_date)} – ${formatDate(shownPromo.end_date)}`
            : validity.dateLabel;
    const showOriginalPrice =
        pricing.originalPrice !== null &&
        pricing.finalPrice !== null &&
        pricing.originalPrice > pricing.finalPrice;
    const showDiscount =
        pricing.discountPercentage !== null && pricing.discountPercentage > 0;
    const showSavings = pricing.savingsAmount !== null && pricing.savingsAmount > 0;

    const close = () => {
        setOpen(false);
        onClose();
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) close();
            }}
        >
            <DialogPortal>
                {/* Backdrop lebih terang dari dialog katalog agar poster promo
                    tetap menonjol tanpa menggelapkan halaman di belakangnya. */}
                <DialogOverlay className="bg-navy/40 backdrop-blur-[2px]" />

                <DialogPrimitive.Content className="promo-popup-content fixed left-[50%] top-[50%] z-[70] flex max-h-[92svh] w-[92vw] max-w-4xl translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden rounded-2xl border border-border-soft bg-white p-0 shadow-modal focus:outline-none">
                    <DialogClose asChild>
                        <button
                            type="button"
                            aria-label="Tutup popup promo"
                            className="absolute right-3 top-3 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-border-soft bg-white text-navy shadow-sm transition-colors hover:bg-light-gray focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                    </DialogClose>

                    {/* Grid dikunci setinggi dialog (min-h-0 + flex-1) supaya
                        baris isi punya sisa tinggi yang pasti. Di mobile baris
                        gambar memakai tinggi otomatis dan baris isi mengisi
                        sisanya; di desktop keduanya berbagi satu baris penuh. */}
                    <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] md:grid-rows-[minmax(0,1fr)]">
                        {/* Panel gambar: poster Admin tampil utuh di atas matte
                            light-gray, jadi teks dan harga di dalam gambar tidak
                            terpotong pada rasio apa pun. */}
                        <div className="flex min-h-0 items-center justify-center overflow-hidden border-b border-border-soft bg-light-gray p-3 sm:p-5 md:border-b-0 md:border-r md:p-6 lg:p-8">
                            {imageSrc && !imageFailed ? (
                                <img
                                    src={imageSrc}
                                    alt={shownPromo.title}
                                    onError={() => setImageFailed(true)}
                                    className="mx-auto block h-auto max-h-[26svh] w-auto max-w-full object-contain sm:max-h-[30svh] md:max-h-[64svh]"
                                />
                            ) : (
                                <div className="flex h-36 w-full flex-col items-center justify-center gap-2 text-slate sm:h-44 md:h-52">
                                    <ImageOff className="h-5 w-5" aria-hidden="true" />
                                    <span className="text-[11px] font-medium text-body-text">
                                        Gambar promo belum tersedia
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Panel isi: judul, deskripsi, harga, masa berlaku, dan
                            satu aksi utama yang rata penuh. Panel ini satu-satunya
                            area scroll agar seluruh konten terjangkau. */}
                        <div className="flex min-h-0 flex-col overflow-y-auto overflow-x-hidden overscroll-contain p-5 text-left sm:p-6 lg:p-8">
                            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-tech-blue">
                                {category}
                            </p>

                            <DialogTitle className="mt-2 text-balance pr-8 text-[22px] font-extrabold leading-[1.15] tracking-[-0.02em] text-navy sm:text-[26px]">
                                {shownPromo.title}
                            </DialogTitle>

                            <DialogDescription asChild>
                                <div
                                    className={
                                        shownPromo.description
                                            ? "mt-3 text-sm leading-relaxed text-body-text"
                                            : "sr-only"
                                    }
                                >
                                    {shownPromo.description ? (
                                        <PromoDescription text={shownPromo.description} />
                                    ) : (
                                        `Detail promo ${shownPromo.title}`
                                    )}
                                </div>
                            </DialogDescription>

                            {pricing.hasPricing && (
                                <div className="mt-6 border-t border-border-soft pt-5">
                                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1.5">
                                        <span className="text-[24px] font-extrabold tracking-tight tabular-nums text-navy sm:text-[28px]">
                                            {formatRupiah(
                                                pricing.finalPrice ?? pricing.originalPrice
                                            )}
                                        </span>
                                        {showOriginalPrice && (
                                            <span className="text-sm font-medium text-slate line-through">
                                                {formatRupiah(pricing.originalPrice)}
                                            </span>
                                        )}
                                        {showDiscount && (
                                            <span className="inline-flex items-center rounded-md bg-crimson-tint px-2 py-0.5 text-xs font-bold text-crimson-dark">
                                                Diskon {pricing.discountPercentage}%
                                            </span>
                                        )}
                                    </div>

                                    {/* Hemat hanya tampil bila belum terwakili badge diskon */}
                                    {showSavings && !showDiscount && (
                                        <p className="mt-1.5 text-xs font-semibold text-crimson-dark">
                                            Hemat {formatRupiah(pricing.savingsAmount)}
                                        </p>
                                    )}
                                </div>
                            )}

                            {(hasDates || validity.urgencyBadge) && (
                                <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-body-text">
                                    {hasDates && (
                                        <span className="inline-flex items-center gap-1.5">
                                            <Calendar
                                                className="h-3.5 w-3.5 shrink-0 text-slate"
                                                aria-hidden="true"
                                            />
                                            <span>{periodLabel}</span>
                                        </span>
                                    )}
                                    {validity.urgencyBadge && (
                                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-white px-2.5 py-1 font-semibold text-navy">
                                            <Clock
                                                className="h-3 w-3 shrink-0 text-tech-blue"
                                                aria-hidden="true"
                                            />
                                            {validity.urgencyBadge.label}
                                        </span>
                                    )}
                                </div>
                            )}

                            <div className="mt-7">
                                {cta.isExternal ? (
                                    <Button asChild className="w-full">
                                        <a
                                            href={cta.href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            <span>{cta.text}</span>
                                            {cta.isWhatsApp ? (
                                                <MessageSquare className="h-4 w-4 shrink-0" />
                                            ) : (
                                                <ExternalLink className="h-4 w-4 shrink-0" />
                                            )}
                                        </a>
                                    </Button>
                                ) : (
                                    <Button asChild className="w-full">
                                        <Link href={cta.href || route("contact")}>
                                            <span>{cta.text}</span>
                                        </Link>
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                </DialogPrimitive.Content>
            </DialogPortal>
        </Dialog>
    );
}
