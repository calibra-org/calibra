import type { StickyConfig } from "./sticky-columns";
import { type DataTableDensity, DEFAULT_DENSITY } from "./types";

/**
 * One table's whole view preference, persisted under a single `localStorage` key
 * (`admin.dataTable.<id>.layout`). Replaces the four per-concern keys (`.cols`, `.order`, `.sizing`,
 * `.density`) the grid used to write; {@link migrateLegacyLayout} folds those in once.
 *
 * Ids are never trusted to match the live columns — the page may have added, removed or renamed
 * one since the layout was saved — so every reader reconciles through {@link resolveColumnOrder}
 * and {@link fitPinning} rather than using the stored arrays as-is.
 */
export interface TableLayout {
    /** Every column id the operator has arranged, in display order. Empty = definition order. */
    order: string[];
    /** Per-column widths in px (`{ [columnId]: px }`). Missing = the column's declared size. */
    widths: Record<string, number>;
    /** Per-column visibility. Missing = visible (or the page's default visibility). */
    visible: Record<string, boolean>;
    /**
     * Columns pinned to the inline-start / inline-end edge, in display order. `undefined` means the
     * operator never changed pinning, so the page's `stickyColumns` default applies.
     */
    pinStart?: string[];
    pinEnd?: string[];
    density: DataTableDensity;
}

export const TABLE_LAYOUT_VERSION = 1;

export interface StoredTableLayout extends TableLayout {
    v: typeof TABLE_LAYOUT_VERSION;
}

export interface LayoutDefaults {
    density?: DataTableDensity;
    visible?: Record<string, boolean>;
}

export function defaultTableLayout(defaults: LayoutDefaults = {}): TableLayout {
    return { order: [], widths: {}, visible: { ...defaults.visible }, density: defaults.density ?? DEFAULT_DENSITY };
}

export function layoutStorageKey(id: string): string {
    return `admin.dataTable.${id}.layout`;
}

/** The pre-unification keys, in the shape {@link migrateLegacyLayout} reads them. */
export function legacyStorageKeys(id: string) {
    return {
        density: `admin.dataTable.${id}.density`,
        visible: `admin.dataTable.${id}.cols`,
        order: `admin.dataTable.${id}.order`,
        widths: `admin.dataTable.${id}.sizing`,
    } as const;
}

const DENSITIES: ReadonlySet<string> = new Set(["comfortable", "cozy", "compact"]);

