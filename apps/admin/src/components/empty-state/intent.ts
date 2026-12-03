import type { ReactNode } from "react";

/**
 * Why a surface is empty, which decides the copy, the drawing's tint, the badge and the actions:
 *
 * - `first-use` — nothing was ever created. One line on the value, then the create action.
 * - `no-results` — a filter, search or tab hides everything. Name it and offer the way out.
 * - `all-clear` — nothing needs the owner (no returns waiting). Calm reassurance, no fake action.
 *
 * A failed load is not empty: it keeps its own error state with a retry.
 */
export type EmptyIntent = "first-use" | "no-results" | "all-clear";

/** A button in an empty state: a locale-aware link (`href`) or a handler (`onClick`). */
export interface EmptyStateAction {
    label: ReactNode;
    href?: string;
    onClick?: () => void;
}

/** One active filter, named in a no-results state with a way to drop just that filter. */
export interface EmptyFilterChip {
    key: string;
    label: ReactNode;
    onRemove: () => void;
}

export interface PickEmptyIntentInput {
    /** A filter, search or non-default tab narrows the list. */
    filtered: boolean;
    /**
     * Zero rows here is good news (a review queue with nothing waiting). Ignored while filtered: a
     * filter that hides everything is a no-results state, whatever the list is.
     */
    allClear?: boolean;
}

/**
 * The intent for a list that settled with zero rows. Filters win (the owner needs the way out),
 * then good news, then first use. Both `DataTable`s and hand-rolled lists call this, so a new list
 * gets the right state by passing what it already knows.
 */
export function pickEmptyIntent({ filtered, allClear = false }: PickEmptyIntentInput): EmptyIntent {
    if (filtered) return "no-results";
    if (allClear) return "all-clear";
    return "first-use";
}
