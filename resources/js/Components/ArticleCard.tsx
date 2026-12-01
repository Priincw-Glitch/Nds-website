import { Link } from "@inertiajs/react";
import { route } from "ziggy-js";
import { Calendar, ArrowRight } from "lucide-react";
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
                "group flex h-full flex-col overflow-hidden rounded-xl border bg-white transition-[border-color,box-shadow] duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                isActive
                    ? "border-primary/40 shadow-default ring-1 ring-primary/20"
                    : "border-border-soft shadow-subtle hover:border-primary/20 hover:shadow-elevated",
                className
            )}
        >
            {article.image && (
                <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-light-gray">
                    <img
                        src={storageUrl(article.image)}
                        alt={article.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                    />
                    {article.category && (
                        <span className="absolute left-3 top-3 rounded-md bg-navy px-2 py-0.5 text-[11px] font-medium text-white">
                            {article.category.name}
                        </span>
                    )}
                </div>
            )}

            <div className="flex flex-1 flex-col p-5 sm:p-6">
                {!article.image && article.category && (
                    <span className="mb-3 text-xs font-medium text-tech-blue">{article.category.name}</span>
                )}
                <div className="mb-2 flex items-center gap-2 text-xs text-slate">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{formatDate(article.published_at)}</span>
                </div>

                <h3 className="line-clamp-2 text-base font-semibold text-navy transition-colors group-hover:text-primary sm:text-lg">
                    {article.title}
                </h3>

                <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-body-text">
                    {article.excerpt}
                </p>

                <div className="mt-auto flex items-center justify-between border-t border-border-soft/60 pt-4 text-xs font-medium text-primary">
                    <span>Baca artikel</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" aria-hidden="true" />
                </div>
            </div>
        </Link>
    );
}
