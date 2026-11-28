"use client";

import { createParser, useQueryState } from "nuqs";
import {
    createContext,
    type CSSProperties,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useSyncExternalStore,
} from "react";

import { MD_UP_QUERY, useMediaQuery } from "#/lib/use-media-query";

import {
    closeSheetLayer,
    openSheetLayer,
    parseSheetStack,
    type SheetStackEntry,
    serializeSheetStack,
    sheetStackEquals,
} from "./codec";
import type { SheetId } from "./ids";
import { computeSheetPeek } from "./peek";

/** The query key that carries the stack. */
export const SHEETS_PARAM = "sheets";

/** Stable empty stack — `clearOnDefault` compares against it to drop the param entirely. */
const EMPTY_STACK: SheetStackEntry[] = [];

/**
 * Push-history, shallow parser: every layer opened or closed is a browser navigation, so Back unwinds
 * the stack one layer at a time and a pasted URL restores it — without a server round-trip.
 */
const sheetStackParser = createParser({
    parse: parseSheetStack,
    serialize: serializeSheetStack,
    eq: sheetStackEquals,
})
    .withOptions({ history: "push", clearOnDefault: true, shallow: true })
    .withDefault(EMPTY_STACK);

/** Options for a stack write. */
export interface SheetNavigateOptions {
    /**
     * Replace the current history entry instead of pushing a new one. Use for lateral moves within a
     * layer (prev / next record) so Back leaves the sheet instead of stepping through every record.
     */
    replace?: boolean;
}

function historyOption(options: SheetNavigateOptions | undefined) {
    return options?.replace === true ? { history: "replace" as const } : undefined;
}

/** Read / write the whole `?sheets=` stack. */
export function useSheetStack() {
    return useQueryState(SHEETS_PARAM, sheetStackParser);
}

/**
 * The layer a sheet's content renders inside: its depth in the stack and the entity it opened with.
 * Provided by each sheet host, so anything inside a sheet can read its own entity and open further
 * sheets ABOVE itself without knowing where in the stack it sits.
 */
export interface SheetLayer {
    /** Index in the stack (root = 0), `-1` while the layer is closed. */
    depth: number;
    /** Entity handle (`""` while closed). */
    entity: string;
}

const SheetLayerContext = createContext<SheetLayer | null>(null);

/** Provide the enclosing sheet layer to its content (mounted by every sheet host). */
export function SheetLayerProvider({ layer, children }: { layer: SheetLayer; children: ReactNode }) {
    return <SheetLayerContext.Provider value={layer}>{children}</SheetLayerContext.Provider>;
}

/** The enclosing sheet layer, or `null` at page level. */
export function useSheetLayer(): SheetLayer | null {
    return useContext(SheetLayerContext);
}

/** The enclosing sheet's entity handle (`""` gates queries off while the layer is closed). */
export function useSheetEntity(): string {
    return useContext(SheetLayerContext)?.entity ?? "";
}

/**
 * Open a sheet from render code. Layer-aware: at page level it starts a fresh one-layer stack; inside a
 * sheet it pushes the new sheet on top of the caller's layer (replacing anything above the caller).
 * Re-opening the caller's own id swaps its entity in place — pair with `{ replace: true }` for prev / next.
 */
export function useOpenSheet(): (sheet: SheetId, entity: string, options?: SheetNavigateOptions) => void {
    const [, setStack] = useSheetStack();
    const depth = useSheetLayer()?.depth ?? -1;
    return useCallback(
        (sheet: SheetId, entity: string, options?: SheetNavigateOptions) => {
            void setStack((current) => openSheetLayer(current, depth, { sheet, entity }), historyOption(options));
        },
        [setStack, depth],
    );
}

/**
 * Close the enclosing layer (and everything above it) from inside a sheet's content — e.g. a form that
 * dismisses itself on submit. No-op at page level.
 */
export function useCloseSheet(): (options?: SheetNavigateOptions) => void {
    const [, setStack] = useSheetStack();
    const depth = useSheetLayer()?.depth ?? -1;
    return useCallback(
        (options?: SheetNavigateOptions) => {
            if (depth < 0) return;
            void setStack((current) => current.slice(0, depth), historyOption(options));
        },
        [setStack, depth],
    );
}

