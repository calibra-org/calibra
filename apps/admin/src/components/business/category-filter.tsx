"use client";

import { useMemo } from "react";

import { buildTaxonomyIndex, pathLabel } from "#/components/business/taxonomy-field/taxonomy-model";
import { TaxonomyPicker } from "#/components/business/taxonomy-field/taxonomy-picker";
import { useCategorySource } from "#/components/business/taxonomy-field/taxonomy-sources";
import { MenuTriggerChevron } from "#/components/ui/menu-item";
import { cn } from "#/lib/utils";

export interface CategoryFilterProps {
    value: number | null;
    onChange: (next: number | null) => void;
    labels: {
        /** Trigger text and first row when nothing is picked («همهٔ دسته‌ها»). */
        any: string;
        /** Accessible name of the trigger («دسته‌بندی»). */
        field: string;
        search: string;
    };
    /** Trigger look: a compact chip (filters bar) or a regular field. */
    size?: "chip" | "field";
    className?: string;
}

/**
 * Pick one category to filter by. A filter, not an assignment, but the same picker as every
 * category field ({@link TaxonomyPicker}): the shop's tree, Persian-aware search that also matches a
 * category's parents («کابل لپ» finds «لوازم جانبی لپ تاپ › کابل»), the path under each hit, an end
 * check on the chosen row and «همهٔ دسته‌ها» first. The popover is wider than its chip trigger so real
 * names fit.
 */
export function CategoryFilter({ value, onChange, labels, size = "chip", className }: CategoryFilterProps) {
    const source = useCategorySource();
    const path = useMemo(() => (value === null ? "" : pathLabel(buildTaxonomyIndex(source.nodes), value)), [source.nodes, value]);
    const name = path.split(" › ").at(-1) ?? "";

    return (
        <TaxonomyPicker
            source={source}
            mode="single"
            selected={value === null ? [] : [value]}
            onPick={(next) => onChange(next === null ? null : Number(next))}
            nullOption={labels.any}
            searchPlaceholder={labels.search}
            renderTrigger={(props) => (
                <button
                    type="button"
                    {...props}
                    aria-label={labels.field}
                    title={path === "" ? undefined : path}
                    className={cn(
                        "inline-flex min-w-0 shrink items-center gap-1 rounded-md border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                        size === "chip" ? "h-6 max-w-44 px-2 text-meta" : "h-8 max-w-64 px-2.5 text-ui",
                        value === null
                            ? "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground"
                            : "border-border-strong bg-selected text-foreground",
                        className,
                    )}
                >
                    <span className="truncate">{value === null || name === "" ? labels.any : name}</span>
                    <MenuTriggerChevron className="size-3 opacity-60" />
                </button>
            )}
        />
    );
}
