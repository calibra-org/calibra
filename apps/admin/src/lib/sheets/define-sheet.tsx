"use client";

import { type ComponentType, lazy, type ReactNode, Suspense, useCallback, useMemo, useState } from "react";

import { Spinner } from "#/components/ui/spinner";

import type { SheetId } from "./ids";
import { type SheetLayer, type SheetNavigateOptions, SheetLayerProvider, useSheetState } from "./stack";

/** The keys of `TModule` whose exports are React components — the valid `exportName` choices. */
type ComponentExportKeys<TModule> = {
    [K in keyof TModule]-?: TModule[K] extends ComponentType<never> ? K : never;
}[keyof TModule];

/** The controller a sheet's `Shell` receives. */
export interface SheetController {
    /** Sheet id (its name in `?sheets=`). */
    id: SheetId;
    /** Whether this sheet holds a layer in the stack. */
    isOpen: boolean;
    /** Entity handle while open, else `""`. */
    entityId: string;
    /** Stack index while open, else `-1`. */
    depth: number;
    /** Open this sheet as a fresh root stack, prefetching its chunk. */
    openRoot: (entity: string, options?: SheetNavigateOptions) => void;
    /** Close this sheet's layer and everything above it. */
    close: (options?: SheetNavigateOptions) => void;
    /** Start loading the content chunk without opening the sheet (hover / focus intent). */
    prefetch: () => void;
}

/** Props a sheet's `Shell` component receives. */
export interface SheetShellProps {
    sheet: SheetController;
    /** The lazily-loaded content (already wrapped in its loading fallback). */
    children: ReactNode;
}

export interface DefineSheetParams<TModule extends Record<string, unknown>> {
    /** The sheet id — its layer name in `?sheets=`. */
    id: SheetId;
    /** Dynamic import of the module holding the content component. */
    load: () => Promise<TModule>;
    /** Name of the content component exported by that module. */
    exportName: ComponentExportKeys<TModule>;
    /** Chrome around the content: owns the panel-kit sheet root, header and close behavior. */
    Shell: ComponentType<SheetShellProps>;
    /**
     * Minimum time the loading fallback stays up on a cold load, so a chunk that resolves in a few
     * milliseconds doesn't flash a spinner for one frame. Default 300ms. Warm opens skip it.
     */
    loaderMinDurationMs?: number;
}

export interface DefinedSheet {
    /** Host to mount permanently in `SheetsHost`: Shell + Suspense-wrapped lazy content. */
    Host: ComponentType;
    /** Controller hook for page-level openers (rows, buttons). */
    useSheet: () => SheetController;
    /** Prefetch the content chunk. */
    load: () => Promise<void>;
}

/** Centered spinner shown while a sheet's content chunk loads. */
function SheetLoading() {
    return (
        <div className="flex flex-1 items-center justify-center py-24">
            <Spinner className="text-muted-foreground" />
        </div>
    );
}

/**
 * Declare one stacked sheet in one place: its `?sheets=` id, a typed lazy content export, the Shell
 * that wraps it, and a permanently-mounted `Host`.
 *
 * The Host must be mounted *before* the sheet opens: Base UI only applies `data-starting-style` (the
 * enter animation's from-state) when `open` flips to true on an already-rendered root, so a host
 * mounted at open-time would pop in without sliding. A closed root renders no DOM (the portal stays
 * unmounted), so mounting every Host up front costs nothing.
 */
export function defineSheet<TModule extends Record<string, unknown>>(params: DefineSheetParams<TModule>): DefinedSheet {
    const { id, load, exportName, Shell, loaderMinDurationMs = 300 } = params;

    let loadPromise: Promise<TModule> | null = null;
    let loaded = false;
    const loadOnce = (): Promise<TModule> => {
        if (loadPromise === null) {
            loadPromise = load().then(
                (mod) => {
                    loaded = true;
                    return mod;
                },
                (error: unknown) => {
                    loadPromise = null;
                    throw error;
                },
            );
        }
        return loadPromise;
    };

    const Lazy = lazy(async () => {
        const startedAt = Date.now();
        const wasLoaded = loaded;
        const mod = await loadOnce();
        const remaining = loaderMinDurationMs - (Date.now() - startedAt);
        if (!wasLoaded && remaining > 0) {
            await new Promise((resolve) => {
                window.setTimeout(resolve, remaining);
            });
        }
        return { default: mod[exportName] as ComponentType };
    });

    function useSheet(): SheetController {
        const state = useSheetState(id);
        const prefetch = useCallback(() => void loadOnce().catch(() => undefined), []);
        const openStateRoot = state.openRoot;
        const openRoot = useCallback(
            (entity: string, options?: SheetNavigateOptions) => {
                prefetch();
                openStateRoot(entity, options);
            },
            [prefetch, openStateRoot],
        );
        return useMemo(() => ({ ...state, id, openRoot, prefetch }), [state, openRoot, prefetch]);
    }

    function Host() {
        const sheet = useSheet();
        /**
         * While the sheet slides out, keep providing the layer it last had open: the panel-kit root
         * freezes the rendered content through the exit animation, and that content must keep reading
         * its old entity (not `""`) and keep its z order until it unmounts.
         */
        const [lastOpen, setLastOpen] = useState<SheetLayer>({ depth: -1, entity: "" });
        if (sheet.isOpen && (lastOpen.depth !== sheet.depth || lastOpen.entity !== sheet.entityId)) {
            setLastOpen({ depth: sheet.depth, entity: sheet.entityId });
        }
        const layer = sheet.isOpen ? { depth: sheet.depth, entity: sheet.entityId } : lastOpen;
        /**
         * The layer context wraps the Shell (context crosses the portal), so content can read its own
         * entity and push further sheets above THIS layer. Content mounts only once the sheet opens, so
         * a never-opened host never loads its chunk or fetches.
         */
        return (
            <SheetLayerProvider layer={layer}>
                <Shell sheet={sheet}>
                    {sheet.isOpen ? (
                        <Suspense fallback={<SheetLoading />}>
                            <Lazy />
                        </Suspense>
                    ) : null}
                </Shell>
            </SheetLayerProvider>
        );
    }
    Host.displayName = `SheetHost(${id})`;

    return { Host, useSheet, load: () => loadOnce().then(() => undefined) };
}
