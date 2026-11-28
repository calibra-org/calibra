"use client";

/**
 * The flag control. Commits `isTrue` when on and removes the rule when off — a boolean facet has no
 * meaningful "false" state here: "not on sale" is the absence of the filter, not a filter for
 * un-discounted products.
 */
import { type ReactElement, type ReactNode } from "react";

import { Checkbox } from "#/components/ui/checkbox";
import { cn } from "#/lib/utils";

import { useFacet } from "./use-facet";

/** A single on/off row for the enclosing facet. */
export function FiltersBoolean({
    label,
    description,
    className,
}: {
    label: ReactNode;
    /** Optional secondary line under the label. */
    description?: ReactNode;
    className?: string;
}): ReactElement {
    const { rule, commit, clear } = useFacet();
    const checked = rule?.operator === "isTrue";
    return (
        <button
            type="button"
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the whole row (label, description, box) is the hit target, which a bare `input` cannot be; the inner `Checkbox` is aria-hidden
            role="checkbox"
            aria-checked={checked}
            data-slot="filters-boolean"
            onClick={() => (checked ? clear() : commit("isTrue", undefined))}
            className={cn(
                "flex w-full items-start gap-2 rounded-sm px-3 py-2.5 text-start text-sm outline-none transition-colors",
                "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                className,
            )}
        >
            <Checkbox
                checked={checked}
                tabIndex={-1}
                aria-hidden="true"
                className="pointer-events-none mt-0.5"
                onCheckedChange={() => {
                    /** The row button owns the interaction; the box is a visual indicator. */
                }}
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate">{label}</span>
                {description !== undefined ? <span className="text-muted-foreground text-xs">{description}</span> : null}
            </span>
        </button>
    );
}
