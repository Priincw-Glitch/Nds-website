import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { storageUrl } from "@/utils/assets";
import { PLACEHOLDER_IMAGES, getPlaceholderKey } from "./ServiceCard";
import type { ProjectItem, ServiceItem } from "@/types";

gsap.registerPlugin(ScrollTrigger);

interface ServicesProjectsGalleryProps {
    services?: ServiceItem[];
    projects?: ProjectItem[];
}

/**
 * Kecepatan konstan dalam piksel per detik.
 * Baris atas (Layanan): 36 px/s (stabil, mudah dibaca saat bergeser).
 * Baris bawah (Proyek): 28 px/s (sedikit lebih lambat, kontras arah).
 */
const SERVICES_ROW_SPEED = 36;
const PROJECTS_ROW_SPEED = 28;

function useReducedMotion() {
    const [reduced, setReduced] = useState(
        () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );

    useEffect(() => {
        const query = window.matchMedia("(prefers-reduced-motion: reduce)");
        const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);

        query.addEventListener("change", onChange);
        return () => query.removeEventListener("change", onChange);
    }, []);

    return reduced;
}

/**
 * Kartu Layanan (baris atas, lebih besar dan dominan).
 * Tinggi desktop 320-380px dalam rasio landscape 16:10.
 * Kartu terhubung langsung ke halaman detail layanan publik.
 */
