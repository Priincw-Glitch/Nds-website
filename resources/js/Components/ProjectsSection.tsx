import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { storageUrl } from "@/utils/assets";
import type { ProjectItem } from "@/types";

gsap.registerPlugin(ScrollTrigger);

/** Kecepatan tiap baris dalam piksel per detik. Baris atas lebih cepat dari
 *  baris bawah supaya keduanya tidak pernah terlihat seperti satu gambar
 *  yang bergeser serempak. */
const ROW_SPEEDS = [46, 30];
/** Dua baris atau satu: daftar proyek hanya 1 item tetap layak dipajang,
 *  tapi menampilkan baris kedua berisi gambar yang sama persis tidak. */
const MIN_PROJECTS_FOR_SECOND_ROW = 2;

interface ProjectsSectionProps {
    projects: ProjectItem[];
}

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
 * Portofolio proyek di beranda. Kartu bukan tautan karena belum ada halaman
 * detail publik; isinya hasil kerja, bukan tautan buntu.
 */
function ProjectCard({
    project,
    overlay,
    className = "",
}: {
    project: ProjectItem;
    overlay: "hover" | "always";
    className?: string;
}) {
    const captionVisibility =
        overlay === "always"
            ? "opacity-100"
            : "opacity-100 md:opacity-0 md:transition-opacity md:duration-300 md:group-hover:opacity-100";

    return (
        <figure
            className={`group relative shrink-0 overflow-hidden rounded-lg border border-border-soft bg-navy ${className}`}
        >
            {project.thumbnail ? (
                <img
                    src={storageUrl(project.thumbnail)}
                    alt={`Proyek ${project.title}`}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[16/10] w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]"
                />
            ) : (
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-navy">
                    <div aria-hidden="true" className="tech-grid-pattern-dark absolute inset-0 opacity-60" />
                    <div aria-hidden="true" className="absolute inset-3 border border-white/10" />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-6 text-center">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">
                            NDS
                        </span>
                        <span className="text-xs text-white/70">Dokumentasi belum tersedia</span>
                    </div>
                </div>
            )}

            <figcaption
                className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy/95 via-navy/60 to-transparent px-3 pb-3 pt-10 sm:px-4 sm:pb-4 ${captionVisibility}`}
            >
                {project.category && (
                    <p className="text-[11px] font-medium text-electric-light">{project.category}</p>
                )}
                <p className="mt-0.5 text-sm font-semibold text-white">{project.title}</p>
                {project.client && (
                    <p className="mt-0.5 hidden text-[11px] text-white/75 sm:block">Klien: {project.client}</p>
                )}
            </figcaption>
        </figure>
    );
}

/**
 * Satu baris marquee. Track berisi dua grup identik; animasi GSAP menggeser
 * track tepat selebar satu grup, jadi titik ulang jatuh di batas grup dan
 * tidak terlihat sebagai patahan.
 *
 * Lebar grup diukur dari kartu yang benar-benar tergambar (bukan angka
 * perkiraan), lalu jumlah salinan dihitung supaya satu grup selalu lebih lebar
 * dari viewport. Durasi mengikuti lebar itu, sehingga kecepatan dalam piksel
 * per detik tetap sama di semua ukuran layar.
 */
function MarqueeRow({
    projects,
    direction,
    speed,
}: {
    projects: ProjectItem[];
    direction: "left" | "right";
    speed: number;
}) {
    const rowRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const sequenceRef = useRef<HTMLDivElement>(null);
    const [layout, setLayout] = useState({ copies: 2, groupWidth: 0 });
    /** Jarak yang sudah ditempuh (piksel), diambil saat animasi lama dibuang,
     *  supaya pengukuran ulang (resize) tidak mengembalikan gambar ke titik
     *  awal secara mendadak. */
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
    }, [projects]);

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

            // Lanjutkan dari posisi yang sama setelah lebar grup berubah:
            // jarak tempuh dibagi kecepatan = waktu yang harus dilewati.
            const elapsed = Math.min(distance / speed, Math.max(0, travelledRef.current / speed));
            if (elapsed > 0) tween?.time(elapsed);
            // Animasi tetap berjalan sendiri, tetapi berhenti memakan frame saat
            // baris jauh dari viewport.
            const trigger = ScrollTrigger.create({
                trigger: row,
                start: "top bottom",
                end: "bottom top",
                onToggle: (self) => tween?.paused(!self.isActive),
            });
            tween?.paused(!trigger.isActive);
        }, row);

        return () => {
            // Kecepatan konstan, jadi waktu tempuh dikali kecepatan = piksel.
            travelledRef.current = Math.min(distance, (tween?.time() ?? 0) * speed);
            context.revert();
        };
    }, [direction, layout.groupWidth, speed]);

    const sequence = (key: string, isFirst: boolean, hidden: boolean) => (
        <div
            key={key}
            ref={isFirst ? sequenceRef : undefined}
            aria-hidden={hidden || undefined}
            className="flex shrink-0 gap-4 pr-4 sm:gap-5 sm:pr-5"
        >
            {projects.map((project) => (
                <ProjectCard
                    key={project.id}
                    project={project}
                    overlay="hover"
                    className="w-[78vw] max-w-[520px] sm:w-[54vw] lg:w-[34vw] xl:w-[27rem]"
                />
            ))}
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

export default function ProjectsSection({ projects }: ProjectsSectionProps) {
    const reducedMotion = useReducedMotion();

    // Baris kedua memakai urutan terbalik: dua baris tidak pernah menampilkan
    // deretan kartu yang sama pada posisi yang sama.
    const rows = useMemo(() => [projects, [...projects].reverse()], [projects]);

    if (projects.length === 0) return null;

    const rowCount = projects.length >= MIN_PROJECTS_FOR_SECOND_ROW ? 2 : 1;

    return (
        <section className="overflow-hidden bg-white pt-20 pb-14 lg:pt-28 lg:pb-20">
            <div className="container-nds">
                <div className="max-w-2xl">
                    <h2 className="gsap-reveal heading-2">Proyek NDS</h2>
                    <p className="gsap-reveal mt-4 text-base leading-relaxed text-body-text sm:text-lg">
                        Sebagian pekerjaan NDS di bidang jaringan, aplikasi, dan keamanan.
                    </p>
                </div>
            </div>

            {reducedMotion ? (
                <div className="container-nds mt-10 sm:mt-12">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
                        {projects.map((project) => (
                            <ProjectCard key={project.id} project={project} overlay="always" />
                        ))}
                    </div>
                </div>
            ) : (
                <div className="mt-10 space-y-4 sm:mt-12 sm:space-y-5">
                    {rows.slice(0, rowCount).map((rowProjects, index) => (
                        <MarqueeRow
                            key={index}
                            projects={rowProjects}
                            direction={index === 0 ? "left" : "right"}
                            speed={ROW_SPEEDS[index]}
                        />
                    ))}
                </div>
            )}
        </section>
    );
}
