import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { COMMENTS_ANCHOR } from "#/lib/blog/comments";
import { formatDate, formatNumber } from "#/lib/format";

import { cn } from "../lib/cn";

/**
 * A post's meta line: the byline (when given), the publish date, the reading time and (when given)
 * the comment count linking down to the comments. Each item
 * never breaks inside, and the dot between two items belongs to the second one, so a wrapped line
 * starts with the dot and never ends on it.
 */
export function PostMeta({
    publishedAt,
    minutes,
    byline,
    comments,
    className,
}: {
    publishedAt: string;
    minutes: number;
    byline?: ReactNode;
    /** The post's public comment count: a link down to the comments section (`#comments`). */
    comments?: number;
    className?: string;
}) {
    const t = useTranslations("bazaar.blog");
    const locale = useLocale();
    const item = "whitespace-nowrap [&+&]:before:mx-2 [&+&]:before:text-border-strong [&+&]:before:content-['·']";
    return (
        <p className={cn("text-meta text-muted-foreground tabular-nums", className)}>
            {byline ? <span className={cn(item, "font-medium text-foreground")}>{byline}</span> : null}
            <time dateTime={publishedAt} className={item}>
                {formatDate(publishedAt, locale)}
            </time>
            <span className={item}>{t("readingTime", { minutes: formatNumber(minutes, locale) })}</span>
            {comments !== undefined ? (
                <span className={item}>
                    <a
                        href={`#${COMMENTS_ANCHOR}`}
                        className="rounded-control hover:text-accent-ink hover:underline hover:underline-offset-[0.4em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                        {comments > 0
                            ? t("comments.countLink", { count: formatNumber(comments, locale) })
                            : t("comments.noneLink")}
                    </a>
                </span>
            ) : null}
        </p>
    );
}
