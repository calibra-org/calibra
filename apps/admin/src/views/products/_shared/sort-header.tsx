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
        <th className={cn("px-3 py-2 text-start font-medium", className)}>
            <button
                type="button"
                onClick={onClick}
                className={cn(
                    "inline-flex items-center gap-1 hover:text-foreground",
                    active ? "text-foreground" : "text-muted-foreground",
                )}
            >
                <span>{label}</span>
                <Icon className="size-3" aria-hidden="true" />
            </button>
        </th>
    );
}
