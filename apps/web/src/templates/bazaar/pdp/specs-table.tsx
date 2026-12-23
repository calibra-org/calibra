"use client";

import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatNumber } from "#/lib/format";
import type { SpecGroup } from "#/lib/page-models/product";
import { cn } from "#/templates/bazaar/lib/cn";

import { previewSpecGroups } from "../lib/pdp";
import { ChevronForward } from "../ui/layout";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";

import { SPEC_PREVIEW, SpecRows } from "./spec-rows";

/**
 * The grouped specification table. The first `preview` rows show inline; "all specifications"
 * opens the full list in a sheet on phones and expands in place on desktop.
 */
export function SpecsTable({
    groups,
    heading,
    total,
    preview = SPEC_PREVIEW,
}: {
    groups: SpecGroup[];
    /** The section's title, printed above the table. */
    heading: string;
    total: number;
    preview?: number;
}) {
    const t = useTranslations("bazaar.pdp");
    const tp = useTranslations("product");
    const locale = useLocale();
    const [expanded, setExpanded] = useState(false);
    const [sheet, setSheet] = useState(false);
    const hasMore = total > preview;
    const shown = previewSpecGroups(groups, preview);
    const aligned = groups.some((group) => group.title && group.title !== heading);
    return (
        <div className="flex flex-col gap-3">
            <div className="lg:hidden">
                <SpecRows groups={shown} heading={heading} aligned={aligned} />
            </div>
            <div className="hidden lg:block">
                <SpecRows groups={expanded ? groups : shown} heading={heading} aligned={aligned} />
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
                        <SpecRows groups={groups} heading={heading} aligned={aligned} />
                    </Sheet>
                </>
            ) : null}
        </div>
    );
}
