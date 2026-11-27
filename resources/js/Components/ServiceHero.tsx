import { useState } from "react";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { ChevronRight } from "lucide-react";
import { Button } from "@/Components/ui/button";
import {
    pageHeroBreadcrumbNavClass,
    pageHeroDescriptionClass,
    pageHeroSectionClass,
    pageHeroTitleClass,
} from "@/Components/PageHero";
import { Spotlight } from "@/Components/ui/Spotlight";
import type { ServiceItem } from "@/types";

/*
 * Header detail layanan dipakai bersama oleh semua layanan, termasuk
 * Web Development, agar tinggi, overlay, tipografi, dan tombolnya identik.
 * Judul, deskripsi, dan CTA bisa datang dari kolom hero_* layanan; bila
 * kosong, komponen memakai fallback bawaan agar data lama tetap tampil.
 */
export function ServiceHero({
    service,
    backgroundImage,
    description,
    secondaryHref,
    breadcrumbLabel,
    breadcrumbHref,
    layout = "full",
    ctaLabel,
    ctaHref,
    secondaryLabel,
}: {
    service: ServiceItem;
    backgroundImage?: string | null;
    description?: string | null;
    secondaryHref: string;
    breadcrumbLabel?: string;
    breadcrumbHref?: string;
    /** `full` = gambar selebar layar; `split` = teks di kiri, panel gambar kanan. */
    layout?: "full" | "split";
    ctaLabel?: string | null;
    ctaHref?: string | null;
    secondaryLabel?: string | null;
}) {
    const [imageFailed, setImageFailed] = useState(false);
    const categoryLabel = breadcrumbLabel || service.category?.name || "Layanan";
    const split = layout === "split" && !imageFailed && !!backgroundImage;

    const actions = (
        <div data-hero="actions" className="mt-6 flex flex-wrap gap-3.5">
            <Button asChild variant="primaryOnDark" size="lg" className="font-semibold">
                {ctaHref && ctaHref.startsWith("/") ? (
                    <Link href={ctaHref}>
                        <span>{ctaLabel || "Konsultasi Layanan Ini"}</span>
                    </Link>
                ) : (
                    // Tanpa URL khusus dari admin, CTA membawa slug layanan agar
                    // pilihan "Bidang layanan" pada formulir sudah terisi.
                    <a href={ctaHref || route("contact", { service: service.slug })}>
                        <span>{ctaLabel || "Konsultasi Layanan Ini"}</span>
                    </a>
                )}
            </Button>
            <Button asChild variant="outlineLight" size="lg" className="font-semibold">
                <a href={secondaryHref}>
                    <span>{secondaryLabel || "Lihat Cakupan & Alur"}</span>
                </a>
            </Button>
        </div>
    );

    return (
        <section data-page-hero className={pageHeroSectionClass}>
            {backgroundImage && !imageFailed && !split && (
                <>
                    <img
                        src={backgroundImage}
                        alt=""
                        aria-hidden="true"
                        onError={() => setImageFailed(true)}
                        className="absolute inset-0 h-full w-full object-cover object-center"
                    />
                    <div aria-hidden="true" className="absolute inset-0 bg-navy/80" />
                </>
            )}
            <Spotlight className="-top-24 left-1/3" />

            <div className="container-nds relative z-10 w-full">
                <nav
                    aria-label="Navigasi Breadcrumb"
                    className={`mb-5 sm:mb-6 ${pageHeroBreadcrumbNavClass}`}
                >
                    <Link href={route("home")} className="transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy rounded-sm">
                        Beranda
                    </Link>
                    <ChevronRight className="h-3 w-3 text-white/50 shrink-0" aria-hidden="true" />
                    {breadcrumbHref ? (
                        <Link href={breadcrumbHref} className="text-white/85 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy rounded-sm">
                            {categoryLabel}
                        </Link>
                    ) : (
                        <span className="text-white/85">{categoryLabel}</span>
                    )}
                    <ChevronRight className="h-3 w-3 text-white/50 shrink-0" aria-hidden="true" />
                    <span className="font-semibold text-electric-light">{service.name}</span>
                </nav>

                <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
                    <div>
                        <h1 data-hero="title" className={`${pageHeroTitleClass} opacity-0`}>
                            {service.hero_title || service.name}
                        </h1>
                        {split && (
                            <>
                                {description && (
                                    <p
                                        data-hero="desc"
                                        className={`${pageHeroDescriptionClass} mt-6 max-w-md opacity-0`}
                                    >
                                        {description}
                                    </p>
                                )}
                                {actions}
                            </>
                        )}
                    </div>

                    {split && backgroundImage && (
                        <div className="relative hidden aspect-[4/3] overflow-hidden rounded-xl border border-white/15 lg:block">
                            <img
                                src={backgroundImage}
                                alt={`Ilustrasi layanan ${service.name}`}
                                onError={() => setImageFailed(true)}
                                className="h-full w-full object-cover"
                            />
                        </div>
                    )}

                    {!split && (
                        <div>
                            {description && (
                                <p data-hero="desc" className={`${pageHeroDescriptionClass} max-w-md opacity-0`}>
                                    {description}
                                </p>
                            )}
                            {actions}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
