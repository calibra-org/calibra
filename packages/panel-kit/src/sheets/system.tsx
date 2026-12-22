"use client";

import {
    closeSheetLayer,
    openSheetLayer,
    popSheetLayer,
    pushSheetLayer,
    replaceSheetLayer,
    type SheetStackEntry,
    withSheetStack,
} from "@raayti/shared/routes/sheets";
import { useTranslations } from "next-intl";
import {
    type AnchorHTMLAttributes,
    type ComponentType,
    createContext,
    type CSSProperties,
    lazy,
    type MouseEvent,
    type ReactNode,
    Suspense,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";

import { Button, IconButton } from "../button";
import { ArrowStart, SearchX } from "../icons";
import { cn } from "../lib/cn";
import {
    SHEET_SIZE_WIDTH,
    SheetBody,
    SheetCloseFallback,
    SheetContent,
    type SheetContentProps,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetRoot,
    type SheetSize,
    SheetTitle,
} from "../sheet";
import { Spinner } from "../spinner";

import { readSheetMemory, writeSheetMemory } from "./memory";
import type { SheetParamsSchema } from "./params";
import { computeSheetPeek } from "./peek";

/* ------------------------------------------------------------------------------------------------
 * Contracts
 * ---------------------------------------------------------------------------------------------- */

/** How a stack write lands in the browser's history. */
export interface SheetWriteOptions {
    /**
     * Replace the current history entry instead of pushing one. Only for lateral moves inside a layer
     * (previous / next record), so Back leaves the sheet instead of replaying every record visited.
     */
    replace?: boolean;
}

/** Closing a layer: a history write, plus whether a dirty form may be dropped without asking. */
export interface SheetCloseOptions extends SheetWriteOptions {
    /** Close without the unsaved-changes question (after a save, or an explicit «انصراف»). */
    discard?: boolean;
}

/**
 * The URL half of the system, supplied by each app (it owns the router adapter): the parsed
 * `?sheets=` stack, a functional writer that pushes (or replaces) one history entry per write, and a
 * href builder that keeps the rest of the current query.
 */
export interface SheetStackStore {
    stack: readonly SheetStackEntry[];
    write: (update: (current: readonly SheetStackEntry[]) => SheetStackEntry[], options?: SheetWriteOptions) => void;
    href: (stack: readonly SheetStackEntry[]) => string;
}

/** The unsaved-changes guard a layer asks before it closes (the admin's `LeaveGuardApi` fits as is). */
export interface SheetGuardApi {
    /** Ask «تغییرات ذخیره نشده‌اند» when dirty; resolves `true` straight away when clean. */
    confirm: () => Promise<boolean>;
    /** Disarm (dropping any history sentinel) and then run `navigate`. */
    leave: (navigate: () => void) => Promise<void>;
}

/** The layer a piece of sheet content renders inside. */
export interface SheetLayer {
    /** The sheet id that owns the layer. */
    sheet: string;
    /** Index in the stack (root = 0), `-1` while the layer is closed. */
    depth: number;
    /** The raw entity handle (`""` while closed). */
    entity: string;
}

/** What a host hands its content: the guarded close and the guard slot. */
interface SheetHostControls {
    close: (options?: SheetCloseOptions) => Promise<void>;
    registerGuard: (guard: SheetGuardApi) => () => void;
}

const SheetLayerContext = createContext<SheetLayer | null>(null);
const SheetHostContext = createContext<SheetHostControls | null>(null);

/** How an opener places a sheet relative to the layer it is called from. */
export type SheetOpenMode =
    /** Page level: a fresh one-layer stack. Inside a sheet: on top of the caller (dropping anything above it). */
    | "open"
    /** On top of everything open, wherever the caller is. */
    | "push"
    /** Swap the caller's own layer (prev / next record); always a history replace. */
    | "replace";

export interface SheetOpenOptions extends SheetWriteOptions {
    mode?: SheetOpenMode;
}

/** The controller a page-level opener (a row, a button, a command) reads for one sheet. */
export interface SheetController<P> {
    id: string;
    /** Whether the sheet holds a layer in the stack. */
    isOpen: boolean;
    /** Raw entity handle while open, else `""`. */
    entityId: string;
    /** The typed params while open (and valid), else `null`. */
    params: P | null;
    /** Stack index while open, else `-1`. */
    depth: number;
    /** Open as a fresh root stack, prefetching the content chunk. */
    open: (params: P, options?: SheetWriteOptions) => void;
    /** Close this layer and everything above it. A host's Shell receives the guarded version. */
    close: (options?: SheetCloseOptions) => void;
    /** Start loading the content chunk (hover / focus intent). */
    prefetch: () => void;
}

/** Props a sheet's Shell receives. */
export interface SheetShellProps<P = unknown> {
    sheet: SheetController<P>;
    /** The content: the lazy body in its loading fallback, or the not-found state. */
    children: ReactNode;
}

/** The keys of `TModule` whose exports are React components: the valid `exportName` choices. */
type ComponentExportKeys<TModule> = {
    // oxlint-disable-next-line typescript/no-explicit-any -- any props: the export's own props become the Host's
    [K in keyof TModule]-?: TModule[K] extends ComponentType<any> ? K : never;
}[keyof TModule];

/** The props a content export takes: they become its Host's props. */
type HostPropsOf<T> = T extends ComponentType<infer Props> ? Props : never;

/** Chrome options for the default Shell (a `StackedSheet`); pass a component for anything else. */
export type SheetShellOptions = Omit<StackedSheetProps, "open" | "onOpenChange" | "children">;

/**
 * Where a sheet's Host is mounted. `global` sheets mount once in the app's sheets host and can open
 * over any page; `page` sheets need state only their page has (a form context, list-only handlers)
 * and are mounted by that page, so their `?sheets=` layer only renders there.
 */
export type SheetScope = "global" | "page";

export interface DefineSheetParams<TId extends string, TModule, K extends ComponentExportKeys<TModule>, P> {
    /** The sheet id: its layer name in `?sheets=` (dotted kebab, e.g. `deals.detail`). */
    id: TId;
    /** How the layer's entity handle maps to typed params. */
    params: SheetParamsSchema<P>;
    /** Dynamic import of the module holding the content component. */
    load: () => Promise<TModule>;
    /** The content component's export name. Its props become the Host's props (page-scoped sheets). */
    exportName: K;
    /** Defaults to `global`. */
    scope?: SheetScope;
    /** The chrome: `StackedSheet` options, or a Shell component. */
    shell?: SheetShellOptions | ComponentType<SheetShellProps<P>>;
    /** Minimum time the cold-load spinner stays up, so a fast chunk does not flash. Default 300ms. */
    loaderMinDurationMs?: number;
}

export interface DefinedSheet<TId extends string, P, THostProps> {
    id: TId;
    scope: SheetScope;
    params: SheetParamsSchema<P>;
    /** The `?sheets=` segment for `params`, for route links (`routes.x.generate(…, { sheets: [entry] })`). */
    entry: (params: P) => SheetStackEntry;
    /** A query-only href that opens this sheet as a fresh stack over the current page. */
    href: (params: P) => string;
    /** Page-level controller. */
    useSheet: () => SheetController<P>;
    /** A layer-aware opener: from inside a sheet it stacks above the caller (or replaces it). */
    useOpen: () => (params: P, options?: SheetOpenOptions) => void;
    /** Inside the content: the layer's typed params (`null` when the handle is invalid). */
    useParams: () => P | null;
    /** Publish the list order prev / next steps through (call from the list that opens the sheet). */
    usePublishSequence: (items: readonly P[]) => void;
    /** Inside the content: the previous and next records of the published list, if any. */
    useNeighbours: () => { prev: P | null; next: P | null; index: number; total: number };
    /** The host: mounted once (global) or by its page (page scope, with the content's props). */
    Host: ComponentType<THostProps>;
    /** Prefetch the content chunk. */
    load: () => Promise<void>;
}

/** Props of `StackedSheet`. */
export interface StackedSheetProps extends Omit<SheetContentProps, "title" | "children" | "stackIndex" | "width" | "size"> {
    open: boolean;
    /** Called when the sheet asks to close (Esc, backdrop, ×). Dismissals aimed at a layer above are filtered out. */
    onOpenChange: (open: boolean) => void;
    /** Standard header title. Omit it when the content owns its header (it must render a `SheetTitle`). */
    title?: ReactNode;
    /** Supporting copy under the title; ignored without `title`. */
    description?: ReactNode;
    /** Width preset. Defaults to `lg` (28rem). */
    size?: SheetSize;
    /** Custom max inline size when no preset fits (the peek math reads it, so declare it here). */
    width?: string;
    children: ReactNode;
}

/* ------------------------------------------------------------------------------------------------
 * Shared module state
 * ---------------------------------------------------------------------------------------------- */

/** A tiny external store: listeners plus a snapshot, so hooks read it with `useSyncExternalStore`. */
function createStore<T>(initial: T) {
    let value = initial;
    const listeners = new Set<() => void>();
    return {
        get: () => value,
        set(next: T) {
            if (Object.is(next, value)) return;
            value = next;
            for (const listener of listeners) listener();
        },
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}

/** Live max-inline widths of open layers keyed by depth: the geometry the peek math needs. */
const layerWidths = createStore<Readonly<Record<number, string>>>({});
const EMPTY_WIDTHS: Readonly<Record<number, string>> = {};

/**
 * The ordered entities a list published for prev / next, keyed by sheet id. A sheet's host lives
 * outside the list, so it cannot get the rows as props; when nothing is published (a deep link with
 * no list on screen) prev / next simply disable.
 */
const sequences = createStore<Readonly<Record<string, readonly string[]>>>({});
const EMPTY_SEQUENCE: readonly string[] = [];

function sameSequence(a: readonly string[] | undefined, b: readonly string[]): boolean {
    return a !== undefined && a.length === b.length && a.every((value, index) => value === b[index]);
}

const DESKTOP_QUERY = "(min-width: 768px)";

function subscribeDesktop(listener: () => void) {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
    const query = window.matchMedia(DESKTOP_QUERY);
    query.addEventListener("change", listener);
    return () => query.removeEventListener("change", listener);
}

function isDesktopNow(): boolean {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DESKTOP_QUERY).matches;
}

/* ------------------------------------------------------------------------------------------------
 * Layer-scoped hooks (no store needed)
 * ---------------------------------------------------------------------------------------------- */

/** The enclosing sheet layer, or `null` at page level. */
export function useSheetLayer(): SheetLayer | null {
    return useContext(SheetLayerContext);
}

/** The enclosing sheet's raw entity handle (`""` gates queries off while the layer is closed). */
export function useSheetEntity(): string {
    return useContext(SheetLayerContext)?.entity ?? "";
}

/**
 * Register the content's unsaved-changes guard with its layer while `guard` is set: closing the
 * layer (Esc, ×, backdrop, a Cancel through `useCloseSheet`) then asks first, and a confirmed close
 * drops the guard's history sentinel before the stack write, so Back never gains a dead step.
 */
export function useSheetGuard(guard: SheetGuardApi | null): void {
    const host = useContext(SheetHostContext);
    const register = host?.registerGuard;
    useEffect(() => {
        if (guard === null || register === undefined) return;
        return register(guard);
    }, [guard, register]);
}

/** A layer's memory scope (`<sheet>~<entity>`), or `null` outside an open layer. */
function useMemoryScope(): string | null {
    const layer = useContext(SheetLayerContext);
    return layer === null || layer.entity === "" ? null : `${layer.sheet}~${layer.entity}`;
}

/**
 * A ref for the layer's scroll container that remembers its offset per record: a sheet restored by
 * Back, Forward or a reload lands where the operator left it. Restoring retries for a few frames,
 * because the body grows as its data arrives.
 */
export function useSheetScrollMemory<T extends HTMLElement>(): (node: T | null) => (() => void) | undefined {
    const scope = useMemoryScope();
    return useCallback(
        (node: T | null) => {
            if (node === null || scope === null || typeof window === "undefined") return undefined;
            const saved = readSheetMemory(scope, "scroll");
            let restoreFrame = 0;
            if (typeof saved === "number" && saved > 0) {
                let tries = 0;
                const restore = () => {
                    node.scrollTop = saved;
                    tries += 1;
                    if (node.scrollTop < saved - 1 && tries < 40) restoreFrame = window.requestAnimationFrame(restore);
                };
                restoreFrame = window.requestAnimationFrame(restore);
            }
            let frame = 0;
            const onScroll = () => {
                if (frame !== 0) return;
                frame = window.requestAnimationFrame(() => {
                    frame = 0;
                    writeSheetMemory(scope, "scroll", node.scrollTop);
                });
            };
            const stopRestoring = () => window.cancelAnimationFrame(restoreFrame);
            node.addEventListener("scroll", onScroll, { passive: true });
            node.addEventListener("wheel", stopRestoring, { passive: true, once: true });
            node.addEventListener("touchstart", stopRestoring, { passive: true, once: true });
            return () => {
                window.cancelAnimationFrame(restoreFrame);
                window.cancelAnimationFrame(frame);
                node.removeEventListener("scroll", onScroll);
            };
        },
        [scope],
    );
}

/**
 * `useState` remembered per record for the session (the open tab, an expanded section): a restored
 * layer comes back as it was. Values must be JSON-serialisable.
 */
export function useSheetViewState<T>(key: string, initial: T): [T, (next: T) => void] {
    const scope = useMemoryScope();
    const read = useCallback(
        (from: string | null): T => {
            const saved = from === null ? undefined : readSheetMemory(from, key);
            return saved === undefined ? initial : (saved as T);
            // oxlint-disable-next-line react-hooks/exhaustive-deps -- `initial` is a seed; a new literal each render must not reset the state
        },
        [key],
    );
    const [state, setState] = useState<{ scope: string | null; value: T }>(() => ({ scope, value: read(scope) }));
    /** A lateral move (prev / next) changes the scope: re-seed from that record's memory. */
    if (state.scope !== scope) setState({ scope, value: read(scope) });
    const set = useCallback(
        (next: T) => {
            setState({ scope, value: next });
            if (scope !== null) writeSheetMemory(scope, key, next);
        },
        [scope, key],
    );
    return [state.scope === scope ? state.value : read(scope), set];
}

/* ------------------------------------------------------------------------------------------------
 * Presentational pieces
 * ---------------------------------------------------------------------------------------------- */

/**
 * Centred spinner while a sheet's chunk or record loads, closable even when the shell has no × of its
 * own. Pass `closable={false}` under a header that already has one.
 */
export function SheetLoading({ className, closable = true }: { className?: string; closable?: boolean }) {
    const t = useTranslations("PanelKit.sheets");
    return (
        <>
            <output aria-label={t("loading")} className={cn("flex flex-1 items-center justify-center py-24", className)}>
                <Spinner className="text-muted-foreground" />
            </output>
            {closable ? <SheetCloseFallback /> : null}
        </>
    );
}

/**
 * «Back» to the layer below: rendered only in a stacked layer (depth > 0), it closes this layer
 * (through the guard) and reveals the one under it. Put it at the start of a custom header.
 */
export function SheetBackButton({ className }: { className?: string }) {
    const t = useTranslations("PanelKit.sheets");
    const layer = useContext(SheetLayerContext);
    const host = useContext(SheetHostContext);
    if (layer === null || layer.depth <= 0 || host === null) return null;
    return (
        <IconButton
            variant="ghost"
            size="sm"
            aria-label={t("back")}
            title={t("back")}
            className={cn("-ms-1.5 shrink-0", className)}
            onClick={() => void host.close()}
        >
            <ArrowStart className="size-4" aria-hidden="true" />
        </IconButton>
    );
}

/**
 * The record a sheet addresses doesn't exist (a bad or stale link, a deleted record): said inside the
 * sheet, with a way out, instead of an empty panel. The host renders it for a handle its params schema
 * rejects; content renders it when its record query comes back 404.
 */
export function SheetNotFound({ title, description }: { title?: ReactNode; description?: ReactNode }) {
    const t = useTranslations("PanelKit.sheets");
    const host = useContext(SheetHostContext);
    return (
        <>
            <SheetHeader className="flex-row items-center gap-2">
                <SheetBackButton />
                <SheetTitle>{title ?? t("notFoundTitle")}</SheetTitle>
            </SheetHeader>
            <div
                data-testid="sheet-not-found"
                className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center"
            >
                <SearchX className="size-8 text-muted-foreground" aria-hidden="true" />
                <SheetDescription className="max-w-xs">{description ?? t("notFoundBody")}</SheetDescription>
                {host === null ? null : (
                    <Button size="sm" onClick={() => void host.close({ discard: true })}>
                        {t("close")}
                    </Button>
                )}
            </div>
        </>
    );
}

/**
 * The standard chrome of a sheet's content: header (the stacked «Back», the title, a description, a ×),
 * a scrolling body that remembers its offset per record, and an optional pinned footer. Content that
 * used panel-kit's convenience `<Sheet title description footer>` renders this inside its layer.
 */
export function SheetFrame({
    title,
    description,
    footer,
    children,
    bodyClassName,
}: {
    title: ReactNode;
    description?: ReactNode;
    footer?: ReactNode;
    children: ReactNode;
    bodyClassName?: string;
}) {
    const scrollMemory = useSheetScrollMemory<HTMLDivElement>();
    return (
        <>
            <SheetHeader className="pe-12">
                <div className="flex min-w-0 items-center gap-1">
                    <SheetBackButton />
                    <SheetTitle className="truncate">{title}</SheetTitle>
                </div>
                {description === undefined ? null : <SheetDescription>{description}</SheetDescription>}
            </SheetHeader>
            <SheetBody ref={scrollMemory} className={bodyClassName}>
                {children}
            </SheetBody>
            {footer === undefined ? null : <SheetFooter>{footer}</SheetFooter>}
            <SheetCloseFallback />
        </>
    );
}

/* ------------------------------------------------------------------------------------------------
 * The system
 * ---------------------------------------------------------------------------------------------- */

export interface SheetSystemConfig {
    /** The app's `?sheets=` adapter (router-specific; see `SheetStackStore`). */
    useStackStore: () => SheetStackStore;
}

/**
 * Build one app's sheet system over its URL adapter. Everything is typed by the app's sheet id union,
 * so a typo'd id is a compile error; the returned members are the whole public API (see README.md).
 */
export function createSheetSystem<TId extends string>({ useStackStore }: SheetSystemConfig) {
    /** The parsed stack (root first). */
    function useSheetStack(): readonly SheetStackEntry[] {
        return useStackStore().stack;
    }

    /** Whether the enclosing layer is the top one (only the top layer owns keyboard shortcuts). */
    function useIsTopSheet(): boolean {
        const layer = useContext(SheetLayerContext);
        const stack = useSheetStack();
        return layer !== null && layer.depth >= 0 && layer.depth === stack.length - 1;
    }

    /**
     * Layer-aware navigation, from anywhere: page code, sheet content, a command. Inside a sheet the
     * openers work relative to the caller's layer and `close` is the layer's guarded close.
     */
    function useSheetNavigation() {
        const { stack, write, href } = useStackStore();
        const layer = useContext(SheetLayerContext);
        const host = useContext(SheetHostContext);
        const depth = layer?.depth ?? -1;
        return useMemo(() => {
            const next = (current: readonly SheetStackEntry[], entry: SheetStackEntry, mode: SheetOpenMode) => {
                if (mode === "push") return pushSheetLayer(current, entry);
                if (mode === "replace") return replaceSheetLayer(current, depth, entry);
                return openSheetLayer(current, depth, entry);
            };
            return {
                open: (entry: SheetStackEntry, options?: SheetOpenOptions) => {
                    const mode = options?.mode ?? "open";
                    write((current) => next(current, entry, mode), { replace: mode === "replace" || options?.replace === true });
                },
                push: (entry: SheetStackEntry, options?: SheetWriteOptions) =>
                    write((current) => pushSheetLayer(current, entry), options),
                replace: (entry: SheetStackEntry) =>
                    write((current) => replaceSheetLayer(current, depth, entry), { replace: true }),
                /** The enclosing layer's guarded close (no-op at page level). */
                close: (options?: SheetCloseOptions) => (host === null ? Promise.resolve() : host.close(options)),
                pop: (options?: SheetWriteOptions) => write((current) => popSheetLayer(current), options),
                /** Close every layer. */
                clear: (options?: SheetWriteOptions) => write(() => [], options),
                /** The href an opener with `mode` would navigate to (for real `<a>`s: middle-click, copy link). */
                href: (entry: SheetStackEntry, mode: SheetOpenMode = "open") => href(next(stack, entry, mode)),
            };
        }, [stack, write, href, depth, host]);
    }

    /** Close the enclosing layer from inside its content (guarded; `{ discard: true }` after a save). */
    function useCloseSheet(): (options?: SheetCloseOptions) => void {
        const host = useContext(SheetHostContext);
        return useCallback((options?: SheetCloseOptions) => void host?.close(options), [host]);
    }

    /**
     * The stack behaviours a stacked root adds on top of a plain controlled sheet:
     *
     * - **Buried-dismiss guard.** Sibling dialogs all receive the same Esc / outside press; only the top
     *   layer honours it, or one keypress collapses the whole stack.
     * - **Peek.** Publishes this layer's width and offsets a buried layer by one stair step.
     * - **Z order.** `stackIndex` = depth, kept while a layer slides out.
     */
    function useStackedSheetRoot(open: boolean, width: string, onOpenChange: (open: boolean) => void) {
        const layer = useContext(SheetLayerContext);
        const stack = useSheetStack();
        const depth = layer?.depth ?? -1;
        const isDesktop = useSyncExternalStore(subscribeDesktop, isDesktopNow, () => false);
        const widths = useSyncExternalStore(layerWidths.subscribe, layerWidths.get, () => EMPTY_WIDTHS);

        useEffect(() => {
            if (!open || depth < 0) return;
            layerWidths.set({ ...layerWidths.get(), [depth]: width });
            return () => {
                const current = layerWidths.get();
                if (current[depth] !== width) return;
                const rest = { ...current };
                delete rest[depth];
                layerWidths.set(rest);
            };
        }, [open, depth, width]);

        const levelsAbove = open && depth >= 0 ? stack.length - 1 - depth : 0;
        const buried = levelsAbove > 0;
        const topWidth = widths[stack.length - 1];
        const peek = isDesktop && topWidth !== undefined ? computeSheetPeek(levelsAbove, width, topWidth) : undefined;

        return {
            style: peek === undefined ? undefined : ({ "--sheet-peek": peek } as CSSProperties),
            stackIndex: depth >= 0 ? depth : undefined,
            buried,
            onOpenChange: (next: boolean) => {
                if (!next && buried) return;
                onOpenChange(next);
            },
        };
    }

    /**
     * A stacked (`?sheets=`) layer. The content supplies its body and footer (or pass `title` for the
     * standard header with the stacked «Back»). Use `StackedDetailSheet` for header + scrolling body.
     */
    function StackedSheet({
        open,
        onOpenChange,
        title,
        description,
        size = "lg",
        width,
        className,
        style,
        withCloseButton = true,
        children,
        ...contentProps
    }: StackedSheetProps) {
        const resolvedWidth = width ?? SHEET_SIZE_WIDTH[size];
        const root = useStackedSheetRoot(open, resolvedWidth, onOpenChange);
        return (
            <SheetRoot open={open} onOpenChange={root.onOpenChange}>
                <SheetContent
                    side="end"
                    {...contentProps}
                    width={resolvedWidth}
                    style={root.style === undefined ? style : { ...style, ...root.style }}
                    stackIndex={root.stackIndex}
                    withCloseButton={withCloseButton}
                    data-sheet-buried={root.buried ? "" : undefined}
                    className={className}
                >
                    {title === undefined ? null : (
                        <SheetHeader>
                            <div className="flex min-w-0 items-center gap-1">
                                <SheetBackButton />
                                <SheetTitle className="truncate">{title}</SheetTitle>
                            </div>
                            {description === undefined ? null : <SheetDescription>{description}</SheetDescription>}
                        </SheetHeader>
                    )}
                    {children}
                </SheetContent>
            </SheetRoot>
        );
    }

    /** A stacked layer with the house detail chrome: header, scroll-remembering body, optional footer. */
    function StackedDetailSheet({
        footer,
        children,
        ...props
    }: Omit<StackedSheetProps, "title"> & { title: ReactNode; footer?: ReactNode }) {
        return (
            <StackedSheet {...props}>
                <SheetBody>{children}</SheetBody>
                {footer === undefined ? null : <SheetFooter>{footer}</SheetFooter>}
            </StackedSheet>
        );
    }

    /**
     * A real link that opens a sheet: a plain left click writes the stack (layer-aware, no page
     * navigation, marked `data-sheet-link` so a dirty page's leave guard lets it through); a modified
     * click or middle click opens the same URL in a new tab.
     */
    function SheetLink({
        to,
        mode = "open",
        onClick,
        children,
        ...anchor
    }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
        to: SheetStackEntry;
        mode?: Exclude<SheetOpenMode, "replace">;
    }) {
        const nav = useSheetNavigation();
        const onAnchorClick = (event: MouseEvent<HTMLAnchorElement>) => {
            onClick?.(event);
            if (event.defaultPrevented || event.button !== 0) return;
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            nav.open(to, { mode });
        };
        return (
            <a {...anchor} href={nav.href(to, mode)} data-sheet-link="" onClick={onAnchorClick}>
                {children}
            </a>
        );
    }

    /** One sheet's live slice of the stack (raw, unguarded writes). */
    function useLayerState(id: TId) {
        const { stack, write } = useStackStore();
        const depth = stack.findIndex((entry) => entry.sheet === id);
        const entityId = stack[depth]?.entity ?? "";
        const openRoot = useCallback(
            (entity: string, options?: SheetWriteOptions) => write(() => [{ sheet: id, entity }], options),
            [write, id],
        );
        const close = useCallback(
            (options?: SheetWriteOptions) => write((current) => closeSheetLayer(current, id), options),
            [write, id],
        );
        return { isOpen: depth !== -1, depth, entityId, openRoot, close };
    }

    /**
     * Declare one sheet: its id and params, its lazy content, its chrome and its scope. Returns typed
     * openers and hrefs, the content-side hooks and the Host to mount.
     *
     * The Host must be mounted *before* the sheet opens (Base UI only plays the enter transition when
     * `open` flips on an already-rendered root); a closed host renders no DOM and loads no code.
     */
    function defineSheet<TModule, K extends ComponentExportKeys<TModule>, P>(
        definition: DefineSheetParams<TId, TModule, K, P>,
    ): DefinedSheet<TId, P, HostPropsOf<TModule[K]>> {
        const { id, params: schema, load, exportName, scope = "global", shell, loaderMinDurationMs = 300 } = definition;
        type HostProps = HostPropsOf<TModule[K]>;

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
                    setTimeout(resolve, remaining);
                });
            }
            return { default: mod[exportName] as unknown as ComponentType<Record<string, unknown>> };
        });

        const entry = (params: P): SheetStackEntry => ({ sheet: id, entity: schema.serialize(params) });
        const prefetch = () => void loadOnce().catch(() => undefined);

        function useSheet(): SheetController<P> {
            const state = useLayerState(id);
            const { openRoot, close } = state;
            const params = state.isOpen ? schema.parse(state.entityId) : null;
            const open = useCallback(
                (next: P, options?: SheetWriteOptions) => {
                    prefetch();
                    openRoot(schema.serialize(next), options);
                },
                [openRoot],
            );
            /** `params` is re-parsed each render; key the memo on the handle so the object stays stable. */
            // oxlint-disable-next-line react-hooks/exhaustive-deps -- `params` is derived from `entityId`
            const stableParams = useMemo(() => params, [state.entityId, state.isOpen]);
            return useMemo(
                () => ({
                    id,
                    isOpen: state.isOpen,
                    entityId: state.entityId,
                    params: stableParams,
                    depth: state.depth,
                    open,
                    close,
                    prefetch,
                }),
                [state.isOpen, state.entityId, stableParams, state.depth, open, close],
            );
        }

        function useOpen() {
            const nav = useSheetNavigation();
            return useCallback(
                (params: P, options?: SheetOpenOptions) => {
                    prefetch();
                    nav.open(entry(params), options);
                },
                [nav],
            );
        }

        function useParams(): P | null {
            const entity = useSheetEntity();
            return useMemo(() => (entity === "" ? null : schema.parse(entity)), [entity]);
        }

        function usePublishSequence(items: readonly P[]) {
            const entities = useMemo(() => items.map((item) => schema.serialize(item)), [items]);
            useEffect(() => {
                const current = sequences.get();
                if (!sameSequence(current[id], entities)) sequences.set({ ...current, [id]: entities });
            }, [entities]);
            useEffect(
                () => () => {
                    const rest = { ...sequences.get() };
                    delete rest[id];
                    sequences.set(rest);
                },
                [],
            );
        }

        function useNeighbours() {
            const entity = useSheetEntity();
            const all = useSyncExternalStore(sequences.subscribe, sequences.get, sequences.get);
            const list = all[id] ?? EMPTY_SEQUENCE;
            const index = list.indexOf(entity);
            return useMemo(() => {
                const at = (offset: number) => {
                    const handle = index === -1 ? undefined : list[index + offset];
                    return handle === undefined ? null : schema.parse(handle);
                };
                return { prev: at(-1), next: at(1), index, total: list.length };
            }, [list, index]);
        }

        function DefaultShell({ sheet, children }: SheetShellProps<P>) {
            const options = (shell ?? {}) as SheetShellOptions;
            return (
                <StackedSheet
                    {...options}
                    open={sheet.isOpen}
                    onOpenChange={(next) => {
                        if (!next) sheet.close();
                    }}
                >
                    {children}
                </StackedSheet>
            );
        }
        const Shell: ComponentType<SheetShellProps<P>> = typeof shell === "function" ? shell : DefaultShell;

        function Host(props: HostProps) {
            const sheet = useSheet();
            const rawClose = sheet.close;
            /**
             * While the sheet slides out, keep providing the layer it last had open: the panel-kit root
             * freezes the rendered content through the exit animation, and that content must keep its
             * entity (not `""`) and its z order until it unmounts.
             */
            const [lastOpen, setLastOpen] = useState<SheetLayer>({ sheet: id, depth: -1, entity: "" });
            if (sheet.isOpen && (lastOpen.depth !== sheet.depth || lastOpen.entity !== sheet.entityId)) {
                setLastOpen({ sheet: id, depth: sheet.depth, entity: sheet.entityId });
            }
            const layer = useMemo<SheetLayer>(
                () => (sheet.isOpen ? { sheet: id, depth: sheet.depth, entity: sheet.entityId } : lastOpen),
                [sheet.isOpen, sheet.depth, sheet.entityId, lastOpen],
            );

            const guardRef = useRef<SheetGuardApi | null>(null);
            const close = useCallback(
                async (options?: SheetCloseOptions) => {
                    const guard = guardRef.current;
                    if (guard === null) {
                        rawClose(options);
                        return;
                    }
                    if (options?.discard !== true && !(await guard.confirm())) return;
                    await guard.leave(() => rawClose(options));
                },
                [rawClose],
            );
            const controls = useMemo<SheetHostControls>(
                () => ({
                    close,
                    registerGuard: (guard) => {
                        guardRef.current = guard;
                        return () => {
                            if (guardRef.current === guard) guardRef.current = null;
                        };
                    },
                }),
                [close],
            );
            const shellSheet = useMemo<SheetController<P>>(
                () => ({ ...sheet, close: (options) => void close(options) }),
                [sheet, close],
            );

            const valid = layer.entity !== "" && schema.parse(layer.entity) !== null;
            let content: ReactNode = null;
            if (sheet.isOpen) {
                content = valid ? (
                    <Suspense fallback={<SheetLoading />}>
                        <Lazy {...(props as Record<string, unknown>)} />
                    </Suspense>
                ) : (
                    <SheetNotFound />
                );
            }
            return (
                <SheetLayerContext.Provider value={layer}>
                    <SheetHostContext.Provider value={controls}>
                        <Shell sheet={shellSheet}>{content}</Shell>
                    </SheetHostContext.Provider>
                </SheetLayerContext.Provider>
            );
        }
        Host.displayName = `SheetHost(${id})`;

        return {
            id,
            scope,
            params: schema,
            entry,
            href: (params: P) => withSheetStack("", [entry(params)]),
            useSheet,
            useOpen,
            useParams,
            usePublishSequence,
            useNeighbours,
            Host,
            load: () => loadOnce().then(() => undefined),
        };
    }

    return {
        defineSheet,
        useSheetStack,
        useSheetNavigation,
        useCloseSheet,
        useIsTopSheet,
        useStackedSheetRoot,
        StackedSheet,
        StackedDetailSheet,
        SheetLink,
    };
}
