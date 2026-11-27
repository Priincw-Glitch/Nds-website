import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { Calendar, ArrowRight, BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { storageUrl } from "@/utils/assets";
import type { ArticleItem } from "@/types";

interface ArticleCardProps {
    article: ArticleItem;
    isActive?: boolean;
    className?: string;
}

function formatDate(date?: string | null) {
    if (!date) return "";
    return new Date(date).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
    });
}

export function ArticleCard({ article, isActive = false, className }: ArticleCardProps) {
    return (
        <Link
            href={route("blog.show", article.slug)}
            className={cn(
                "group flex h-full flex-col overflow-hidden rounded-2xl border bg-white transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                isActive
                    ? "border-primary/40 shadow-default ring-1 ring-primary/20"
                    : "border-border-soft shadow-subtle hover:border-primary/20 hover:shadow-elevated",
                className
            )}
        >
            <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-navy">
                {article.image ? (
                    <img
                        src={storageUrl(article.image)}
                        alt={article.title}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        loading="lazy"
                    />
                ) : (
                    <div className="tech-grid-pattern-dark relative h-full w-full overflow-hidden bg-navy">
                        <span
                            aria-hidden="true"
                            className="absolute -bottom-7 right-3 text-[8rem] font-extrabold leading-none tracking-tighter text-white/[0.04]"
                        >
                            {String(article.id).padStart(2, "0")}
                        </span>
                        <span className="absolute right-4 top-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/45">
                            NDS / {String(article.id).padStart(2, "0")}
                        </span>
                        <div className="absolute inset-x-5 bottom-5 flex items-center gap-3">
                            <span aria-hidden="true" className="h-px flex-1 bg-white/20" />
                            <BookOpen aria-hidden="true" className="h-4 w-4 text-electric-light/60" />
                        </div>
                    </div>
                )}
                {article.category && (
                    <span className="absolute left-3 top-3 rounded-full bg-primary px-2.5 py-1 text-xs font-bold text-white shadow-xs">
                        {article.category.name}
                    </span>
                )}
            </div>

            <div className="flex flex-1 flex-col p-5 sm:p-6">
                <div className="mb-2 flex items-center gap-2 text-xs text-body-text">
                    <Calendar className="h-3.5 w-3.5 text-tech-blue" />
                    <span>{formatDate(article.published_at)}</span>
                </div>

                <h3 className="line-clamp-2 text-base font-bold text-navy transition-colors group-hover:text-primary sm:text-lg">
                    {article.title}
                </h3>

                <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-body-text">
                    {article.excerpt}
                </p>

                <div className="mt-auto pt-4 border-t border-border-soft/60 flex items-center justify-between text-xs font-bold text-primary group-hover:text-primary-hover">
                    <span>Baca Selengkapnya</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                </div>
            </div>
        </Link>
    );
}
