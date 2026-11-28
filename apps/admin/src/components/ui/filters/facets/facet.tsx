"use client";

/**
 * `Filters.Facet` — one panel in the detail pane, bound to a field by `facet="…"` (the "content" to
 * the rail item's "trigger"). It publishes the facet binding so composed controls read their draft
 * rule via `useFacet`, and inside the shell shows only when it is the active category:
 * **lazy-mounted on first activation, then kept mounted but hidden**, so switching back to a facet
 * never rebuilds it or refetches its options. Standalone (no shell) it always renders.
 */
import { type ReactElement, type ReactNode, useMemo, useState } from "react";

import { cn } from "#/lib/utils";

import { useShellOptional } from "../shell/shell-context";

import { FacetProvider } from "./use-facet";

/** The panel for one facet; provides the binding and hides itself when it isn't active. */
export function FiltersFacet({
    facet,
    children,
    className,
}: {
    /** The field id this panel configures — matched by a `Filters.RailItem facet="…"`. */
    facet: string;
    children?: ReactNode;
    className?: string;
}): ReactElement {
    const [query, setQuery] = useState("");
    const context = useMemo(() => ({ facet, query, setQuery }), [facet, query]);

    const shell = useShellOptional();
    const inactive = shell !== null && shell.activeFacet !== facet;

    /**
     * A latch, not a ref: once a facet has been shown it stays mounted, so switching categories
     * never rebuilds it or refetches its options. Adjusting state during render (rather than in an
     * effect) is React's documented pattern for exactly this — it re-renders before committing, so
     * the children mount in the same pass the facet becomes active.
     */
    const [mounted, setMounted] = useState(!inactive);
    if (!inactive && !mounted) setMounted(true);

    return (
        <FacetProvider value={context}>
            <div
                data-slot="filters-facet"
                data-facet={facet}
                hidden={inactive || undefined}
                className={cn("flex min-h-0 flex-1 flex-col", className)}
            >
                {mounted ? children : null}
            </div>
        </FacetProvider>
    );
}
