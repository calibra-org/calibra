"use client";

import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatNumber, localizeTextDigits } from "#/lib/format";
import type { SpecGroup } from "#/lib/page-models/product";
import { cn } from "#/templates/bazaar/lib/cn";

import { previewSpecGroups } from "../lib/pdp";
import { ChevronForward } from "../ui/layout";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";

function GroupedRows({ groups }: { groups: SpecGroup[] }) {
    const locale = useLocale();
    return (
        <div className="flex flex-col gap-6">
            {groups.map((group, index) => (
                <div key={`${group.title ?? "-"}-${index}`} className="flex flex-col gap-1 lg:flex-row lg:gap-6">
                    {group.title ? (
                        <h3 className="shrink-0 py-2 text-body font-bold text-foreground lg:w-40 xl:w-48">{group.title}</h3>
                    ) : null}
                    <dl className="flex min-w-0 flex-1 flex-col">
                        {group.rows.map((row, rowIndex) => (
                            <div
                                key={`${row.label}-${rowIndex}`}
                                className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 border-b border-divider py-3 last:border-b-0"
                            >
                                <dt className="text-body-sm text-muted-foreground">{row.label}</dt>
                                <dd className="text-body-sm font-medium whitespace-pre-line text-foreground">
                                    <bdi>{localizeTextDigits(row.value, locale)}</bdi>
                                </dd>
                            </div>
                        ))}
                    </dl>
                </div>
            ))}
        </div>
    );
}

/**
 * The grouped specification table. The first `preview` rows show inline; "all specifications"
 * opens the full list in a sheet on phones and expands in place on desktop.
 */
export function SpecsTable({ groups, total, preview = 8 }: { groups: SpecGroup[]; total: number; preview?: number }) {
    const t = useTranslations("bazaar.pdp");
    const tp = useTranslations("product");
    const locale = useLocale();
    const [expanded, setExpanded] = useState(false);
    const [sheet, setSheet] = useState(false);
    const hasMore = total > preview;
    const shown = previewSpecGroups(groups, preview);
    return (
        <div className="flex flex-col gap-3">
            <div className="lg:hidden">
                <GroupedRows groups={shown} />
            </div>
            <div className="hidden lg:block">
                <GroupedRows groups={expanded ? groups : shown} />
            </div>
            {hasMore ? (
                <>
                    <button
                        type="button"
                        onClick={() => setSheet(true)}
                        className={cn(
                            "inline-flex items-center gap-1 self-start rounded-control py-1 text-body-sm font-bold text-accent-ink lg:hidden",
                            FOCUS_RING,
                        )}
                    >
                        {t("allSpecs", { count: total, formatted: formatNumber(total, locale) })}
                        <ChevronForward className="size-4" />
                    </button>
                    <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setExpanded((v) => !v)}
                        className={cn(
                            "hidden items-center gap-1 self-start rounded-control py-1 text-body-sm font-bold text-accent-ink lg:inline-flex",
                            FOCUS_RING,
                        )}
                    >
                        {expanded ? t("fewerSpecs") : t("allSpecs", { count: total, formatted: formatNumber(total, locale) })}
                        <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform", expanded && "rotate-180")} />
                    </button>
                    <Sheet open={sheet} onOpenChange={setSheet} side="full" title={tp("specs")}>
                        <GroupedRows groups={groups} />
                    </Sheet>
                </>
            ) : null}
        </div>
    );
}
