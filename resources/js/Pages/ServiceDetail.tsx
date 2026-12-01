import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import {
    ArrowRight,
    ChevronRight,
    ListChecks,
    Workflow,
    CheckCircle2,
    HelpCircle,
} from "lucide-react";
import { Seo } from "@/Components/Seo";
import { storageUrl } from "@/utils/assets";
import { SectionHeading } from "@/Components/SectionHeading";
import { Button } from "@/Components/ui/button";
import { ServiceHero } from "@/Components/ServiceHero";
import { ServiceSectionRenderer } from "@/Components/service/ServiceSections";
import { ServiceIcon } from "@/Components/ServiceIcon";
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from "@/Components/ui/accordion";
import { useGsapReveal, useHeroAnimation } from "@/hooks/useGsap";
import { withFrontendLayout } from "@/utils/layout";
import type { CompanySettings, ServiceItem } from "@/types";

interface ServiceDetailProps {
    service: ServiceItem;
    related: ServiceItem[];
    settings?: CompanySettings;
}

// Path relatif adalah lampiran storage; path slash/http dipakai adanya.
function resolveImage(value?: string | null): string | undefined {
    const path = value?.trim();
    if (!path) return undefined;
    if (/^https?:\/\//i.test(path) || path.startsWith("/")) return path;
    return storageUrl(path);
}

function ServiceDetailView({ service, related, settings }: ServiceDetailProps) {
    useHeroAnimation();
    useGsapReveal();

    // Background hero individual layanan. Kosong berarti hero memakai warna
    // navy polos, tanpa fallback gambar kategori atau gambar layanan lain.
    const heroBgImage = resolveImage(service.hero_background_image) ?? null;

    const visibleSections = (service.sections ?? []).filter(
        (section) => section.is_visible !== false,
    );
    const view = visibleSections.length > 0
        ? <SectionedView service={service} related={related} heroBgImage={heroBgImage} />
        : <LegacyDetailView service={service} related={related} heroBgImage={heroBgImage} />;
    const hasCtaBanner = visibleSections.some((section) => section.type === "cta_banner");

    return (
        <>
            <Seo
                title={service.meta_title || `${service.name} | Solusi NDS`}
                description={service.meta_description || service.short_description || undefined}
            />
            {view}
            {!hasCtaBanner && <ServiceConsultCta service={service} companyName={settings?.company_name || "NDS"} />}
        </>
    );
}

/** Halaman dari data section (service_sections) yang dikelola admin. */
function SectionedView({
    service,
    related,
    heroBgImage,
}: Pick<ServiceDetailProps, "service" | "related"> & { heroBgImage: string | null }) {
    const sections = (service.sections ?? []).filter(
        (section) => section.is_visible !== false,
    );
    const heroLayout = service.hero_layout === "split" ? "split" : "full";
    const fallbackImage = resolveImage(service.image) ?? null;

    return (
        <>
            <ServiceHero
                service={service}
                backgroundImage={heroBgImage}
                description={service.hero_description || service.short_description}
                layout={heroLayout}
                ctaLabel={service.hero_cta_text}
                ctaHref={service.hero_cta_url}
                secondaryLabel={service.hero_secondary_cta_text}
                secondaryHref={service.hero_secondary_cta_url || "#rincian"}
            />
            <div id="rincian" className="scroll-mt-24">
                {sections.map((section, index) => (
                    <ServiceSectionRenderer
                        key={section.id}
                        section={section}
                        index={index}
                        fallbackImage={fallbackImage}
                        serviceName={service.name}
                    />
                ))}
            </div>
            <RelatedRail related={related} />
        </>
    );
}

/** Jalur aman untuk layanan yang belum punya section sama sekali. */
function LegacyDetailView({
    service,
    related,
    heroBgImage,
}: Pick<ServiceDetailProps, "service" | "related"> & { heroBgImage: string | null }) {
    function toLines(text?: string | null): string[] {
        if (!text) return [];
        return text
            .split("\n")
            .map((l) => l.replace(/^[-•\d.\s]+/, "").trim())
            .filter(Boolean);
    }

    const benefits = toLines(service.benefits);
    const scope = toLines(service.scope);
    const workflow = toLines(service.workflow);
    const faq = (service.faq || "")
        .split("\n")
        .map((l) => l.replace(/^[-•\d.\s]+/, "").trim())
        .filter(Boolean)
        .map((line) => {
            const sep = line.indexOf("||");
            return {
                question: (sep === -1 ? line : line.slice(0, sep)).trim(),
                answer: sep === -1 ? "" : line.slice(sep + 2).trim(),
            };
        })
        .filter((f) => f.question && f.answer);
    const contentParas = (service.content || "").split("\n").filter((p) => p.trim());

    return (
        <>
            <ServiceHero
                service={service}
                backgroundImage={heroBgImage}
                description={service.hero_description || service.short_description}
                secondaryHref="#details"
                secondaryLabel={service.hero_secondary_cta_text}
                ctaLabel={service.hero_cta_text}
                ctaHref={service.hero_cta_url}
            />

            <section id="details" className="bg-white py-20 lg:py-28">
                <div className="container-nds grid gap-14 lg:grid-cols-3 items-start">
                    <div className="lg:col-span-2 space-y-12">
                        <div>
                            <SectionHeading title="Tentang Layanan Ini" />
                            <div className="gsap-reveal mt-6 space-y-4 text-sm leading-relaxed text-body-text sm:text-base">
                                {contentParas.length > 0 ? (
                                    contentParas.map((para, i) => <p key={i}>{para}</p>)
                                ) : (
                                    <p>{service.short_description}</p>
                                )}
                            </div>
                        </div>

                        {benefits.length > 0 && (
                            <div className="gsap-reveal rounded-2xl border border-border-soft bg-light-gray/60 p-6 sm:p-8 shadow-subtle">
                                <h3 className="flex items-center gap-2.5 text-base font-bold text-navy sm:text-lg">
                                    <CheckCircle2 className="h-5 w-5 text-tech-blue" />
                                    <span>Manfaat bagi Bisnis</span>
                                </h3>
                                <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                                    {benefits.map((b) => (
                                        <li
                                            key={b}
                                            className="flex items-start gap-3 rounded-xl border border-border-soft bg-white p-4 text-sm text-body-dark shadow-2xs"
                                        >
                                            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-tech-blue" />
                                            <span>{b}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {scope.length > 0 && (
                            <div className="gsap-reveal">
                                <h3 className="flex items-center gap-2.5 text-base font-bold text-navy sm:text-lg">
                                    <ListChecks className="h-5 w-5 text-tech-blue" />
                                    <span>Ruang Lingkup Pekerjaan</span>
                                </h3>
                                <div className="mt-5 divide-y divide-border-soft rounded-2xl border border-border-soft bg-white shadow-subtle overflow-hidden">
                                    {scope.map((s, idx) => (
                                        <div key={s} className="flex items-start gap-3.5 p-4 text-sm text-body-dark hover:bg-navy/5 transition-colors">
                                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-tech-blue/10 text-[11px] font-bold text-tech-blue">
                                                {idx + 1}
                                            </span>
                                            <span className="pt-0.5">{s}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {workflow.length > 0 && (
                            <div className="gsap-reveal">
                                <h3 className="flex items-center gap-2.5 text-base font-bold text-navy sm:text-lg">
                                    <Workflow className="h-5 w-5 text-tech-blue" />
                                    <span>Tahapan Pelaksanaan Proyek</span>
                                </h3>
                                <div className="mt-6 space-y-3.5">
                                    {workflow.map((step, i) => (
                                        <div
                                            key={step}
                                            className="flex items-start gap-4 rounded-xl border border-border-soft bg-white p-4 shadow-subtle hover:border-primary/20 transition-colors"
                                        >
                                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy text-xs font-bold text-white shadow-xs">
                                                {i + 1}
                                            </span>
                                            <div className="min-w-0 pt-1">
                                                <p className="text-sm font-semibold text-body-dark">{step}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {faq.length > 0 && (
                            <div className="gsap-reveal">
                                <h3 className="flex items-center gap-2.5 text-base font-bold text-navy sm:text-lg mb-5">
                                    <HelpCircle className="h-5 w-5 text-tech-blue" />
                                    <span>Pertanyaan Umum</span>
                                </h3>
                                <Accordion type="single" collapsible className="w-full">
                                    {faq.map((f, idx) => (
                                        <AccordionItem key={idx} value={`item-${idx}`}>
                                            <AccordionTrigger>{f.question}</AccordionTrigger>
                                            <AccordionContent>{f.answer}</AccordionContent>
                                        </AccordionItem>
                                    ))}
                                </Accordion>
                            </div>
                        )}
                    </div>

                    {/* Rail ini hanya memuat layanan terkait supaya ajakan konsultasi
                        tetap punya satu tempat di heroes dan di penutup halaman. */}
                    <aside className="lg:col-span-1 lg:sticky lg:top-24">
                        <RelatedCard related={related} />
                    </aside>
                </div>
            </section>
        </>
    );
}

function ServiceConsultCta({
    service,
    companyName,
}: {
    service: ServiceItem;
    companyName: string;
}) {
    const ctaHref = service.hero_cta_url?.trim() || route("contact", { service: service.slug });
    const ctaLabel = service.hero_cta_text?.trim() || "Konsultasi Layanan Ini";
    const internal = ctaHref.startsWith("/");

    return (
        <section className="border-t border-border-soft bg-light-gray py-16 lg:py-20">
            <div className="container-nds grid gap-8 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-7">
                    <h2 className="heading-2 text-balance">Butuh pembahasan lebih lanjut?</h2>
                    <p className="mt-4 max-w-2xl text-sm leading-relaxed text-body-text sm:text-base">
                        Ceritakan kebutuhan Anda. {companyName} membantu menentukan ruang lingkup dan langkah berikutnya.
                    </p>
                </div>
                <div className="flex lg:col-span-4 lg:col-start-9 lg:justify-end">
                    <Button asChild size="lg" className="w-full font-bold sm:w-auto">
                        {internal ? (
                            <Link href={ctaHref}>
                                <span>{ctaLabel}</span>
                                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </Link>
                        ) : (
                            <a href={ctaHref}>
                                <span>{ctaLabel}</span>
                                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </a>
                        )}
                    </Button>
                </div>
            </div>
        </section>
    );
}

function RelatedCard({ related }: { related: ServiceItem[] }) {
    return (
        <div className="gsap-reveal rounded-2xl border border-border-soft bg-white p-6 shadow-subtle">
            <h4 className="text-xs font-bold uppercase tracking-wider text-body-text border-b border-border-soft pb-3">
                Layanan Terkait Lainnya
            </h4>
            <div className="mt-4 divide-y divide-border-soft">
                {related.map((r) => (
                    <RelatedLink key={r.id} service={r} />
                ))}
            </div>
        </div>
    );
}

/** Rail layanan terkait untuk halaman berbasis section. */
function RelatedRail({ related }: { related: ServiceItem[] }) {
    if (related.length === 0) return null;
    return (
        <section className="bg-light-gray py-16 lg:py-20">
            <div className="container-nds">
                <h2 className="heading-2">Layanan Terkait Lainnya</h2>
                <div className="gsap-reveal mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {related.map((r) => (
                        <Link
                            key={r.id}
                            href={route("services.show", r.slug)}
                            className="group rounded-2xl border border-border-soft bg-white p-5 shadow-subtle transition-all hover:border-primary/30 hover:shadow-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                        >
                            <div className="flex items-center gap-2.5">
                                <ServiceIcon name={r.icon} className="h-4 w-4 text-tech-blue" />
                                <span className="text-sm font-bold text-navy">{r.name}</span>
                            </div>
                            {r.short_description && (
                                <p className="mt-2 text-xs leading-relaxed text-body-text">{r.short_description}</p>
                            )}
                            <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-primary">
                                Selengkapnya
                                <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                            </span>
                        </Link>
                    ))}
                </div>
            </div>
        </section>
    );
}

function RelatedLink({ service }: { service: ServiceItem }) {
    return (
        <Link
            href={route("services.show", service.slug)}
            className="group flex items-center justify-between py-3 text-sm font-semibold text-navy hover:text-primary transition-colors"
        >
            <div className="flex items-center gap-2.5">
                <ServiceIcon name={service.icon} className="h-4 w-4 text-tech-blue" />
                <span>{service.name}</span>
            </div>
            <ChevronRight className="h-3.5 w-3.5 text-slate transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>
    );
}

// Inertia memakai ulang komponen yang sama saat berpindah antar layanan, sehingga
// effect animasi (mount-only) tidak berjalan lagi. Key per slug memaksa hero dan
// reveal dijalankan ulang untuk layanan yang baru dibuka.
function ServiceDetail(props: ServiceDetailProps) {
    return <ServiceDetailView key={props.service.slug} {...props} />;
}

export default withFrontendLayout(ServiceDetail);
