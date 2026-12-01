"use client";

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
 * Sortable `<th>` shared by the taxonomy tables (tags, brands, attributes, terms). The sort glyph
 * always trails the label, so every sortable column reads the same way in both directions.
 */
export function SortHeader({ label, active, direction, onClick, className }: SortHeaderProps) {
    const Icon = active ? (direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
        <th className={cn("px-3 text-start font-medium text-meta", className)}>
            <button
                type="button"
                onClick={onClick}
                className={cn(
                    "group/sort inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring",
                    active ? "text-foreground" : "text-muted-foreground",
                )}
            >
                <span>{label}</span>
                {/** The glyph shows on the sorted column only, and on hover / focus elsewhere (spec §4.6). */}
                <Icon
                    className={cn(
                        "size-3",
                        !active && "opacity-0 group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100",
                    )}
                    aria-hidden="true"
                />
            </button>
        </th>
    );
}