function ServiceGalleryCard({
    service,
    isStatic = false,
    isDuplicate = false,
}: {
    service: ServiceItem;
    isStatic?: boolean;
    isDuplicate?: boolean;
}) {
    const [useFallback, setUseFallback] = useState(false);

    const uploadedUrl = (() => {
        const image = service.image?.trim();
        if (!image) return null;
        if (/^https?:\/\//i.test(image) || image.startsWith("/")) return image;
        return storageUrl(image);
    })();

    const src = useFallback
        ? (PLACEHOLDER_IMAGES.default ?? "/images/services/default.jpg")
        : (uploadedUrl ?? PLACEHOLDER_IMAGES[getPlaceholderKey(service)] ?? PLACEHOLDER_IMAGES.default ?? "/images/services/default.jpg");

    const description = (service.short_description || "").trim();

    return (
        <Link
            href={route("services.show", service.slug)}
            aria-label={`Lihat detail layanan ${service.name}`}
            tabIndex={isDuplicate ? -1 : undefined}
            className={`group relative block overflow-hidden rounded-xl border border-border-soft bg-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
                isStatic
                    ? "w-full aspect-[16/10]"
                    : "shrink-0 w-[296px] h-[185px] min-[430px]:w-[336px] min-[430px]:h-[210px] sm:w-[400px] sm:h-[250px] md:w-[464px] md:h-[290px] lg:w-[528px] lg:h-[330px] xl:w-[608px] xl:h-[380px]"
            }`}
        >
            <img
                src={src}
                alt=""
                aria-hidden="true"
                decoding="async"
                onError={() => setUseFallback(true)}
                className="h-full w-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-[1.04]"
            />

            {/* Scrim navy hanya di bagian bawah agar judul terbaca tanpa menutup foto */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-navy/85 via-navy/20 to-transparent transition-opacity duration-300 group-hover:from-navy/90"
            />

            {/* Keterangan nama layanan & ringkasan */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-3.5 sm:p-5 lg:p-6">
                <h3 className="text-base font-semibold tracking-tight text-white transition-colors duration-200 group-hover:text-electric-light sm:text-lg lg:text-xl">
                    {service.name}
                </h3>
                {description !== "" && (
                    <p className="mt-1 line-clamp-1 max-w-sm text-xs text-white/80 sm:text-sm">
                        {description}
                    </p>
                )}
            </div>
        </Link>
    );
}

/**
 * Panel pengganti thumbnail: bidang navy dengan kategori dan judul proyek.
 * Proyek yang belum punya dokumentasi foto tetap tampil sebagai kartu utuh,
 * bukan kotak kosong, sehingga baris marquee tidak berlubang.
 */
function ProjectFallbackPanel({ project }: { project: ProjectItem }) {
    const category = project.category?.trim() ?? "";
    const client = project.client?.trim() ?? "";
    const showClient = client !== "" && client !== "-";

    return (
        <div className="absolute inset-0 flex flex-col justify-between bg-navy p-3.5 sm:p-4 lg:p-5">
            {/* Garis dalam menandai bidang kartu tanpa foto, bukan hiasan. */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-2 border border-white/10 sm:inset-3"
            />
            <p aria-hidden="true" className="relative text-[10px] font-semibold text-white/70">
                NDS
            </p>

            <div className="relative min-w-0">
                {category !== "" && (
                    <p className="mb-1 line-clamp-1 text-[10px] font-medium text-electric-light sm:text-[11px]">
                        {category}
                    </p>
                )}
                <p className="line-clamp-2 text-xs font-semibold leading-snug text-white sm:text-sm lg:text-base">
                    {project.title}
                </p>
                {showClient && (
                    <p className="mt-1 hidden line-clamp-1 text-[11px] text-white/70 sm:block">
                        Klien: {client}
                    </p>
                )}
            </div>
        </div>
    );
}

/**
 * Kartu Proyek (baris bawah, lebih ringkas dari layanan).
 * Tinggi desktop 220-270px dalam rasio landscape 16:10.
 * Thumbnail dipakai bila tersedia; bila kosong atau gagal dimuat, kartu
 * memakai panel navy dengan kategori dan judul proyek.
 */
function ProjectGalleryCard({
    project,
    isStatic = false,
}: {
    project: ProjectItem;
    isStatic?: boolean;
}) {
    const [imageFailed, setImageFailed] = useState(false);

    const thumbnail = project.thumbnail?.trim() ?? "";
    const src = thumbnail === "" ? undefined : storageUrl(thumbnail);
    const showImage = Boolean(src) && !imageFailed;

    return (
        <figure
            className={`group relative block overflow-hidden rounded-lg border border-border-soft bg-navy ${
                isStatic
                    ? "w-full aspect-[16/10]"
                    : "shrink-0 w-[184px] h-[115px] min-[430px]:w-[216px] min-[430px]:h-[135px] sm:w-[264px] sm:h-[165px] md:w-[304px] md:h-[190px] lg:w-[352px] lg:h-[220px] xl:w-[432px] xl:h-[270px]"
            }`}
        >
            {showImage ? (
                <>
                    <img
                        src={src}
                        alt={`Proyek ${project.title}`}
                        decoding="async"
                        onError={() => setImageFailed(true)}
                        className="h-full w-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />

                    {/* Scrim navy agar caption tetap terbaca di atas foto. */}
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-navy/85 via-navy/15 to-transparent transition-opacity duration-300"
                    />

                    <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 p-2.5 sm:p-3.5">
                        {project.category && (
                            <p className="line-clamp-1 text-[10px] font-medium text-electric-light sm:text-[11px]">
                                {project.category}
                            </p>
                        )}
                        <p className="line-clamp-1 text-xs font-semibold text-white sm:text-sm">
                            {project.title}
                        </p>
                        {project.client && project.client !== "-" && (
                            <p className="mt-0.5 hidden line-clamp-1 text-[11px] text-white/70 sm:block">
                                Klien: {project.client}
                            </p>
                        )}
                    </figcaption>
                </>
            ) : (
                <ProjectFallbackPanel project={project} />
            )}
        </figure>
    );
}

/**
 * Komponen Baris Marquee Kontinu.
 * Menggunakan track ganda yang diukur dinamis lewat ResizeObserver.
 * Dilengkapi jeda otomatis saat kursor hover atau elemen menerima fokus (aksesibilitas).
 */
function ContinuousMarqueeRow<T>({
    items,
    renderItem,
    direction,
    speed,
}: {
    items: T[];
    renderItem: (item: T, index: number, isDuplicate: boolean) => React.ReactNode;
    direction: "left" | "right";
    speed: number;
}) {
    const rowRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const sequenceRef = useRef<HTMLDivElement>(null);
    const [layout, setLayout] = useState({ copies: 2, groupWidth: 0 });
    const travelledRef = useRef(0);

    useLayoutEffect(() => {
        const row = rowRef.current;
        const sequence = sequenceRef.current;
        if (!row || !sequence) return;

        const measure = () => {
            const rowWidth = row.clientWidth;
            const sequenceWidth = sequence.getBoundingClientRect().width;
            if (rowWidth <= 0 || sequenceWidth <= 0) return;

            const copies = Math.max(1, Math.ceil(rowWidth / sequenceWidth));
            const groupWidth = Math.round(sequenceWidth * copies * 100) / 100;

            setLayout((current) =>
                current.copies === copies && current.groupWidth === groupWidth ? current : { copies, groupWidth }
            );
        };

        measure();

        const observer = new ResizeObserver(measure);
        observer.observe(row);
        observer.observe(sequence);
        return () => observer.disconnect();
    }, [items]);

    useLayoutEffect(() => {
        const row = rowRef.current;
        const track = trackRef.current;
        const distance = layout.groupWidth;
        if (!row || !track || distance <= 0) return;

        let tween: gsap.core.Tween | undefined;
        const context = gsap.context(() => {
            tween = gsap.fromTo(
                track,
                { x: direction === "left" ? 0 : -distance },
                {
                    x: direction === "left" ? -distance : 0,
                    duration: distance / speed,
                    ease: "none",
                    repeat: -1,
                }
            );

            // Pertahankan posisi relatif bila dimensi baris berubah saat resize
            const elapsed = Math.min(distance / speed, Math.max(0, travelledRef.current / speed));
            if (elapsed > 0) tween?.time(elapsed);

            // Hemat resource: jeda animasi bila elemen berada di luar viewport
            const trigger = ScrollTrigger.create({
                trigger: row,
                start: "top bottom",
                end: "bottom top",
                onToggle: (self) => {
                    if (self.isActive) {
                        tween?.resume();
                    } else {
                        tween?.pause();
                    }
                },
            });
            if (!trigger.isActive) tween?.pause();
        }, row);

        // Jeda animasi saat hover atau keyboard focus untuk kenyamanan pengguna
        const handlePause = () => tween?.pause();
        const handleResume = () => tween?.resume();

        row.addEventListener("mouseenter", handlePause);
        row.addEventListener("mouseleave", handleResume);
        row.addEventListener("focusin", handlePause);
        row.addEventListener("focusout", handleResume);

        return () => {
            travelledRef.current = Math.min(distance, (tween?.time() ?? 0) * speed);
            row.removeEventListener("mouseenter", handlePause);
            row.removeEventListener("mouseleave", handleResume);
            row.removeEventListener("focusin", handlePause);
            row.removeEventListener("focusout", handleResume);
            context.revert();
        };
    }, [direction, layout.groupWidth, speed]);

    const sequence = (key: string, isFirst: boolean, hidden: boolean) => (
        <div
            key={key}
            ref={isFirst ? sequenceRef : undefined}
            aria-hidden={hidden || undefined}
            className="flex shrink-0 gap-3 pr-3 sm:gap-4 sm:pr-4 lg:gap-5 lg:pr-5"
        >
            {items.map((item, index) => renderItem(item, index, hidden))}
        </div>
    );

    const group = (groupIndex: 0 | 1) => (
        <div aria-hidden={groupIndex === 1 || undefined} className="flex shrink-0">
            {Array.from({ length: layout.copies }, (_, copyIndex) =>
                sequence(
                    `${groupIndex}-${copyIndex}`,
                    groupIndex === 0 && copyIndex === 0,
                    groupIndex === 1 || copyIndex > 0
                )
            )}
        </div>
    );

    return (
        <div ref={rowRef} className="nds-marquee-row">
            <div ref={trackRef} className="nds-marquee-track">
                {group(0)}
                {group(1)}
            </div>
        </div>
    );
}

export function ServicesProjectsGallery({
    services = [],
    projects = [],
}: ServicesProjectsGalleryProps) {
    const reducedMotion = useReducedMotion();

    // Visibilitas mengikuti status publish dari server, bukan kelengkapan
    // thumbnail: proyek tanpa foto tetap tampil dengan panel navy.
    const hasServices = services.length > 0;
    const hasProjects = projects.length > 0;

    if (!hasServices && !hasProjects) return null;

    // Padding bawah lebih rapat: section SLA tepat di bawahnya dibaca sebagai
    // lanjutan galeri, bukan section yang terpisah jauh.
    return (
        <section id="services" className="overflow-hidden bg-white pt-14 pb-10 sm:pt-16 sm:pb-12 lg:pt-24 lg:pb-16">
            <div className="container-nds text-center">
                <div className="gsap-reveal mx-auto max-w-2xl">
                    <h2 className="heading-2 text-balance text-navy">Layanan & Rekam Jejak Proyek</h2>
                    <p className="mt-3 text-base text-body-text sm:text-lg">
                        Solusi teknologi dan karya kami.
                    </p>
                </div>
            </div>

            {reducedMotion ? (
                <div className="container-nds mt-10 space-y-8 sm:mt-12 lg:mt-14">
                    {hasServices && (
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {services.map((service) => (
                                <ServiceGalleryCard key={service.id} service={service} isStatic />
                            ))}
                        </div>
                    )}

                    {hasProjects && (
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                            {projects.map((project) => (
                                <ProjectGalleryCard key={project.id} project={project} isStatic />
                            ))}
                        </div>
                    )}
                </div>
            ) : (
                <div className="mt-10 space-y-3 sm:mt-12 sm:space-y-4 lg:mt-14 lg:space-y-5">
                    {/* Baris Atas: Layanan (Lebih besar, bergerak ke KIRI) */}
                    {hasServices && (
                        <ContinuousMarqueeRow
                            items={services}
                            direction="left"
                            speed={SERVICES_ROW_SPEED}
                            renderItem={(service, _index, isDuplicate) => (
                                <ServiceGalleryCard key={service.id} service={service} isDuplicate={isDuplicate} />
                            )}
                        />
                    )}

                    {/* Baris Bawah: Proyek (Lebih kecil, bergerak ke KANAN) */}
                    {hasProjects && (
                        <ContinuousMarqueeRow
                            items={projects}
                            direction="right"
                            speed={PROJECTS_ROW_SPEED}
                            renderItem={(project) => (
                                <ProjectGalleryCard key={project.id} project={project} />
                            )}
                        />
                    )}
                </div>
            )}
        </section>
    );
}

export default ServicesProjectsGallery;
