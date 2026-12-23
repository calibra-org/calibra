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

import { effectiveSort, sortChange, sortKey } from "./design-settings";
import { SORT_BAR, SORT_COUNT, SORT_LABEL, SORT_TABS, sortTabClasses } from "./frame";
import { useListing } from "./listing-context";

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
        <div className={cn(SORT_BAR, className)}>
            <span className={SORT_LABEL}>
                <ArrowDownWideNarrow aria-hidden="true" className="size-4.5" />
                {t("sortBy")}:
            </span>
            <ul className={SORT_TABS}>
                {SORT_OPTIONS.map((sort) => {
                    const selected = sort === active;
                    return (
                        <li key={sort ?? "default"}>
                            <button
                                type="button"
                                aria-pressed={selected}
                                onClick={() => navigate({ sort: sortChange(sort, defaultSort) })}
                                className={sortTabClasses(selected)}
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
            <span className={SORT_COUNT}>{t("results", { count: total, formatted: formatNumber(total, locale) })}</span>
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