function parse(raw: string | null): unknown {
    if (raw === null) return undefined;
    try {
        return JSON.parse(raw) as unknown;
    } catch {
        return undefined;
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] | undefined {
    return Array.isArray(value) && value.every((x) => typeof x === "string") ? (value as string[]) : undefined;
}

function numberRecord(value: unknown): Record<string, number> | undefined {
    if (!isRecord(value)) return undefined;
    const out: Record<string, number> = {};
    for (const [key, n] of Object.entries(value)) if (typeof n === "number" && Number.isFinite(n)) out[key] = n;
    return out;
}

function booleanRecord(value: unknown): Record<string, boolean> | undefined {
    if (!isRecord(value)) return undefined;
    const out: Record<string, boolean> = {};
    for (const [key, b] of Object.entries(value)) if (typeof b === "boolean") out[key] = b;
    return out;
}

/**
 * Parses a stored layout, keeping every well-formed field and falling back to `defaults` for the
 * rest. Returns `undefined` when there is nothing usable (absent, corrupt, or a future version).
 */
export function parseStoredLayout(raw: string | null, defaults: LayoutDefaults = {}): TableLayout | undefined {
    const value = parse(raw);
    if (!isRecord(value) || value.v !== TABLE_LAYOUT_VERSION) return undefined;
    const base = defaultTableLayout(defaults);
    const pinStart = stringArray(value.pinStart);
    const pinEnd = stringArray(value.pinEnd);
    return {
        order: stringArray(value.order) ?? base.order,
        widths: numberRecord(value.widths) ?? base.widths,
        visible: booleanRecord(value.visible) ?? base.visible,
        ...(pinStart !== undefined ? { pinStart } : {}),
        ...(pinEnd !== undefined ? { pinEnd } : {}),
        density:
            typeof value.density === "string" && DENSITIES.has(value.density)
                ? (value.density as DataTableDensity)
                : base.density,
    };
}

export function serializeLayout(layout: TableLayout): string {
    const stored: StoredTableLayout = { v: TABLE_LAYOUT_VERSION, ...layout };
    return JSON.stringify(stored);
}

/**
 * Folds the four legacy keys into one layout. `read` returns the raw stored string (or `null`).
 * Returns `undefined` when none of the legacy keys holds anything, so a fresh table stays on its
 * defaults instead of persisting them.
 */
export function migrateLegacyLayout(
    id: string,
    read: (key: string) => string | null,
    defaults: LayoutDefaults = {},
): TableLayout | undefined {
    const keys = legacyStorageKeys(id);
    const density = parse(read(keys.density));
    const visible = booleanRecord(parse(read(keys.visible)));
    const order = stringArray(parse(read(keys.order)));
    const widths = numberRecord(parse(read(keys.widths)));
    const hasDensity = typeof density === "string" && DENSITIES.has(density);
    if (!hasDensity && visible === undefined && order === undefined && widths === undefined) return undefined;
    const base = defaultTableLayout(defaults);
    return {
        order: order ?? base.order,
        widths: widths ?? base.widths,
        visible: visible ?? base.visible,
        density: hasDensity ? (density as DataTableDensity) : base.density,
    };
}

/**
 * A saved order fitted to the columns the table has now: ids it no longer has drop out, and a new
 * column takes its place right after the column it follows in the definition (or first, when
 * nothing before it survived). An empty saved order is the definition order.
 */
export function fitOrder(columnIds: readonly string[], saved: readonly string[]): string[] {
    if (saved.length === 0) return [...columnIds];
    const known = new Set(columnIds);
    const order = saved.filter((id, index) => known.has(id) && saved.indexOf(id) === index);
    const placed = new Set(order);
    columnIds.forEach((id, index) => {
        if (placed.has(id)) return;
        let anchor = -1;
        for (let back = index - 1; back >= 0; back -= 1) {
            anchor = order.indexOf(columnIds[back]);
            if (anchor !== -1) break;
        }
        order.splice(anchor + 1, 0, id);
        placed.add(id);
    });
    return order;
}

/** Pins fitted to the live columns. A column pinned to both edges keeps the start pin. */
export function fitPinning(columnIds: readonly string[], pins: StickyConfig): Required<StickyConfig> {
    const known = new Set(columnIds);
    const start = (pins.start ?? []).filter((id, index, list) => known.has(id) && list.indexOf(id) === index);
    const taken = new Set(start);
    const end = (pins.end ?? []).filter((id, index, list) => known.has(id) && !taken.has(id) && list.indexOf(id) === index);
    return { start, end };
}

/**
 * The display order: the start-pinned columns, then the rest in the (fitted) saved order, then
 * the end-pinned columns. Pinned clusters keep their own listed order.
 */
export function resolveColumnOrder(columnIds: readonly string[], saved: readonly string[], pins: StickyConfig): string[] {
    const fitted = fitOrder(columnIds, saved);
    const { start, end } = fitPinning(columnIds, pins);
    const pinned = new Set([...start, ...end]);
    return [...start, ...fitted.filter((id) => !pinned.has(id)), ...end];
}

/**
 * Applies a (possibly partial) reorder onto the stored order: the ids in `next` are written back
 * into the slots they already occupy, in `next`'s sequence, so a surface that only knows a subset
 * (the view menu lists the hideable columns) never scrambles the columns it doesn't show. Ids not
 * yet stored are appended. A full order replaces the stored one outright.
 */
export function mergeOrder(prev: readonly string[], next: readonly string[]): string[] {
    if (prev.length === 0) return [...next];
    const members = new Set(next);
    const kept = next.filter((id) => prev.includes(id));
    let cursor = 0;
    const merged = prev.map((id) => {
        if (!members.has(id)) return id;
        const replacement = kept[cursor];
        cursor += 1;
        return replacement;
    });
    for (const id of next) if (!prev.includes(id)) merged.push(id);
    return merged;
}

export type PinSide = "start" | "end" | "none";

/**
 * Pins `id` to an edge (joining the cluster on the side nearest the scrolling band, so the
 * existing pinned columns keep their place against the edge) or unpins it.
 */
export function pinColumn(pins: StickyConfig, id: string, side: PinSide): Required<StickyConfig> {
    const start = (pins.start ?? []).filter((x) => x !== id);
    const end = (pins.end ?? []).filter((x) => x !== id);
    if (side === "start") start.push(id);
    if (side === "end") end.unshift(id);
    return { start, end };
}

export function pinSideOf(pins: StickyConfig, id: string): PinSide {
    if (pins.start?.includes(id) === true) return "start";
    if (pins.end?.includes(id) === true) return "end";
    return "none";
}

/** Whether the layout differs from the page's own (drives the "Reset" affordance). */
export function isLayoutCustom(layout: TableLayout, defaults: LayoutDefaults = {}): boolean {
    const base = defaultTableLayout(defaults);
    return (
        layout.order.length > 0 ||
        Object.keys(layout.widths).length > 0 ||
        JSON.stringify(layout.visible) !== JSON.stringify(base.visible) ||
        layout.pinStart !== undefined ||
        layout.pinEnd !== undefined ||
        layout.density !== base.density
    );
}
