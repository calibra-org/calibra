"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { CheckCircle2, ChevronEnd, CircleAlert } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type PublishWarning, type PublishWarningCode, readiness } from "#/lib/posts/publish-warnings";
import { cn } from "#/lib/utils";

/** At most this many failing items are listed; the meter still counts every check. */
const MAX_ITEMS = 3;

/**
 * «آمادگی انتشار» (feature F2): a six-cell meter of the publish checks the dialog runs (green for each
 * that passes) and up to three failing ones as rows; a click goes to the field that fixes it (or the
 * first block, for the body's checks). Every check passing reads as one calm line.
 */
export function PostHealth({
    warnings,
    onFix,
}: {
    /** `publishWarnings` over the shared readiness input (the same list the publish dialog shows). */
    warnings: readonly PublishWarning[];
    onFix: (code: PublishWarningCode) => void;
}) {
    const t = useTranslations("PostEditor.health");
    const locale = useLocale() as Locale;
    const result = readiness(warnings);
    const failing = result.checks.filter((check) => check.warning !== null);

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
            {failing.length === 0 ? (
                <p className="flex items-center gap-2 text-muted-foreground text-ui">
                    <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                    {t("allGood")}
                </p>
            ) : (
                <ul className="flex flex-col">
                    {failing.slice(0, MAX_ITEMS).map(({ code, warning }) => (
                        <li key={code}>
                            <button
                                type="button"
                                onClick={() => onFix(code)}
                                data-testid={`post-health-${code}`}
                                className={cn(
                                    "-mx-2 flex h-7 w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 text-start text-foreground text-ui outline-none",
                                    "transition-colors duration-150 hover:bg-accent hover:duration-0 motion-reduce:transition-none",
                                    "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                                )}
                            >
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
                </ul>
            )}
        </div>
    );
}
