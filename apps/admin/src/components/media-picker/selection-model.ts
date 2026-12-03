import { classifyMediaType, MEDIA_TYPE_OPTIONS, type MediaTypeFilter } from "#/components/media-library/types";
import type { AdminMedia } from "#/lib/types";

/**
 * The media picker's pure rules, unit-tested in `selection-model.test.ts`: the selection (an ordered
 * id list that outlives folder, filter and search changes), the rows it resolves to, and the
 * consumer's type constraint. No React.
 */

/**
 * Picker selection mode. Image fields use `"single"` and emit one row on confirm; product galleries
 * use `"multiple"` and emit the ordered array. The mode switches the tile's mark (an end check for
 * one choice, a numbered box for many) and the footer's tray.
 */
export type MediaPickerMode = "single" | "multiple";

/**
 * What the consumer takes: `any` file (the default: a product's downloads), or one kind only
 * (`image` for galleries, image fields and the description's images). Locks the type filter, the
 * upload's file chooser and what a drop accepts.
 */
export type MediaAccept = "any" | "image" | "video" | "audio" | "document" | "spreadsheet" | "archive";

/**
 * Toggle a media id in the current selection. Single-mode either replaces with `[id]` or clears to
 * `[]` when the same id is tapped twice; multi-mode adds the id at the end (selection order is the
 * order the consumer receives) or removes it.
 */
export function toggleSelection(current: readonly number[], id: number, mode: MediaPickerMode): number[] {
    if (mode === "single") {
        if (current[0] === id && current.length === 1) return [];
        return [id];
    }
    if (current.includes(id)) return current.filter((value) => value !== id);
    return [...current, id];
}

/** True when the picker has at least one media row selected — drives the Select button's disabled state. */
export function hasSelection(current: readonly number[]): boolean {
    return current.length > 0;
}

/** Drop one id (the tray's ×); the rest keep their order. */
export function removeFromSelection(current: readonly number[], id: number): number[] {
    return current.filter((value) => value !== id);
}

/** True when every one of `ids` (at least one) is selected: «انتخاب همه» turns into «لغو انتخاب همه». */
export function allSelected(current: readonly number[], ids: readonly number[]): boolean {
    if (ids.length === 0) return false;
    const chosen = new Set(current);
    return ids.every((id) => chosen.has(id));
}

/**
 * «انتخاب همه» over the loaded tiles (multi mode only): adds the ones not yet chosen, in grid order,
 * after the existing selection; when all of them are chosen already it removes them instead. The
 * files chosen elsewhere (another folder, another search) are never touched.
 */
export function toggleAll(current: readonly number[], ids: readonly number[], mode: MediaPickerMode): number[] {
    if (mode === "single" || ids.length === 0) return [...current];
    if (allSelected(current, ids)) {
        const drop = new Set(ids);
        return current.filter((id) => !drop.has(id));
    }
    const chosen = new Set(current);
    const next = [...current];
    for (const id of ids) {
        if (chosen.has(id)) continue;
        chosen.add(id);
        next.push(id);
    }
    return next;
}

/** A file uploaded inside the picker is chosen at once: it replaces the choice (single) or joins the end (multi). */
export function addUploaded(current: readonly number[], id: number, mode: MediaPickerMode): number[] {
    if (mode === "single") return [id];
    if (current.includes(id)) return [...current];
    return [...current, id];
}

/** Each selected id's 1-based place, for the tiles' numbered marks. */
export function selectionOrder(current: readonly number[]): Map<number, number> {
    return new Map(current.map((id, index) => [id, index + 1]));
}

/**
 * Map a flat id set back to a hydrated row list, preserving the order the operator selected the
 * rows in. Rows the pool doesn't carry are dropped (see {@link missingIds} to fetch them first).
 */
export function selectionToRows(ids: readonly number[], pool: readonly AdminMedia[]): AdminMedia[] {
    const byId = new Map<number, AdminMedia>();
    for (const row of pool) byId.set(row.id, row);
    const out: AdminMedia[] = [];
    for (const id of ids) {
        const row = byId.get(id);
        if (row !== undefined) out.push(row);
    }
    return out;
}

/** Seed the initial selection from a value the inspector is currently displaying. */
export function selectionFromValue(value: number | number[] | null | undefined): number[] {
    if (value === null || value === undefined) return [];
    if (Array.isArray(value)) return [...value];
    return [value];
}

/**
 * The rows the picker has seen, by id: every loaded page of every folder, filter and search the
 * operator visited, the preselected rows fetched by id, and uploads. Later rows win (a refetch
 * carries the newest title or alt). This is what lets a selection survive leaving its folder.
 */
export function rememberRows(known: ReadonlyMap<number, AdminMedia>, rows: readonly AdminMedia[]): Map<number, AdminMedia> {
    const next = new Map(known);
    for (const row of rows) next.set(row.id, row);
    return next;
}

/** Selected ids the picker has no row for yet (fetch them by id before the tray or the confirm needs them). */
export function missingIds(ids: readonly number[], known: ReadonlyMap<number, AdminMedia>): number[] {
    return ids.filter((id) => !known.has(id));
}

/** Whether a file the library already holds fits the consumer. */
export function acceptsMedia(accept: MediaAccept, row: Pick<AdminMedia, "mime">): boolean {
    return accept === "any" || classifyMediaType(row.mime) === accept;
}

/** Whether a file from the computer fits the consumer (a drop is filtered with this before it uploads). */
export function acceptsFile(accept: MediaAccept, file: Pick<File, "type">): boolean {
    return accept === "any" || classifyMediaType(file.type) === accept;
}

/** The type filter's options: all of them, or the one kind the consumer takes (shown locked). */
export function acceptTypeOptions(accept: MediaAccept): readonly MediaTypeFilter[] {
    return accept === "any" ? MEDIA_TYPE_OPTIONS : [accept];
}

/** The type the list asks for: the operator's choice, or the consumer's one kind whatever was chosen. */
export function acceptedType(accept: MediaAccept, chosen: MediaTypeFilter): MediaTypeFilter {
    return accept === "any" ? chosen : accept;
}

/** The file chooser's `accept` attribute (`undefined` lets the system show every file). */
export function fileInputAccept(accept: MediaAccept): string | undefined {
    if (accept === "image") return "image/*";
    if (accept === "video") return "video/*";
    if (accept === "audio") return "audio/*";
    return undefined;
}
