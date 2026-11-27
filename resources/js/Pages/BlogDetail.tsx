import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { ArrowLeft, CalendarDays, User, Phone } from "lucide-react";
import { Seo } from "@/Components/Seo";
import { ArticleCard } from "@/Components/ArticleCard";
import { SectionHeading } from "@/Components/SectionHeading";
import { PageHero } from "@/Components/PageHero";
import { Button } from "@/Components/ui/button";
import { useGsapReveal } from "@/hooks/useGsap";
import { storageUrl } from "@/utils/assets";
import { withFrontendLayout } from "@/utils/layout";
import type { ArticleItem } from "@/types";

function formatDate(date?: string | null) {
    if (!date) return "";
    return new Date(date).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

function BlogDetail({ article, related }: { article: ArticleItem; related: ArticleItem[] }) {
    useGsapReveal();

    const paragraphs = (article.content || "").split("\n").filter((p) => p.trim());

    return (
        <>
            <Seo
                title={article.meta_title || article.title}
                description={article.meta_description || article.excerpt || undefined}
                type="article"
            />

            <article className="bg-white">
                {/* Article Header */}
                <PageHero
                    variant="left"
                    breadcrumb={
                        <Link
                            href={route("blog")}
                            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-white/85 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy sm:text-sm"
                        >
                            <ArrowLeft className="h-4 w-4" />
                            <span>Kembali ke Blog</span>
                        </Link>
                    }
                    category={article.category?.name}
                    title={article.title}
                    metadata={
                        <>
                            {article.author && (
                                <span className="inline-flex items-center gap-2">
                                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-electric-light">
                                        <User className="h-3.5 w-3.5" />
                                    </div>
                                    <span className="text-white/90 font-medium">{article.author}</span>
                                </span>
                            )}
                            <span className="inline-flex items-center gap-2">
                                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-electric-light">
                                    <CalendarDays className="h-3.5 w-3.5" />
                                </div>
                                <span>{formatDate(article.published_at)}</span>
                            </span>
                        </>
                    }
                />

                {/* Article Content */}
                <div className="container-nds max-w-3xl py-10 lg:py-14 xl:py-18">
                    {article.image && (
                        <div className="gsap-reveal mb-8 overflow-hidden rounded-2xl border border-border-soft bg-light-gray shadow-subtle">
                            <img
                                src={storageUrl(article.image)}
                                alt={article.title}
                                className="aspect-[16/9] w-full object-cover"
                                loading="lazy"
                            />
                        </div>
                    )}

                    <div className="gsap-reveal space-y-6 text-base leading-[1.8] text-body-text sm:text-lg">
                        {article.excerpt && (
                            <p className="border-l-4 border-primary pl-4 text-lg font-semibold leading-relaxed text-navy sm:text-xl">
                                {article.excerpt}
                            </p>
                        )}
                        {paragraphs.map((para, i) => (
                            <p key={i} className="text-body-dark">
                                {para}
                            </p>
                        ))}
                        {paragraphs.length === 0 && !article.excerpt && (
                            <p className="rounded-xl border border-border-soft bg-light-gray p-5 text-sm text-body-text">
                                Konten lengkap untuk artikel ini belum tersedia. Silakan kembali ke daftar artikel untuk membaca tulisan lainnya.
                            </p>
                        )}
                    </div>

                    {/* Consultation Callout */}
                    <div className="gsap-reveal mt-10 rounded-2xl border border-border-soft bg-light-gray p-6 sm:p-8 shadow-subtle">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6">
                            <div>
                                <h3 className="text-lg font-bold text-navy">
                                    Tertarik Menerapkan Solusi Serupa?
                                </h3>
                                <p className="mt-1 max-w-md text-sm leading-relaxed text-body-text">
                                    Bahas kebutuhan infrastruktur dan aplikasi bisnis Anda bersama tim NDS.
                                </p>
                            </div>
                            <Button asChild variant="primary" size="default" className="shrink-0 font-bold">
                                <Link href={route("contact")}>
                                    <Phone className="h-4 w-4" />
                                    <span>Konsultasi Sekarang</span>
                                </Link>
                            </Button>
                        </div>
                    </div>

                    <div className="gsap-reveal mt-10 border-t border-border-soft pt-6">
                        <Link
                            href={route("blog")}
                            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-navy transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                        >
                            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                            Kembali ke daftar artikel
                        </Link>
                    </div>
                </div>
            </article>

            {/* Related Articles */}
            {related.length > 0 && (
                <section className="bg-light-gray py-12 lg:py-16 xl:py-20 border-t border-border-soft">
                    <div className="container-nds">
                        <SectionHeading title="Artikel Terkait" />
                        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                            {related.map((item) => (
                                <div key={item.id} className="gsap-reveal h-full">
                                    <ArticleCard article={item} />
                                </div>
                            ))}
                        </div>
                    </div>
                </section>
            )}
        </>
    );
}

export default withFrontendLayout(BlogDetail);
