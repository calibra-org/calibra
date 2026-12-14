import type { TableViewFilter, TableViewSort } from "#/lib/table-view/types";

/**
 * Pure rules of the media library (folders rail, smart groups, sort, drag and keyboard), unit-tested
 * in `library-model.test.ts`. No React, no navigation, and no calendar code: the date menu's rules
 * live in `date-model.ts`, loaded with the menu, so the Jalali calendar stays out of the page's
 * first load.
 */

/**
 * The date menu's choice as the list needs it: the TableView filter it sends, and the text the
 * trigger and the filter chip show. Computed inside the lazily loaded menu.
 */
export interface MediaDateSelection {
    filter: TableViewFilter;
    label: string;
    /** The picker value, so the menu can mark the current choice. */
    key: string;
}

/** Smart groups: filters over where a file is used (never folders); mirrors the API's `group=`. */
export const MEDIA_GROUPS = [
    "products",
    "categories",
    "brands",
    "collections",
    "banners",
    "design",
    "pages",
    "posts",
    "unused",
] as const;
export type MediaGroup = (typeof MEDIA_GROUPS)[number];

/** What the rail has selected: everything, unfiled files, one folder, or one smart group. */
export type MediaScope =
    | { kind: "all" }
    | { kind: "unfiled" }
    | { kind: "folder"; id: number }
    | { kind: "group"; group: MediaGroup };

export const ALL_SCOPE: MediaScope = { kind: "all" };

/** A folder as the overview returns it. */
export interface MediaFolder {
    id: number;
    parentId: number | null;
    name: string;
    position: number;
    mediaCount: number;
}

/** The library overview (exact counts from the API). */
export interface MediaOverview {
    total: number;
    images: number;
    files: number;
    unfiled: number;
    folders: MediaFolder[];
    groups: Record<MediaGroup, number>;
}

/** The list's `folder` / `group` params for a scope. */
export function scopeQuery(scope: MediaScope): { folder?: string; group?: MediaGroup } {
    if (scope.kind === "unfiled") return { folder: "unfiled" };
    if (scope.kind === "folder") return { folder: String(scope.id) };
    if (scope.kind === "group") return { group: scope.group };
    return {};
}

/** `?folder=` / `?group=` → scope (the rail's selection survives a reload and can be linked). */
export function scopeFromSearch(params: { get(name: string): string | null }): MediaScope {
    const folder = params.get("folder");
    if (folder === "unfiled") return { kind: "unfiled" };
    if (folder !== null && /^[1-9][0-9]{0,15}$/.test(folder)) return { kind: "folder", id: Number(folder) };
    const group = params.get("group");
    if (group !== null && (MEDIA_GROUPS as readonly string[]).includes(group))
        return { kind: "group", group: group as MediaGroup };
    return ALL_SCOPE;
}

/** Writes a scope into URL params (removing the other key). */
export function writeScope(params: URLSearchParams, scope: MediaScope): URLSearchParams {
    const next = new URLSearchParams(params.toString());
    next.delete("folder");
    next.delete("group");
    const query = scopeQuery(scope);
    if (query.folder !== undefined) next.set("folder", query.folder);
    if (query.group !== undefined) next.set("group", query.group);
    return next;
}

export function sameScope(a: MediaScope, b: MediaScope): boolean {
    if (a.kind !== b.kind) return false;
    if (a.kind === "folder" && b.kind === "folder") return a.id === b.id;
    if (a.kind === "group" && b.kind === "group") return a.group === b.group;
    return true;
}

/**
 * The scope, or «همهٔ رسانه‌ها» when it names a folder the overview no longer has (deleted since it
 * was remembered or linked). Unchanged while the overview is still loading.
 */
export function liveScope(scope: MediaScope, overview: MediaOverview | undefined): MediaScope {
    if (scope.kind !== "folder" || overview === undefined) return scope;
    return overview.folders.some((folder) => folder.id === scope.id) ? scope : ALL_SCOPE;
}

/** The upload target for a scope: its folder, or unfiled for everything else (a smart group is not a place). */
export function scopeFolderId(scope: MediaScope): number | null {
    return scope.kind === "folder" ? scope.id : null;
}

/** One top-level folder with its subfolders, both in position order. */
export interface FolderNode {
    folder: MediaFolder;
    children: MediaFolder[];
}

/** The two-level tree; a subfolder whose parent is missing is shown at the top level. */
export function buildFolderTree(folders: readonly MediaFolder[]): FolderNode[] {
    const byPosition = (a: MediaFolder, b: MediaFolder) => a.position - b.position || a.id - b.id;
    const ids = new Set(folders.map((folder) => folder.id));
    const roots = folders.filter((folder) => folder.parentId === null || !ids.has(folder.parentId)).sort(byPosition);
    return roots.map((folder) => ({
        folder,
        children: folders.filter((child) => child.parentId === folder.id).sort(byPosition),
    }));
}

/** The library's sort orders and their TableView `sort[]`. */
export const MEDIA_SORTS = ["newest", "oldest", "largest", "name"] as const;
export type MediaSort = (typeof MEDIA_SORTS)[number];

export function sortQuery(sort: MediaSort): TableViewSort[] {
    switch (sort) {
        case "oldest":
            return [
                { field: "created_at", dir: "asc" },
                { field: "id", dir: "asc" },
            ];
        case "largest":
            return [
                { field: "size_bytes", dir: "desc" },
                { field: "id", dir: "desc" },
            ];
        case "name":
            return [
                { field: "filename", dir: "asc" },
                { field: "id", dir: "asc" },
            ];
        case "newest":
            return [
                { field: "created_at", dir: "desc" },
                { field: "id", dir: "desc" },
            ];
    }
}

/** The MIME type tiles carry when dragged onto a folder. */
export const MEDIA_DRAG_TYPE = "application/x-raayti-media";

/**
 * The ids a drag carries: the whole selection when the dragged tile is part of it, else that tile
 * alone (dragging an unselected tile never moves the selection with it).
 */
export function dragIds(draggedId: number, selected: ReadonlySet<number>): number[] {
    return selected.has(draggedId) ? [...selected] : [draggedId];
}

/** Parses a drag payload back to ids (anything malformed is no ids). */
export function parseDragIds(raw: string): number[] {
    return raw
        .split(",")
        .map((part) => Number(part))
        .filter((id) => Number.isSafeInteger(id) && id > 0);
}

/**
 * Grid keyboard navigation: the next index for an arrow key in a grid of `columns` columns and
 * `count` items (←/→ follow the reading direction). `null` when the key does not move.
 */
export function gridStep(key: string, index: number, columns: number, count: number, rtl: boolean): number | null {
    let next: number | null = null;
    if (key === "ArrowDown") next = index + columns;
    else if (key === "ArrowUp") next = index - columns;
    else if (key === "ArrowRight") next = index + (rtl ? -1 : 1);
    else if (key === "ArrowLeft") next = index + (rtl ? 1 : -1);
    else if (key === "Home") next = 0;
    else if (key === "End") next = count - 1;
    if (next === null || next < 0 || next >= count) return null;
    return next;
}
