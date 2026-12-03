"use client";

import type { ReactNode } from "react";

import {
    EmptyState,
    type EmptyIllustrationName,
    type EmptyIntent,
    type EmptyStateAction,
    pickEmptyIntent,
} from "#/components/empty-state";

import type { FilterChip } from "./empty-filters";

export interface DataTableEmptyProps {
    intent: EmptyIntent;
    illustration: EmptyIllustrationName;
    title: ReactNode;
    description?: ReactNode;
    /** The filters behind a no-results state, each removable on its own. */
    filters?: FilterChip[];
    primaryAction?: EmptyStateAction;
    secondaryAction?: EmptyStateAction;
}

interface EmptyCopy {
    title: ReactNode;
    description?: ReactNode;
}

export interface ResolveGridEmptyInput {
    filtered: boolean;
    allClear?: boolean;
    illustration: EmptyIllustrationName;
    emptyCopy: EmptyCopy;
    filteredCopy: EmptyCopy;
    filters?: FilterChip[];
    clearAction?: EmptyStateAction;
    emptyAction?: EmptyStateAction;
    emptySecondaryAction?: EmptyStateAction;
}

/**
 * What a data grid shows when it settles with zero rows. Filters win: the copy says nothing
 * matched, the chips name each filter, and "Clear filters" leads (the create action stays as the
 * quieter second). Without filters, an all-clear list reassures and offers nothing to do; otherwise
 * it is first use and the page's create action leads. Pure, so the choice is unit-tested.
 */
export function resolveGridEmpty(input: ResolveGridEmptyInput): DataTableEmptyProps {
    const intent = pickEmptyIntent({ filtered: input.filtered, allClear: input.allClear });
    const base = { intent, illustration: input.illustration };
    if (intent === "no-results") {
        return {
            ...base,
            ...input.filteredCopy,
            filters: input.filters,
            primaryAction: input.clearAction,
            secondaryAction: input.emptyAction,
        };
    }
    if (intent === "all-clear") return { ...base, ...input.emptyCopy };
    return { ...base, ...input.emptyCopy, primaryAction: input.emptyAction, secondaryAction: input.emptySecondaryAction };
}

/** The grid's empty state (page size on a list page, card size in a detail section): the domain drawing, the copy, the chips and the actions. */
export function DataTableEmpty({
    intent,
    illustration,
    title,
    description,
    filters,
    primaryAction,
    secondaryAction,
    size = "page",
}: DataTableEmptyProps & { size?: "page" | "card" }) {
    return (
        <EmptyState
            size={size}
            intent={intent}
            illustration={illustration}
            title={title}
            description={description}
            filters={filters}
            action={primaryAction}
            secondaryAction={secondaryAction}
        />
    );
}