/** One sheet's live slice of the stack. */
export interface SheetState {
    /** Whether this sheet holds a layer. */
    isOpen: boolean;
    /** Entity handle while open, else `""`. */
    entityId: string;
    /** Stack index while open, else `-1`. */
    depth: number;
    /** Open this sheet as a fresh root stack (page-level open). */
    openRoot: (entity: string, options?: SheetNavigateOptions) => void;
    /** Close this sheet's layer and everything above it. */
    close: (options?: SheetNavigateOptions) => void;
}

/** A sheet's controller state, keyed by id — the open-state backend `defineSheet` builds on. */
export function useSheetState(id: SheetId): SheetState {
    const [stack, setStack] = useSheetStack();
    const depth = stack.findIndex((entry) => entry.sheet === id);
    const entityId = stack[depth]?.entity ?? "";
    const isOpen = depth !== -1;

    const openRoot = useCallback(
        (entity: string, options?: SheetNavigateOptions) => void setStack([{ sheet: id, entity }], historyOption(options)),
        [setStack, id],
    );
    const close = useCallback(
        (options?: SheetNavigateOptions) => void setStack((current) => closeSheetLayer(current, id), historyOption(options)),
        [setStack, id],
    );

    return useMemo(() => ({ isOpen, entityId, depth, openRoot, close }), [isOpen, entityId, depth, openRoot, close]);
}

/**
 * Live max-inline widths of open layers keyed by depth — the geometry the peek math needs. A tiny
 * external store (no state library): each open stacked sheet publishes its width, and any buried layer
 * reads the top layer's width through `useSyncExternalStore`.
 */
const layerWidthStore = (() => {
    let widths: Readonly<Record<number, string>> = {};
    const listeners = new Set<() => void>();
    const emit = () => {
        for (const listener of listeners) listener();
    };
    return {
        set(depth: number, width: string) {
            if (widths[depth] === width) return;
            widths = { ...widths, [depth]: width };
            emit();
        },
        remove(depth: number, width: string) {
            if (widths[depth] !== width) return;
            const next = { ...widths };
            delete next[depth];
            widths = next;
            emit();
        },
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        getSnapshot: () => widths,
    };
})();

const EMPTY_WIDTHS: Readonly<Record<number, string>> = {};

/** What a stacked sheet root applies on top of a plain controlled sheet. */
export interface StackedSheetRoot {
    /** Popup style carrying `--sheet-peek` for buried layers (`undefined` on the top layer / phones). */
    style: CSSProperties | undefined;
    /** Stacking offset so deeper layers paint above shallower ones regardless of mount order. */
    stackIndex: number | undefined;
    /** The caller's `onOpenChange` with dismissals aimed at a layer above this one swallowed. */
    onOpenChange: (open: boolean) => void;
}

/**
 * The stack behaviors every stacked sheet root needs and the plain panel-kit sheet must not know about:
 *
 * - **Buried-dismiss guard.** Sibling dialogs all receive the same Esc / outside press; only the top
 *   layer may honor it, or one keypress collapses the whole stack. Programmatic closes are unaffected.
 * - **Peek.** Publishes this layer's width and computes its `--sheet-peek` from the top layer's.
 * - **Z order.** `stackIndex` = depth. Hosts keep providing the last open depth while a layer slides
 *   out, so a closing layer keeps its place in the stack until it unmounts.
 */
export function useStackedSheetRoot(open: boolean, width: string, onOpenChange: (open: boolean) => void): StackedSheetRoot {
    const layer = useSheetLayer();
    const [stack] = useSheetStack();
    const depth = layer?.depth ?? -1;
    const isDesktop = useMediaQuery(MD_UP_QUERY);
    const widths = useSyncExternalStore(layerWidthStore.subscribe, layerWidthStore.getSnapshot, () => EMPTY_WIDTHS);

    useEffect(() => {
        if (!open || depth < 0) return;
        layerWidthStore.set(depth, width);
        return () => layerWidthStore.remove(depth, width);
    }, [open, depth, width]);

    const levelsAbove = open && depth >= 0 ? stack.length - 1 - depth : 0;
    const buried = levelsAbove > 0;
    const topWidth = widths[stack.length - 1];
    const peek = isDesktop && topWidth !== undefined ? computeSheetPeek(levelsAbove, width, topWidth) : undefined;

    return {
        style: peek === undefined ? undefined : ({ "--sheet-peek": peek } as CSSProperties),
        stackIndex: depth >= 0 ? depth : undefined,
        onOpenChange: (next) => {
            if (!next && buried) return;
            onOpenChange(next);
        },
    };
}
