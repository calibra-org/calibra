/**
 * The `?sheets=` codec — the pure string half of the stacked-sheet system. Every open sheet lives in
 * ONE query param, root first, top-most last:
 *
 *     ?sheets=orders.preview~42,taxonomy.detail~brand:7
 *
 * Each segment is `<sheetId>~<entity>`. `~` is an RFC 3986 unreserved character that never appears in
 * a sheet id (dotted kebab tokens) or an entity handle (numeric ids, `kind:id` refs), and `,` is a
 * legal query sub-delimiter, so a stacked URL stays readable in the address bar. One ordered value
 * (instead of a param per sheet) is what makes nesting unbounded: each push is one param write, the
 * Back button pops exactly one layer, and a pasted URL restores the whole stack.
 *
 * Every segment carries an entity, including sheets that address no record: a create form uses the
 * reserved {@link NEW_ENTITY} (`?sheets=customers.create~new`). That keeps `""` meaning "this layer is
 * closed" everywhere, so content can gate its queries on a non-empty entity.
 */

/** One open sheet layer: which sheet, and the entity handle it shows. */
export interface SheetStackEntry {
    /** The sheet id (e.g. `"orders.preview"`). */
    sheet: string;
    /** The entity handle the sheet loads by — an id, or a sheet-defined encoding like `kind:id`. */
    entity: string;
}

const SEGMENT_SEPARATOR = ",";
const ENTITY_SEPARATOR = "~";

/** Reserved entity for sheets that address no record (create forms). No sheet may use `"new"` as a real id. */
export const NEW_ENTITY = "new";

/**
 * Parse a raw `?sheets=` value into an ordered stack. Malformed segments (no `~`, empty sheet id or
 * empty entity) are dropped instead of poisoning the rest; a repeated sheet id keeps its first
 * occurrence, because one host renders each sheet and an id can hold at most one layer.
 */
export function parseSheetStack(value: string): SheetStackEntry[] {
    const seen = new Set<string>();
    const stack: SheetStackEntry[] = [];
    for (const segment of value.split(SEGMENT_SEPARATOR)) {
        const split = segment.indexOf(ENTITY_SEPARATOR);
        if (split <= 0) continue;
        const sheet = segment.slice(0, split);
        const entity = segment.slice(split + 1);
        if (entity === "" || seen.has(sheet)) continue;
        seen.add(sheet);
        stack.push({ sheet, entity });
    }
    return stack;
}

/** Serialize a stack back into the `?sheets=` value (inverse of {@link parseSheetStack}). */
export function serializeSheetStack(stack: readonly SheetStackEntry[]): string {
    return stack.map((entry) => `${entry.sheet}${ENTITY_SEPARATOR}${entry.entity}`).join(SEGMENT_SEPARATOR);
}

/** Value equality — same layers, same order, same entities. */
export function sheetStackEquals(a: readonly SheetStackEntry[], b: readonly SheetStackEntry[]): boolean {
    return (
        a.length === b.length && a.every((entry, index) => entry.sheet === b[index]?.sheet && entry.entity === b[index]?.entity)
    );
}

/**
 * The stack with `sheet` and every layer above it closed. A layer's backdrop covers everything below
 * it, so nothing stacked on a closed layer could stay reachable. Closing an id that isn't open returns
 * an equal copy.
 */
export function closeSheetLayer(stack: readonly SheetStackEntry[], sheet: string): SheetStackEntry[] {
    const depth = stack.findIndex((entry) => entry.sheet === sheet);
    return depth === -1 ? [...stack] : stack.slice(0, depth);
}

/**
 * The stack after opening `entry` from layer `depth` (`-1` for page-level openers). Everything above
 * the opener is dropped, so the opener becomes the parent of exactly one new top. Re-opening a sheet
 * already in the kept prefix collapses back to that layer with the new entity (one layer per id).
 */
export function openSheetLayer(stack: readonly SheetStackEntry[], depth: number, entry: SheetStackEntry): SheetStackEntry[] {
    const base = stack.slice(0, Math.max(0, depth + 1));
    const existing = base.findIndex((candidate) => candidate.sheet === entry.sheet);
    return existing === -1 ? [...base, entry] : [...base.slice(0, existing), entry];
}

/**
 * The stack after pushing `entry` on top of EVERYTHING open (as opposed to {@link openSheetLayer},
 * which stacks above its caller's layer). Re-pushing an id already open collapses back to it.
 */
export function pushSheetLayer(stack: readonly SheetStackEntry[], entry: SheetStackEntry): SheetStackEntry[] {
    return openSheetLayer(stack, stack.length - 1, entry);
}

/**
 * The stack with the layer at `depth` swapped for `entry` and every layer above it dropped: the
 * lateral move a sheet makes to its previous / next record. Written with a history *replace*, so
 * Back leaves the sheet instead of replaying every record visited. A `depth` outside the stack
 * behaves like a page-level open (a fresh one-layer stack).
 */
export function replaceSheetLayer(stack: readonly SheetStackEntry[], depth: number, entry: SheetStackEntry): SheetStackEntry[] {
    if (depth < 0 || depth >= stack.length) return [entry];
    return openSheetLayer(stack, depth - 1, entry);
}

/** The stack without its top layer (`[]` stays `[]`). */
export function popSheetLayer(stack: readonly SheetStackEntry[]): SheetStackEntry[] {
    return stack.slice(0, Math.max(0, stack.length - 1));
}

/**
 * The full query string (`?…`, or `""`) for `search` with its `sheets` param set to `stack`. Every
 * other param is kept as it was (a list's filters and page survive a sheet opening over it), and
 * the stack is written readable and last. `search` is the current query, with or without its `?`.
 */
export function withSheetStack(search: string | URLSearchParams, stack: readonly SheetStackEntry[]): string {
    const params = new URLSearchParams(search);
    params.delete("sheets");
    const rest = params.toString();
    const value = encodeURIComponent(serializeSheetStack(stack)).replace(/%3A/gi, ":").replace(/%2C/gi, ",");
    const parts = [rest, stack.length > 0 ? `sheets=${value}` : ""].filter((part) => part !== "");
    return parts.length === 0 ? "" : `?${parts.join("&")}`;
}
