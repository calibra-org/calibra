"use client";

/**
 * The shell's UI state — which facet the detail pane shows and the focus handoffs between the rail
 * and that pane. Deliberately separate from the filter state: opening a different category is a
 * view concern and must not touch the draft.
 */
import { createContext, use } from "react";

/** What the rail, the detail pane, and the facets read from the enclosing shell. */
export interface ShellValue {
    /** The facet the detail pane currently shows, or `null` before the rail seeds one. */
    activeFacet: string | null;
    /** Swap the detail pane to a facet without moving focus. */
    setActiveFacet: (facet: string) => void;
    /** Pointer path: select a facet *and* (in a drill-down frame) navigate into it. */
    activateFacet: (facet: string) => void;
    /** Move focus into the detail pane — the rail's Enter / forward-key handoff. */
    focusDetail: () => void;
    /** Move focus back to the rail's selected option — the detail pane's ←/Escape handoff. */
    focusRail: () => void;
    /**
     * Ref callbacks the rail and the pane hand their DOM node to. Callbacks rather than exposed
     * `RefObject`s so the shell owns its own storage — a consumer reaching into someone else's
     * `ref.current` is what the immutability lint (rightly) objects to.
     */
    registerRail: (element: HTMLElement | null) => void;
    registerDetail: (element: HTMLElement | null) => void;
}

const ShellContext = createContext<ShellValue | null>(null);

export const ShellProvider = ShellContext.Provider;

/** Read the enclosing shell, throwing a named error outside `Filters.Menu`. */
export function useShell(part: string): ShellValue {
    const context = use(ShellContext);
    if (context === null) throw new Error(`Filters.${part} must be rendered inside <Filters.Menu>.`);
    return context;
}

/** Read the shell when there is one — a `Filters.Facet` also renders standalone, outside any shell. */
export function useShellOptional(): ShellValue | null {
    return use(ShellContext);
}
