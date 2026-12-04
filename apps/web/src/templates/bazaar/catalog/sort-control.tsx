"use client";

import { ArrowDownWideNarrow } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CatalogSort } from "#/lib/catalog-query";
import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { SORT_OPTIONS } from "../lib/filter-model";
import { RadioGroup } from "../ui/controls";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";

import { effectiveSort, sortChange } from "./design-settings";
import { useListing } from "./listing-context";

/** The label key of a sort option (`null` is the shop's own order). */
export function sortKey(sort: string | null): string {
    return sort ?? "default";
}

/**
 * The desktop sort row: "Sort by" and the options as inline text tabs (one click, no dropdown), the
 * active one in the accent with an underline, and the result count at the end.
 */
export function SortBar({ className, trailing }: { className?: string; trailing?: ReactNode }) {
    const t = useTranslations("bazaar.catalog");
    const locale = useLocale();
    const { params, total, navigate, defaultSort } = useListing();
    const active = effectiveSort(params, defaultSort);
    return (
        <div className={cn("flex min-h-12 items-center gap-4 border-b border-divider", className)}>
            <span className="flex shrink-0 items-center gap-1.5 text-body-sm font-bold text-foreground">
                <ArrowDownWideNarrow aria-hidden="true" className="size-4.5" />
                {t("sortBy")}:
            </span>
            <ul className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-none">
                {SORT_OPTIONS.map((sort) => {
                    const selected = sort === active;
                    return (
                        <li key={sort ?? "default"}>
                            <button
                                type="button"
                                aria-pressed={selected}
                                onClick={() => navigate({ sort: sortChange(sort, defaultSort) })}
                                className={cn(
                                    "relative h-12 rounded-control px-2.5 text-body-sm whitespace-nowrap transition-colors",
                                    FOCUS_RING,
                                    selected
                                        ? "font-bold text-accent-ink after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-pill after:bg-accent"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {t(`sorts.${sortKey(sort)}`)}
                            </button>
                        </li>
                    );
                })}
            </ul>
            {/*
             * Late content (the personal shortcuts, W19) sits after the tabs: the label and the tabs keep their
             * place when it lands (the tab list only gives up free space), and the result count stays at the end.
             */}
            {trailing}
            <span className="shrink-0 text-body-sm text-muted-foreground tabular-nums">
                {t("results", { count: total, formatted: formatNumber(total, locale) })}
            </span>
        </div>
    );
}

/** The mobile sort sheet: a radio list that applies and closes on pick. */
export function SortSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations("bazaar.catalog");
    const { params, navigate, defaultSort } = useListing();
    const active = effectiveSort(params, defaultSort);
    return (
        <Sheet open={open} onOpenChange={onOpenChange} title={t("sortBy")} side="bottom" bodyClassName="py-1">
            <RadioGroup
                label={t("sortBy")}
                value={active ?? "default"}
                onValueChange={(next) => {
                    navigate({ sort: sortChange(next === "default" ? null : (next as CatalogSort), defaultSort) });
                    onOpenChange(false);
                }}
                options={SORT_OPTIONS.map((sort) => ({ value: sort ?? "default", label: t(`sorts.${sortKey(sort)}`) }))}
            />
        </Sheet>
    );
}
