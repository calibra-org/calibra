"use client";

/**
 * The in-facet search box. Writes to the facet's shared query, which the option lists filter on —
 * so a facet with hundreds of brands stays usable without a virtualized list.
 */
import { type ReactElement } from "react";

import { Input } from "#/components/ui/input";
import { Search } from "#/icons";
import { cn } from "#/lib/utils";

import { useFacetSearch } from "./use-facet";

/** A search field scoped to the enclosing facet. */
export function FiltersSearch({ placeholder, className }: { placeholder: string; className?: string }): ReactElement {
    const { query, setQuery } = useFacetSearch();
    return (
        <div className={cn("relative border-border border-b p-2", className)}>
            <Search
                className="pointer-events-none absolute start-4 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
            />
            <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-8 ps-8 text-sm"
            />
        </div>
    );
}
