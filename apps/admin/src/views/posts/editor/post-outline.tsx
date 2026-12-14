"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { AlertTriangle } from "#/icons";
import { formatNumber } from "#/lib/format";
import type { OutlineHeading } from "#/lib/posts/post-text";
import { cn } from "#/lib/utils";

const INDENT = { 2: "", 3: "ps-3", 4: "ps-6" } as const;

/**
 * «ساختار نوشته» (blog spec §6.6): the post's headings, indented by level; a click puts the caret
 * on the heading and scrolls to it. A heading that skips a level carries a warning mark.
 */
export function PostOutline({
    headings,
    onJump,
    wrap = false,
    className,
}: {
    headings: readonly OutlineHeading[];
    onJump: (block: number) => void;
    /** Let a long heading run to two lines instead of one truncated line (focus mode's margin outline). */
    wrap?: boolean;
    className?: string;
}) {
    const t = useTranslations("PostEditor.outline");
    const locale = useLocale() as Locale;
    if (headings.length === 0) return <p className={cn("text-muted-foreground text-meta", className)}>{t("empty")}</p>;
    return (
        <nav aria-label={t("title")} className={className} data-testid="post-outline">
            <ol className="flex flex-col gap-0.5">
                {headings.map((heading) => (
                    <li key={heading.block} className={INDENT[heading.level]}>
                        <button
                            type="button"
                            onClick={() => onJump(heading.block)}
                            className={cn(
                                "flex w-full min-w-0 items-start gap-1.5 rounded-sm px-1.5 py-1 text-start hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                heading.level === 2 ? "text-ui" : "text-meta text-muted-foreground",
                            )}
                            title={heading.skipped ? t("skipped") : undefined}
                        >
                            {heading.skipped ? (
                                <AlertTriangle className="mt-1 size-3 shrink-0 text-warning" aria-label={t("skipped")} />
                            ) : null}
                            <span className={wrap ? "line-clamp-2" : "truncate"}>
                                {heading.text === "" ? (
                                    t("emptyHeading", { level: formatNumber(heading.level, locale) })
                                ) : (
                                    <bdi>{heading.text}</bdi>
                                )}
                            </span>
                        </button>
                    </li>
                ))}
            </ol>
        </nav>
    );
}
