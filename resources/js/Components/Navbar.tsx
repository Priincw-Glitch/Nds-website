import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, usePage } from "@inertiajs/react";
import { route } from "ziggy-js";
import { Menu, X, ChevronDown, UserRound, Phone } from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { logoUrl } from "@/utils/assets";

interface NavService {
    id: number;
    name: string;
    slug: string;
    icon?: string | null;
    category?: { id: number; name: string; slug: string } | null;
}

interface NavServiceGroup {
    slug: string;
    name: string;
    items: NavService[];
}

// Mengelompokkan layanan sesuai kategori resmi
function groupServices(services: NavService[]): NavServiceGroup[] {
    const groups: NavServiceGroup[] = [];

    services.forEach((service) => {
        const slug = service.category?.slug || "lainnya";
        const name = service.category?.name || "Layanan Solusi";
        let group = groups.find((item) => item.slug === slug);

        if (!group) {
            group = { slug, name, items: [] };
            groups.push(group);
        }

        group.items.push(service);
    });

    return groups;
}

const SOLID_SCROLL_AT = 32;
const CLEAR_SCROLL_AT = 12;

// Ukuran logo default. Admin dapat mengubahnya di Pengaturan Situs; angka ini
// juga dipakai pratinjau langsung agar tampilannya sama dengan navbar asli.
const LOGO_HEIGHT_DEFAULT = 40;
const LOGO_HEIGHT_MOBILE_DEFAULT = 32;
const LOGO_HEIGHT_MIN = 20;
const LOGO_HEIGHT_MAX = 48;

/**
 * Mode pratinjau untuk Pengaturan Situs. Komponen navbar yang sama dipakai di
 * preview, hanya posisi (fixed → relative), breakpoint, dan sumber logo yang
 * dioper dari form admin.
 */
export interface NavbarPreviewConfig {
    mode: "desktop" | "mobile";
    scrolled: boolean;
    logoHeight?: number;
    mobileLogoHeight?: number;
    logoSrc?: string;
}

function clampLogoHeight(value: unknown, fallback: number) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
    return Math.min(Math.max(parsed, LOGO_HEIGHT_MIN), LOGO_HEIGHT_MAX);
}

const DARK_HERO_PAGES = new Set([
    "Home",
    "About",
    "ServiceDetail",
    "Blog",
    "BlogDetail",
    "Contact",
    "Promo",
    "Privacy",
]);

// Garis indikator digambar satu kali di level menu (bukan per tautan) supaya
// hanya ada satu indikator dan perpindahannya bisa dianimasikan.
function navLinkClass(active: boolean, onDark: boolean) {
    const focus = onDark
        ? "focus-visible:ring-focus-ring-on-dark focus-visible:ring-offset-navy"
        : "focus-visible:ring-primary focus-visible:ring-offset-white";
    const state = active
        ? `font-semibold ${onDark ? "text-white" : "text-primary"}`
        : `font-medium ${onDark ? "text-white/85 hover:text-white" : "text-navy/80 hover:text-primary"}`;
    return `relative flex items-center rounded-md px-3 text-sm transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${focus} ${state}`;
}

