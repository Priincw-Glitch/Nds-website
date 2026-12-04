import { useEffect, useState } from "react";
import { Calendar, Clock, ExternalLink, MessageSquare, X } from "lucide-react";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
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

// Detail promo dipakai di Beranda dan halaman Promo. Seluruh isian berasal dari
// data Admin; kolom opsional hanya muncul bila datanya tersedia. Data terakhir
// dipertahankan selama animasi penutup agar modal tidak tiba-tiba kosong.
interface PromoDetailModalProps {
    promo: PromoItem | null;
    onClose: () => void;
    related?: PromoItem[];
}

export function PromoDetailModal({ promo, onClose, related = [] }: PromoDetailModalProps) {
    const [shownPromo, setShownPromo] = useState<PromoItem | null>(promo);
    // Tutup secara optimistik: dialog hilang seketika saat pengguna menutup,
    // tanpa menunggu navigasi kembali ke /promo selesai (di koneksi lambat
    // respons bisa terlambat). State ini direset saat promo baru dibuka.
    const [suppress, setSuppress] = useState(false);

    useEffect(() => {
        if (promo) setSuppress(false);
        if (promo) setShownPromo(promo);
    }, [promo]);

    if (!shownPromo) return null;

    const pricing = getPromoPricingInfo(shownPromo);
    const validity = getPromoValidityStatus(shownPromo);
    const cta = resolvePromoCta(shownPromo);
    const imageSrc = getPromoImageSrc(shownPromo);
    const category = getPromoCategory(shownPromo);
    const hasDates = Boolean(shownPromo.start_date || shownPromo.end_date);
    const periodLabel = shownPromo.start_date && shownPromo.end_date
        ? `${formatDate(shownPromo.start_date)} s/d ${formatDate(shownPromo.end_date)}`
        : validity.dateLabel;
    const relatedPromos = related.filter((item) => item.id !== shownPromo.id).slice(0, 3);

    return (
        <Dialog
            open={!!promo && !suppress}
            onOpenChange={(open) => { if (!open) { setSuppress(true); onClose(); } }}
        >
            <DialogContent className="z-[60] flex max-h-[90svh] w-[92vw] max-w-xl flex-col gap-0 overflow-hidden rounded-xl border border-border-soft p-0 shadow-modal [&>button:last-child]:hidden">
                <DialogClose asChild>
                    <button
                        type="button"
                        aria-label="Tutup detail promo"
                        className="absolute right-3 top-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-border-soft bg-white text-navy shadow-sm transition-colors hover:bg-light-gray focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                </DialogClose>

                {/* Panel atas: gambar promo tampil utuh dengan rasio asli, tinggi
                    dibatasi agar judul dan harga tetap terlihat tanpa scroll. */}
                <div className="flex w-full shrink-0 items-center justify-center border-b border-border-soft bg-light-gray">
                    {imageSrc ? (
                        <img
                            src={imageSrc}
                            alt=""
                            aria-hidden="true"
                            className="block h-auto max-h-[40svh] w-full object-contain"
                        />
                    ) : (
                        // Tanpa gambar dari Admin: panel netral polos, tanpa teks.
                        <span aria-hidden="true" className="block h-40 w-full bg-light-gray sm:h-52" />
                    )}
                </div>

                {/* Informasi promo: judul, deskripsi, harga, diskon, masa berlaku */}
                <div className="flex flex-1 flex-col overflow-y-auto p-5 text-left sm:p-7">
                    <span className="mb-1.5 line-clamp-1 text-xs font-semibold text-tech-blue">
                        {category}
                    </span>
                    <DialogTitle className="heading-3 text-balance">
                        {shownPromo.title}
                    </DialogTitle>

                    <DialogDescription asChild>
                        <div
                            className={
                                shownPromo.description
                                    ? "mt-3 text-sm leading-relaxed text-body-text sm:text-[15px]"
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
                        <div className="mt-5 rounded-xl border border-border-soft bg-light-gray p-4">
                            <dl className="space-y-2.5 text-sm">
                                {pricing.originalPrice !== null && (
                                    <div className="flex items-center justify-between gap-3">
                                        <dt className="text-body-text">Harga Normal</dt>
                                        <dd
                                            className={
                                                pricing.finalPrice !== null && pricing.finalPrice < pricing.originalPrice
                                                    ? "font-medium text-body-text line-through"
                                                    : "font-semibold text-navy"
                                            }
                                        >
                                            {formatRupiah(pricing.originalPrice)}
                                        </dd>
                                    </div>
                                )}

                                {pricing.combinedBadge && (
                                    <div className="flex items-center justify-between gap-3">
                                        <dt className="text-body-text">Diskon</dt>
                                        <dd className="inline-flex items-center rounded-md border border-crimson/15 bg-crimson-tint px-2 py-0.5 text-xs font-bold text-crimson-dark">
                                            {pricing.combinedBadge}
                                        </dd>
                                    </div>
                                )}

                                {pricing.finalPrice !== null && (
                                    <div className="flex items-center justify-between gap-3 border-t border-dashed border-border-soft pt-2.5">
                                        <dt className="font-semibold text-navy">Harga Promo</dt>
                                        <dd className="text-xl font-bold tracking-tight tabular-nums text-navy">
                                            {formatRupiah(pricing.finalPrice)}
                                        </dd>
                                    </div>
                                )}
                            </dl>
                        </div>
                    )}

                    {hasDates && (
                        <div className="mt-5 rounded-xl border border-border-soft bg-light-gray p-4">
                            <div className="flex items-start justify-between gap-3">
                                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy">
                                    <Calendar className="h-4 w-4 shrink-0 text-tech-blue" aria-hidden="true" />
                                    Masa Berlaku
                                </span>
                                <span className="text-right text-sm text-body-text">{periodLabel}</span>
                            </div>
                            {validity.urgencyBadge && (
                                <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-white px-2.5 py-1 text-xs font-semibold text-navy">
                                    <Clock className="h-3 w-3 shrink-0 text-tech-blue" aria-hidden="true" />
                                    {validity.urgencyBadge.label}
                                </span>
                            )}
                        </div>
                    )}

                    {/* CTA mengikuti tautan promo di Admin; bila kosong, jatuh ke halaman kontak */}
                    <div className="mt-7">
                        {cta.isExternal ? (
                            <Button asChild className="w-full">
                                <a href={cta.href} target="_blank" rel="noopener noreferrer">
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

                    {relatedPromos.length > 0 && (
                        <div className="mt-7 border-t border-border-soft pt-5">
                            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-body-text">
                                Promo lainnya
                            </p>
                            <ul className="space-y-2">
                                {relatedPromos.map((item) => (
                                    <li key={item.id}>
                                        <Link
                                            href={route("promo.show", item.slug)}
                                            className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border-soft px-3.5 py-2 text-sm font-semibold text-navy transition-colors hover:border-primary/40 hover:bg-electric-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                        >
                                            <span className="line-clamp-1">{item.title}</span>
                                            <span className="shrink-0 text-xs font-medium text-body-text">
                                                {getPromoCategory(item)}
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}