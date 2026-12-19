import { Rss } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { BLOG_FEED_PATH } from "#/lib/blog/seo";

import { cn } from "../lib/cn";
import { FOCUS_RING } from "../ui/styles";

/**
 * The magazine's masthead: an optional kicker, the page's `h1` set large in the heading face, a
 * line under it (the blog's subtitle, a category's description) and a meta line (a post count), the
 * RSS link at the end of the title row (Persian only: the feed is Persian), then `children` (the
 * section tabs). `size="compact"` is the later pages' smaller title.
 */
export function Masthead({
    title,
    kicker,
    description,
    meta,
    rss = false,
    lede = false,
    size = "large",
    lang,
    children,
    className,
}: {
    title: ReactNode;
    kicker?: ReactNode;
    description?: ReactNode;
    meta?: ReactNode;
    rss?: boolean;
    /** Set the description as a standfirst (a category's description) instead of a subtitle. */
    lede?: boolean;
    size?: "large" | "compact";
    /** A Persian-only name on an English page keeps its language and direction. */
    lang?: "fa";
    children?: ReactNode;
    className?: string;
}) {
    const t = useTranslations("bazaar.blog");
    const locale = useLocale();
    return (
        <header className={cn("flex flex-col gap-6", className)}>
            <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-3" lang={lang} dir={lang ? "rtl" : undefined}>
                    {kicker ? <p className="text-meta font-bold text-accent-ink">{kicker}</p> : null}
                    <h1
                        className={cn(
                            "font-heading font-black text-balance text-foreground",
                            size === "large"
                                ? "text-masthead lg:text-masthead-lg"
                                : "text-display lg:text-[2.5rem] lg:leading-[1.3]",
                        )}
                    >
                        {title}
                    </h1>
                    {description ? (
                        <p
                            className={cn(
                                "max-w-[40rem] text-pretty text-muted-foreground",
                                lede ? "text-lede lg:text-lede-lg" : "text-[0.9375rem] leading-[1.9] lg:text-article",
                            )}
                        >
                            {description}
                        </p>
                    ) : null}
                    {meta ? <p className="text-meta text-muted-foreground tabular-nums">{meta}</p> : null}
                </div>
                {rss && locale === "fa" ? (
                    <a
                        href={BLOG_FEED_PATH}
                        aria-label={t("rssFollow")}
                        title={t("rss")}
                        className={cn(
                            "-me-2.5 -mt-1 grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                            FOCUS_RING,
                        )}
                    >
                        <Rss aria-hidden="true" className="size-5" />
                    </a>
                ) : null}
            </div>
            {children}
        </header>
    );
}
