"use client";

import { TABLE_HEAD_TRIGGER_CLASS, TableHead, tableSortGlyphClass } from "#/components/ui/table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "#/icons";
import { cn } from "#/lib/utils";

interface SortHeaderProps {
    label: string;
    active: boolean;
    direction: "asc" | "desc";
    onClick: () => void;
    className?: string;
}

/**
 * Sortable header cell shared by the taxonomy tables (tags, brands, attributes, terms), on the shared
 * header anatomy (`TableHead` + `TABLE_HEAD_TRIGGER_CLASS`): the whole cell is the sort button, the
 * band tints on hover, and the glyph shows on the sorted column only (on hover or focus elsewhere).
 * In an end-aligned cell the glyph sits before the label, so the label meets the figures under it.
 */
export function SortHeader({ label, active, direction, onClick, className }: SortHeaderProps) {
    const Icon = active ? (direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
        <TableHead className={className} aria-sort={ariaSort(active, direction)}>
            <button
                type="button"
                onClick={onClick}
                data-table-head-trigger=""
                className={cn(TABLE_HEAD_TRIGGER_CLASS, active && "text-foreground")}
            >
                <span className="truncate">{label}</span>
                <Icon className={tableSortGlyphClass(active)} aria-hidden="true" />
            </button>
        </TableHead>
    );
}

function ariaSort(active: boolean, direction: "asc" | "desc"): "ascending" | "descending" | undefined {
    if (!active) return undefined;
    return direction === "asc" ? "ascending" : "descending";
}
