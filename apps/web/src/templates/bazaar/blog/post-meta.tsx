import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { formatDate, formatNumber } from "#/lib/format";

import { cn } from "../lib/cn";

/**
 * A post's meta line: the byline (when given), the publish date and the reading time. Each item
 * never breaks inside, and the dot between two items belongs to the second one, so a wrapped line
 * starts with the dot and never ends on it.
 */
export function PostMeta({
    publishedAt,
    minutes,
    byline,
    className,
}: {
    publishedAt: string;
    minutes: number;
    byline?: ReactNode;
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
        </p>
    );
}
