import React, { useState } from "react";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { ChevronRight } from "lucide-react";
import { Spotlight } from "@/Components/ui/Spotlight";
import { useHeroAnimation } from "@/hooks/useGsap";

/**
 * Shared Hero sizing & spacing standard for public inner-pages.
 * Standardized across 1440px, 1024px, 768px, 430px, 390px, 375px:
 * - Desktop (>= 1024px): min-h-[27rem] (432px), pt-32 pb-16
 * - Tablet (>= 640px): sm:min-h-[23rem] (368px), sm:pt-28 sm:pb-14
 * - Mobile (< 640px): min-h-[20rem] (320px), pt-24 pb-12
 * - Vertically centered flex alignment to maintain exact geometry regardless of text length
 */
export const pageHeroSectionClass =
    "relative flex min-h-[20rem] items-center overflow-hidden bg-navy pt-24 pb-12 sm:min-h-[23rem] sm:pt-28 sm:pb-14 lg:min-h-[27rem] lg:pt-32 lg:pb-16";

export const pageHeroTitleClass =
    "text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-[-0.025em] leading-[1.15] text-white text-balance";

export const pageHeroDescriptionClass =
    "text-sm sm:text-base lg:text-lg leading-relaxed text-white/80 max-w-2xl text-pretty";

export const pageHeroBreadcrumbNavClass =
    "flex flex-wrap items-center gap-2 text-xs font-semibold text-white/70 sm:text-sm";

export interface PageHeroBreadcrumbItem {
    label: string;
    href?: string;
}

export interface PageHeroProps {
    title: string;
    description?: string | null;
    breadcrumb?: React.ReactNode;
    breadcrumbs?: PageHeroBreadcrumbItem[];
    category?: string | null;
    metadata?: React.ReactNode;
    actions?: React.ReactNode;
    variant?: "split" | "center" | "left";
    backgroundImage?: string | null;
    className?: string;
    children?: React.ReactNode;
}

export function PageHero({
    title,
    description,
    breadcrumb,
    breadcrumbs,
    category,
    metadata,
    actions,
    variant = "split",
    backgroundImage,
    className = "",
    children,
}: PageHeroProps) {
    useHeroAnimation();
    const [bgFailed, setBgFailed] = useState(false);

    const hasBreadcrumb = Boolean(breadcrumb || (breadcrumbs && breadcrumbs.length > 0));

    return (
        <section data-page-hero className={`${pageHeroSectionClass} ${className}`}>
            {backgroundImage && !bgFailed && (
                <>
                    <img
                        src={backgroundImage}
                        alt=""
                        aria-hidden="true"
                        onError={() => setBgFailed(true)}
                        className="absolute inset-0 h-full w-full object-cover object-center"
                    />
                    <div aria-hidden="true" className="absolute inset-0 bg-navy/80" />
                </>
            )}

            <Spotlight className="-top-24 left-1/3" />

            <div className="container-nds relative z-10 w-full">
                {/* 1. Breadcrumb navigation when present */}
                {hasBreadcrumb && (
                    <div data-hero="breadcrumb" className="mb-5 sm:mb-6">
                        {breadcrumb ? (
                            breadcrumb
                        ) : (
                            <nav
                                aria-label="Navigasi Breadcrumb"
                                className={pageHeroBreadcrumbNavClass}
                            >
                                <Link
                                    href={route("home")}
                                    className="transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy rounded-sm"
                                >
                                    Beranda
                                </Link>
                                {breadcrumbs?.map((item, index) => {
                                    const isLast = index === breadcrumbs.length - 1;
                                    return (
                                        <React.Fragment key={index}>
                                            <ChevronRight className="h-3 w-3 text-white/50 shrink-0" aria-hidden="true" />
                                            {item.href && !isLast ? (
                                                <Link
                                                    href={item.href}
                                                    className="transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy rounded-sm"
                                                >
                                                    {item.label}
                                                </Link>
                                            ) : (
                                                <span className={isLast ? "font-semibold text-electric-light" : "text-white/85"}>
                                                    {item.label}
                                                </span>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </nav>
                        )}
                    </div>
                )}

                {/* 2. Category badge when present */}
                {category && (
                    <p data-hero="category" className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-electric-light">
                        {category}
                    </p>
                )}

                {/* 3. Hero content layout */}
                {variant === "center" ? (
                    <div className="mx-auto max-w-3xl text-center">
                        <h1 data-hero="title" className={`${pageHeroTitleClass} mx-auto opacity-0`}>
                            {title}
                        </h1>
                        {description && (
                            <p
                                data-hero="desc"
                                className={`${pageHeroDescriptionClass} mx-auto mt-4 sm:mt-5 opacity-0`}
                            >
                                {description}
                            </p>
                        )}
                        {actions && <div data-hero="actions" className="mt-6 flex flex-wrap justify-center gap-3.5 opacity-0">{actions}</div>}
                        {metadata && <div data-hero="meta" className="mt-6 flex flex-wrap justify-center gap-5 text-xs sm:text-sm text-white/85 opacity-0">{metadata}</div>}
                    </div>
                ) : variant === "left" ? (
                    <div className="max-w-4xl">
                        <h1 data-hero="title" className={`${pageHeroTitleClass} opacity-0`}>
                            {title}
                        </h1>
                        {description && (
                            <p
                                data-hero="desc"
                                className={`${pageHeroDescriptionClass} mt-4 sm:mt-5 opacity-0`}
                            >
                                {description}
                            </p>
                        )}
                        {actions && <div data-hero="actions" className="mt-6 flex flex-wrap gap-3.5 opacity-0">{actions}</div>}
                        {metadata && <div data-hero="meta" className="mt-6 flex flex-wrap items-center gap-5 text-xs sm:text-sm text-white/85 opacity-0">{metadata}</div>}
                    </div>
                ) : (
                    /* Default: "split" layout (About, Promo, Blog, Contact, Privacy).
                       items-center keeps the vertical midpoint of the title and the
                       description on the same line regardless of copy length. */
                    <div className="grid items-center gap-6 lg:grid-cols-12 lg:gap-10">
                        <div className={description ? "lg:col-span-7 xl:col-span-8" : "lg:col-span-12 max-w-4xl"}>
                            <h1 data-hero="title" className={`${pageHeroTitleClass} opacity-0`}>
                                {title}
                            </h1>
                            {actions && <div data-hero="actions" className="mt-6 flex flex-wrap gap-3.5 opacity-0">{actions}</div>}
                        </div>
                        {description && (
                            <div className="lg:col-span-5 xl:col-span-4">
                                <p
                                    data-hero="desc"
                                    className={`${pageHeroDescriptionClass} opacity-0`}
                                >
                                    {description}
                                </p>
                            </div>
                        )}
                    </div>
                )}

                {children}
            </div>
        </section>
    );
}