export function Navbar({ preview }: { preview?: NavbarPreviewConfig } = {}) {
    const page = usePage();
    const url = page.url;
    const settings = (page.props as any).settings || {};
    const auth = (page.props as any).auth;
    const navServices = ((page.props as any).navServices || []) as NavService[];
    const serviceGroups = useMemo(() => groupServices(navServices), [navServices]);
    const reduceMotion = useReducedMotion();

    const user = auth?.user;
    const userHref = user
        ? user.role === "admin"
            ? route("admin.dashboard")
            : route("customer.dashboard")
        : route("login");
    const userLabel = user ? (user.role === "admin" ? "Dashboard" : "Akun") : "Masuk";

    const [servicesOpen, setServicesOpen] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [mobileServicesOpen, setMobileServicesOpen] = useState(false);
    const [scrollState, setScrollState] = useState(
        () => typeof window !== "undefined" && window.scrollY > SOLID_SCROLL_AT
    );
    // Pratinjau memakai status gulir pilihan admin, bukan posisi gulir halaman admin.
    const scrolled = preview ? preview.scrolled : scrollState;

    // Posisi garis indikator diukur dari tautan aktif. Disimpan di state agar
    // CSS bisa menganimasikan perpindahannya antar menu.
    const navRef = useRef<HTMLElement>(null);
    const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

    const servicesRef = useRef<HTMLDivElement>(null);
    const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Menu desktop terbuka saat kursor masuk. Tanpa penanda ini klik pertama
    // tepat setelah hover akan membalik state dan menutup menu yang baru
    // terlihat, sehingga tombol Layanan terasa tidak berfungsi.
    const openedByHoverRef = useRef(false);
    const mobileToggleRef = useRef<HTMLButtonElement>(null);
    const mobilePanelRef = useRef<HTMLDivElement>(null);
    const lastFocusedRef = useRef<HTMLElement | null>(null);

    // Tutup interaksi dropdown dan drawer saat route berubah
    useEffect(() => {
        setServicesOpen(false);
        setMobileOpen(false);
        setMobileServicesOpen(false);
    }, [url]);

    // Histeresis mencegah flicker saat scroll melewati ambang berulang kali.
    // Di pratinjau, status gulir datang dari tombol admin.
    useEffect(() => {
        if (preview) return;

        let frame = 0;
        const measure = () => {
            frame = 0;
            const y = window.scrollY;
            setScrollState((solid) => (solid ? y > CLEAR_SCROLL_AT : y > SOLID_SCROLL_AT));
        };
        const schedule = () => {
            if (frame === 0) frame = window.requestAnimationFrame(measure);
        };

        schedule();
        window.addEventListener("scroll", schedule, { passive: true });
        return () => {
            window.removeEventListener("scroll", schedule);
            if (frame !== 0) window.cancelAnimationFrame(frame);
        };
    }, [url, preview]);

    // Escape menutup semua menu. Tab dibatasi di dalam drawer saat drawer
    // terbuka supaya keyboard tidak berpindah ke konten di belakangnya.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setServicesOpen(false);
                setMobileOpen(false);
                setMobileServicesOpen(false);
                return;
            }

            if (e.key !== "Tab" || !mobileOpen) return;

            const focusables = Array.from(
                mobilePanelRef.current?.querySelectorAll<HTMLElement>(
                    'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
                ) ?? []
            ).filter((element) => element.offsetParent !== null);

            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];

            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        };

        const onClick = (e: MouseEvent) => {
            if (servicesRef.current && !servicesRef.current.contains(e.target as Node)) {
                setServicesOpen(false);
            }
        };

        document.addEventListener("keydown", onKey);
        document.addEventListener("mousedown", onClick);
        return () => {
            document.removeEventListener("keydown", onKey);
            document.removeEventListener("mousedown", onClick);
        };
    }, [mobileOpen]);

    useEffect(() => {
        return () => {
            if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
        };
    }, []);

    // Fokus masuk ke drawer saat dibuka dan kembali ke tombol pemicu saat
    // ditutup. Tombol pemicu disimpan lebih dulu karena AnimatePresence
    // mempertahankan panel selama animasi keluar.
    useEffect(() => {
        if (!mobileOpen) return;

        lastFocusedRef.current = document.activeElement as HTMLElement | null;
        const focusables = mobilePanelRef.current?.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        (focusables?.[0] ?? mobilePanelRef.current)?.focus();

        return () => {
            const previous = lastFocusedRef.current;
            if (previous?.isConnected) previous.focus();
        };
    }, [mobileOpen]);

    // Kunci scroll halaman saat mobile drawer dibuka
    useEffect(() => {
        if (mobileOpen) {
            document.body.style.overflow = "hidden";
        } else {
            document.body.style.overflow = "";
        }
        return () => {
            document.body.style.overflow = "";
        };
    }, [mobileOpen]);

    const isActive = useCallback(
        (href: string) => url === href || url.startsWith(href + "/"),
        [url]
    );

    const isHome = url === "/";
    const isServicesActive = url.startsWith("/services/");
    const isAboutActive = url.startsWith("/about");

    const overDarkHero = preview
        ? !preview.scrolled
        : DARK_HERO_PAGES.has(page.component) && !scrolled;
    const headerSurface = overDarkHero
        ? "border-transparent bg-transparent"
        : "border-border-soft bg-white";
    const navFocusRing = overDarkHero
        ? "focus-visible:ring-focus-ring-on-dark focus-visible:ring-offset-navy"
        : "focus-visible:ring-primary focus-visible:ring-offset-white";
    const iconTone = overDarkHero
        ? "text-white/85 hover:text-white"
        : "text-navy/80 hover:text-primary";
    const phoneTone = overDarkHero
        ? "text-white hover:bg-white/10 hover:text-white"
        : "text-primary hover:text-primary-hover";
    const toggleTone = overDarkHero ? "text-white" : "text-navy";

    // Logo resmi yang sama dengan sidebar Admin, footer, dan halaman masuk.
    // Sumbernya settings.logo_path, jadi perubahan logo di Admin langsung ikut.
    const logoSrc = preview?.logoSrc || logoUrl(settings?.logo_path);
    const logoAlt = settings?.company_name || "Nusantara Digital Solution";
    const logoHeight = clampLogoHeight(
        preview?.logoHeight ?? settings?.navbar_logo_height,
        LOGO_HEIGHT_DEFAULT
    );
    const mobileLogoHeight = clampLogoHeight(
        preview?.mobileLogoHeight ?? settings?.navbar_logo_height_mobile,
        LOGO_HEIGHT_MOBILE_DEFAULT
    );

    // Ukur tautan aktif relatif terhadap menu, lalu gambar satu garis di bawahnya.
    useLayoutEffect(() => {
        const nav = navRef.current;
        if (!nav) return;

        const measure = () => {
            const active = nav.querySelector<HTMLElement>('[data-nav-active="true"]');
            if (!active) {
                setIndicator(null);
                return;
            }
            const navRect = nav.getBoundingClientRect();
            const rect = active.getBoundingClientRect();
            setIndicator({
                left: rect.left - navRect.left + 12,
                width: Math.max(0, rect.width - 24),
            });
        };

        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(nav);
        window.addEventListener("resize", measure);
        // Huruf web bisa selesai dimuat setelah render pertama dan mengubah lebar teks.
        document.fonts?.ready.then(measure).catch(() => undefined);

        return () => {
            observer.disconnect();
            window.removeEventListener("resize", measure);
        };
    }, [url, overDarkHero, preview?.mode]);

    // Baris menu dipakai bersama dua header agar tidak ada markup ganda yang
    // berbeda diam-diam saat ukuran logo diubah.
    const desktopVisibility = preview
        ? preview.mode === "desktop"
            ? "block"
            : "hidden"
        : "hidden lg:block";
    const mobileVisibility = preview
        ? preview.mode === "mobile"
            ? "block"
            : "hidden"
        : "lg:hidden";
    const headerPosition = preview ? "relative" : "fixed inset-x-0 top-0 z-50";
    // Garis bawah menu aktif di drawer mobile, mengikuti lebar teksnya.
    const mobileActiveLine =
        "relative after:absolute after:inset-x-0 after:-bottom-0.5 after:h-[2px] after:rounded-full after:bg-tech-blue";

    return (
        <>
            {/* Desktop: transparan di atas hero gelap, putih solid setelah scroll.
                Tinggi dan grid tidak berubah agar konten tidak bergeser. */}
            <header
                className={`${headerPosition} ${desktopVisibility} border-b transition-colors duration-300 motion-reduce:transition-none ${headerSurface}`}
            >
                {/* Tiga kolom: logo rata kiri, menu tepat di tengah, aksi rata
                    kanan. Grid menjaga posisi menu stabil walau lebar logo atau
                    label aksi berubah. */}
                <div className="container-nds grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-5">
                    <Link
                        href={route("home")}
                        className={`flex items-center justify-self-start rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${navFocusRing}`}
                        aria-label={logoAlt}
                    >
                        {/* PNG logo sudah transparan. Jangan beri latar atau padding
                            pada tautan ini, karena kotak latar akan ikut terlihat. */}
                        <img
                            src={logoSrc}
                            alt={logoAlt}
                            className="w-auto max-w-[14rem] object-contain"
                            style={{ height: logoHeight }}
                        />
                    </Link>

                    <nav
                        ref={navRef}
                        className="relative flex h-full items-stretch gap-1 justify-self-center"
                        aria-label="Navigasi utama"
                    >
                        <span
                            aria-hidden="true"
                            data-nav-indicator=""
                            className={`pointer-events-none absolute bottom-0 h-[2px] rounded-full transition-[transform,width,background-color] duration-300 ease-out motion-reduce:transition-none ${
                                overDarkHero ? "bg-electric-light" : "bg-tech-blue"
                            }`}
                            style={{
                                width: indicator?.width ?? 0,
                                transform: `translateX(${indicator?.left ?? 0}px)`,
                                opacity: indicator ? 1 : 0,
                            }}
                        />

                        <Link
                            href={route("home")}
                            className={navLinkClass(isHome, overDarkHero)}
                            aria-current={isHome ? "page" : undefined}
                            data-nav-active={isHome}
                        >
                            Beranda
                        </Link>

                        <div
                            ref={servicesRef}
                            className="relative flex items-stretch"
                            onMouseEnter={() => {
                                if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
                                if (!servicesOpen) openedByHoverRef.current = true;
                                setServicesOpen(true);
                            }}
                            onMouseLeave={() => {
                                openedByHoverRef.current = false;
                                hoverTimeoutRef.current = setTimeout(() => {
                                    setServicesOpen(false);
                                }, 150);
                            }}
                        >
                            <button
                                type="button"
                                onClick={() => {
                                    // Klik setelah hover hanya mengunci menu tetap
                                    // terbuka; klik berikutnya yang menutupnya.
                                    if (openedByHoverRef.current) {
                                        openedByHoverRef.current = false;
                                        setServicesOpen(true);
                                        return;
                                    }
                                    setServicesOpen((v) => !v);
                                }}
                                aria-expanded={servicesOpen}
                                aria-haspopup="true"
                                className={`${navLinkClass(isServicesActive, overDarkHero)} gap-1`}
                                aria-current={isServicesActive ? "page" : undefined}
                                data-nav-active={isServicesActive}
                            >
                                <span>Layanan</span>
                                <ChevronDown
                                    aria-hidden="true"
                                    className={`h-3.5 w-3.5 transition-transform duration-200 ${
                                        servicesOpen ? "rotate-180" : ""
                                    }`}
                                />
                            </button>

                            <AnimatePresence>
                                {servicesOpen && (
                                    <motion.div
                                        initial={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
                                        transition={{ duration: reduceMotion ? 0 : 0.14 }}
                                        className="absolute left-1/2 top-full z-50 w-[min(92vw,30rem)] -translate-x-1/2 pt-3"
                                    >
                                        <div className="max-h-[calc(100vh-6rem)] overflow-y-auto rounded-xl border border-border-soft bg-white p-4 text-navy shadow-modal">
                                            {serviceGroups.length > 0 ? (
                                                <div className="grid grid-cols-2 gap-x-6 gap-y-5">
                                                    {serviceGroups.map((group) => (
                                                        <div key={group.slug}>
                                                            <p className="px-2 pb-1 text-xs font-medium text-body-text">
                                                                {group.name}
                                                            </p>
                                                            <div className="mt-1 space-y-0.5">
                                                                {group.items.map((item) => (
                                                                    <Link
                                                                        key={item.id}
                                                                        href={route("services.show", item.slug)}
                                                                        onClick={() => setServicesOpen(false)}
                                                                        className="block rounded-md px-2 py-2 text-sm text-body-dark transition-colors duration-150 hover:bg-electric-light focus-visible:bg-electric-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                                                    >
                                                                        {item.name}
                                                                    </Link>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="px-2 py-1 text-sm text-body-text">
                                                    Belum ada layanan yang ditayangkan.
                                                </p>
                                            )}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        <Link
                            href={route("about")}
                            className={navLinkClass(isAboutActive, overDarkHero)}
                            aria-current={isAboutActive ? "page" : undefined}
                            data-nav-active={isAboutActive}
                        >
                            Tentang Kami
                        </Link>

                        <Link
                            href={route("promo")}
                            className={navLinkClass(isActive("/promo"), overDarkHero)}
                            aria-current={isActive("/promo") ? "page" : undefined}
                            data-nav-active={isActive("/promo")}
                        >
                            Promo
                        </Link>

                        <Link
                            href={route("blog")}
                            className={navLinkClass(isActive("/blog"), overDarkHero)}
                            aria-current={isActive("/blog") ? "page" : undefined}
                            data-nav-active={isActive("/blog")}
                        >
                            Blog
                        </Link>
                    </nav>

                    <div className="flex items-center gap-1 justify-self-end">
                        <Link
                            href={userHref}
                            className={`inline-flex h-11 w-11 items-center justify-center transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${iconTone} ${navFocusRing}`}
                            aria-label={userLabel}
                            title={userLabel}
                        >
                            <UserRound className="h-5 w-5" aria-hidden="true" />
                        </Link>

                        <Link
                            href={route("contact")}
                            className={`inline-flex h-11 w-11 items-center justify-center transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${phoneTone} ${navFocusRing}`}
                            aria-label="Hubungi Kami"
                            title="Hubungi Kami"
                        >
                            <Phone className="h-5 w-5" aria-hidden="true" />
                        </Link>
                    </div>
                </div>
            </header>

            {/* Mobile: tinggi dan posisi tetap, hanya permukaannya yang berubah */}
            <header
                className={`${headerPosition} ${mobileVisibility} border-b transition-colors duration-300 motion-reduce:transition-none ${headerSurface}`}
            >
                <div className="flex h-15 items-center justify-between gap-4 px-5">
                    <Link
                        href={route("home")}
                        className={`flex min-w-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${navFocusRing}`}
                        aria-label={logoAlt}
                    >
                        <img
                            src={logoSrc}
                            alt={logoAlt}
                            className="w-auto max-w-[min(60vw,10rem)] object-contain"
                            style={{ height: mobileLogoHeight }}
                        />
                    </Link>

                    <button
                        ref={mobileToggleRef}
                        type="button"
                        onClick={() => setMobileOpen((v) => !v)}
                        className={`-mr-2 inline-flex h-11 w-11 items-center justify-center transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${toggleTone} ${navFocusRing}`}
                        aria-label={mobileOpen ? "Tutup menu" : "Buka menu"}
                        aria-expanded={mobileOpen}
                    >
                        {mobileOpen ? (
                            <X className="h-5 w-5" aria-hidden="true" />
                        ) : (
                            <Menu className="h-5 w-5" aria-hidden="true" />
                        )}
                    </button>
                </div>
            </header>

            <AnimatePresence>
                {mobileOpen && (
                    <>
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: reduceMotion ? 0 : 0.15 }}
                            onClick={() => setMobileOpen(false)}
                            aria-hidden="true"
                            className="fixed inset-0 z-40 bg-navy/40 lg:hidden"
                        />

                        <motion.div
                            ref={mobilePanelRef}
                            role="dialog"
                            aria-modal="true"
                            aria-label="Menu navigasi"
                            tabIndex={-1}
                            initial={{ x: "100%" }}
                            animate={{ x: 0 }}
                            exit={{ x: "100%" }}
                            transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
                            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-col bg-white text-navy lg:hidden"
                        >
                            <div className="flex h-15 shrink-0 items-center justify-between gap-4 border-b border-border-soft px-5">
                                <img
                                    src={logoSrc}
                                    alt={logoAlt}
                                    className="w-auto max-w-[min(60vw,10rem)] object-contain"
                                    style={{ height: mobileLogoHeight }}
                                />
                                <button
                                    type="button"
                                    onClick={() => setMobileOpen(false)}
                                    className="-mr-2 inline-flex h-11 w-11 items-center justify-center text-body-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                    aria-label="Tutup menu"
                                >
                                    <X className="h-5 w-5" aria-hidden="true" />
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto px-5">
                                <nav aria-label="Navigasi mobile">
                                    <Link
                                        href={route("home")}
                                        onClick={() => setMobileOpen(false)}
                                        aria-current={isHome ? "page" : undefined}
                                        className={`flex min-h-12 items-center border-b border-border-soft text-[15px] ${
                                            isHome ? "font-semibold text-primary" : "text-body-text"
                                        }`}
                                    >
                                        <span className={isHome ? mobileActiveLine : undefined}>Beranda</span>
                                    </Link>

                                    <div className="border-b border-border-soft">
                                        <button
                                            type="button"
                                            onClick={() => setMobileServicesOpen((v) => !v)}
                                            aria-expanded={mobileServicesOpen}
                                            className={`flex min-h-12 w-full items-center justify-between text-[15px] ${
                                                isServicesActive
                                                    ? "font-semibold text-primary"
                                                    : "text-body-text"
                                            }`}
                                        >
                                            <span className={isServicesActive ? mobileActiveLine : undefined}>
                                                Layanan
                                            </span>
                                            <ChevronDown
                                                aria-hidden="true"
                                                className={`h-4 w-4 transition-transform duration-200 ${
                                                    mobileServicesOpen ? "rotate-180" : ""
                                                }`}
                                            />
                                        </button>

                                        {mobileServicesOpen && (
                                            <div className="pb-3">
                                                {serviceGroups.length > 0 ? (
                                                    serviceGroups.map((group) => (
                                                        <div key={group.slug} className="py-2">
                                                            <p className="px-3 text-xs font-medium text-body-text">
                                                                {group.name}
                                                            </p>
                                                            {group.items.map((item) => (
                                                                <Link
                                                                    key={item.id}
                                                                    href={route("services.show", item.slug)}
                                                                    onClick={() => setMobileOpen(false)}
                                                                    className="flex min-h-11 items-center px-3 text-sm text-body-dark"
                                                                >
                                                                    {item.name}
                                                                </Link>
                                                            ))}
                                                        </div>
                                                    ))
                                                ) : (
                                                    <p className="px-3 pb-1 text-sm text-body-text">
                                                        Belum ada layanan yang ditayangkan.
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    <Link
                                        href={route("about")}
                                        onClick={() => setMobileOpen(false)}
                                        aria-current={isAboutActive ? "page" : undefined}
                                        className={`flex min-h-12 items-center border-b border-border-soft text-[15px] ${
                                            isAboutActive ? "font-semibold text-primary" : "text-body-text"
                                        }`}
                                    >
                                        <span className={isAboutActive ? mobileActiveLine : undefined}>
                                            Tentang Kami
                                        </span>
                                    </Link>

                                    <Link
                                        href={route("promo")}
                                        onClick={() => setMobileOpen(false)}
                                        aria-current={isActive("/promo") ? "page" : undefined}
                                        className={`flex min-h-12 items-center border-b border-border-soft text-[15px] ${
                                            isActive("/promo") ? "font-semibold text-primary" : "text-body-text"
                                        }`}
                                    >
                                        <span className={isActive("/promo") ? mobileActiveLine : undefined}>
                                            Promo
                                        </span>
                                    </Link>

                                    <Link
                                        href={route("blog")}
                                        onClick={() => setMobileOpen(false)}
                                        aria-current={isActive("/blog") ? "page" : undefined}
                                        className={`flex min-h-12 items-center border-b border-border-soft text-[15px] ${
                                            isActive("/blog") ? "font-semibold text-primary" : "text-body-text"
                                        }`}
                                    >
                                        <span className={isActive("/blog") ? mobileActiveLine : undefined}>
                                            Blog
                                        </span>
                                    </Link>
                                </nav>
                            </div>

                            <div className="shrink-0 border-t border-border-soft px-5 py-3">
                                <Link
                                    href={userHref}
                                    onClick={() => setMobileOpen(false)}
                                    className="flex min-h-11 items-center text-[15px] text-body-text"
                                >
                                    {userLabel}
                                </Link>
                                <Link
                                    href={route("contact")}
                                    onClick={() => setMobileOpen(false)}
                                    className="flex min-h-11 items-center text-[15px] font-medium text-primary"
                                >
                                    Hubungi Kami
                                </Link>
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </>
    );
}
