"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { CheckCircle2, ChevronEnd, CircleAlert } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type PublishBlockerCode, type PublishWarning, type PublishWarningCode, readiness } from "#/lib/posts/publish-warnings";
import { cn } from "#/lib/utils";

/** At most this many failing items are listed before «n مورد دیگر»; the meter still counts every check. */
const MAX_ITEMS = 3;

const ROW = cn(
    "-mx-2 flex h-7 w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 text-start text-foreground text-ui outline-none",
    "transition-colors duration-150 hover:bg-accent hover:duration-0 motion-reduce:transition-none",
    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
);

/**
 * «آمادگی انتشار» (feature F2): a six-cell meter of the publish checks the dialog runs (green for each
 * that passes), then what stops publishing at all (no title, an empty body: red rows) and the
 * failing checks (three, then «n مورد دیگر»); a click goes to the field that fixes it (or the
 * block, for the body's checks). Every check passing reads as one calm line, which still points at
 * the SEO suggestions when there are some.
 */
export function PostHealth({
    warnings,
    blockers = [],
    seoSuggestions = 0,
    onFix,
    onFixBlocker,
    onOpenSeo,
}: {
    /** `publishWarnings` over the shared readiness input (the same list the publish dialog shows). */
    warnings: readonly PublishWarning[];
    /** `publishBlockers`: what the API refuses to publish (the dialog disables its confirm for them). */
    blockers?: readonly PublishBlockerCode[];
    /** How many SEO checks warn (shown beside an all-clear, so it never reads as «nothing to do»). */
    seoSuggestions?: number;
    onFix: (code: PublishWarningCode) => void;
    onFixBlocker?: (code: PublishBlockerCode) => void;
    onOpenSeo?: () => void;
}) {
    const t = useTranslations("PostEditor.health");
    const locale = useLocale() as Locale;
    const [all, setAll] = useState(false);
    const result = readiness(warnings);
    const failing = result.checks.filter((check) => check.warning !== null);
    const shown = all ? failing : failing.slice(0, MAX_ITEMS);
    const hidden = failing.length - shown.length;

    return (
        <div className="flex flex-col gap-2" data-testid="post-health">
            <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground text-ui">{t("title")}</span>
                <span className="text-meta text-muted-foreground tabular-nums" data-testid="post-health-count">
                    {t("count", { passed: formatNumber(result.passed, locale), total: formatNumber(result.total, locale) })}
                </span>
            </div>
            <div className="flex gap-1" aria-hidden="true">
                {result.checks.map((check) => (
                    <span
                        key={check.code}
                        data-passed={check.warning === null || undefined}
                        className={cn("h-1 flex-1 rounded-full", check.warning === null ? "bg-success" : "bg-border")}
                    />
                ))}
            </div>
            {blockers.length === 0 && failing.length === 0 ? (
                <p className="flex items-center gap-2 text-muted-foreground text-ui">
                    <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{t("allGood")}</span>
                    {seoSuggestions > 0 && onOpenSeo !== undefined ? (
                        <button
                            type="button"
                            onClick={onOpenSeo}
                            data-testid="post-health-seo"
                            className="shrink-0 rounded-sm text-meta text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                        >
                            {t("seoSuggestions", { count: seoSuggestions, shown: formatNumber(seoSuggestions, locale) })}
                        </button>
                    ) : null}
                </p>
            ) : (
                <ul className="flex flex-col">
                    {blockers.map((code) => (
                        <li key={code}>
                            <button
                                type="button"
                                onClick={() => onFixBlocker?.(code)}
                                data-testid={`post-health-blocker-${code}`}
                                className={ROW}
                            >
                                <CircleAlert className="size-3.5 shrink-0 text-danger" aria-hidden="true" />
                                <span className="min-w-0 flex-1 truncate text-danger">{t(`blockers.${code}`)}</span>
                                <ChevronEnd className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                    {shown.map(({ code, warning }) => (
                        <li key={code}>
                            <button type="button" onClick={() => onFix(code)} data-testid={`post-health-${code}`} className={ROW}>
                                <CircleAlert className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
                                <span className="min-w-0 flex-1 truncate">
                                    {t(`items.${code}`, {
                                        count: warning?.count ?? 0,
                                        shown: formatNumber(warning?.count ?? 0, locale),
                                    })}
                                </span>
                                <ChevronEnd className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                    {failing.length > MAX_ITEMS ? (
                        <li>
                            <button
                                type="button"
                                onClick={() => setAll((open) => !open)}
                                aria-expanded={all}
                                data-testid="post-health-more"
                                className={cn(ROW, "text-muted-foreground")}
                            >
                                <span className="size-3.5 shrink-0" aria-hidden="true" />
                                {all ? t("less") : t("more", { shown: formatNumber(hidden, locale) })}
                            </button>
                        </li>
                    ) : null}
                </ul>
            )}
        </div>
    );
}
