"use client";

import type { Locale } from "@raayti/shared/i18n";
import {
    type InfiniteData,
    type QueryKey,
    keepPreviousData,
    type UseQueryResult,
    useMutation,
    useQueries,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback } from "react";

import { apiGet, apiMutate, apiUpload } from "#/lib/queries/api-client";
import { patchInfiniteLists, restoreInfiniteLists, useInfiniteListQuery } from "#/lib/queries/infinite-list-query";
import { useShopSlug } from "#/lib/shop/shop-context";
import { serializeTableViewQuery } from "#/lib/table-view/serialize";
import type { TableViewFilter } from "#/lib/table-view/types";
import type { AdminMedia, AdminMediaKind, AdminMediaVariants, Paginated } from "#/lib/types";

import {
    ALL_SCOPE,
    type MediaFolder,
    type MediaOverview,
    type MediaScope,
    type MediaSort,
    scopeQuery,
    sortQuery,
} from "./library-model";
import type { MediaReference } from "./references";
import type { MediaTypeFilter } from "./types";

/**
 * Filter set for the media list. Field names match the TableView wire grammar (`q`, not `search`).
 * There is no `page` / `limit` on purpose: the list is an infinite query with a fixed page size
 * ({@link MEDIA_PAGE_SIZE}) and "Load more" fetches the next page.
 */
export interface MediaListFilters {
    q?: string;
    type?: MediaTypeFilter;
    month?: string;
    /** The rail's selection: a folder, unfiled files or a smart group. */
    scope?: MediaScope;
    /** The date menu's filter (a preset, a month, a year or a custom range), already in the TableView grammar. */
    date?: TableViewFilter | null;
    sort?: MediaSort;
}

/** Page size of the media grid (~5 rows of 12 tiles). Must stay ≤ the API's `limit` maximum (100). */
export const MEDIA_PAGE_SIZE = 60;

/** Cached infinite-list snapshots, returned by `onMutate` so `onError` can roll them back. */
type MediaListSnapshots = Array<[QueryKey, InfiniteData<Paginated<AdminMedia>, number> | undefined]>;

interface MediaListEnvelope {
    data: AdminMediaWire[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

interface MediaResourceEnvelope {
    data: AdminMediaWire;
}

/**
 * The wire shape the API returns. Mirrors the OpenAPI schema. We keep an internal alias so this
 * module isn't coupled to the generated SDK types — the next renames of `size_bytes` etc.
 * happen here and the view code keeps using {@link AdminMedia}.
 */
interface AdminMediaWire {
    id: number;
    kind: AdminMediaKind;
    url: string;
    filename: string;
    title: string | null;
    alt: string | null;
    caption: string | null;
    description: string | null;
    mime: string | null;
    width: number | null;
    height: number | null;
    variants: AdminMediaVariants | null;
    size_bytes: number | null;
    folder_id?: number | null;
    uploaded_by_user_id: number | null;
    uploaded_by?: { id: number; name: string | null } | null;
    usage_count?: number;
    created_at: string | null;
    updated_at: string | null;
}

function toAdminMedia(row: AdminMediaWire): AdminMedia {
    return {
        id: row.id,
        kind: row.kind,
        url: row.url,
        filename: row.filename,
        title: row.title,
        alt: row.alt,
        caption: row.caption,
        description: row.description,
        mime: row.mime,
        width: row.width,
        height: row.height,
        variants: row.variants,
        sizeBytes: row.size_bytes,
        folderId: row.folder_id ?? null,
        uploadedByUserId: row.uploaded_by_user_id,
        ...(row.uploaded_by === undefined ? {} : { uploadedBy: row.uploaded_by }),
        ...(row.usage_count === undefined ? {} : { usageCount: row.usage_count }),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

const LIST_KEY = ["admin", "media", "list"] as const;
const BY_IDS_KEY = ["admin", "media", "by-ids"] as const;
const OVERVIEW_KEY = ["admin", "media", "overview"] as const;
const MONTHS_KEY = ["admin", "media", "months"] as const;

/** Stable identity for de-duplicating rows across pages. */
const mediaId = (row: AdminMedia) => row.id;

/**
 * Browser-side media list — an infinite query over `GET media?page=N&limit=60`. "Load more"
 * appends page N+1 via `fetchNextPage` (never a bigger `limit`); a filter change starts again from
 * page 1 while the previous rows stay on screen.
 */
export function useMediaInfiniteList(filters: MediaListFilters = {}) {
    const locale = useLocale() as Locale;
    const q = filters.q;
    const type = filters.type ?? "all";
    const month = filters.month;
    const scope = filters.scope ?? ALL_SCOPE;
    const date = filters.date ?? null;
    const sort = filters.sort ?? "newest";
    return useInfiniteListQuery<AdminMedia>({
        queryKey: [...LIST_KEY, { locale, q, type, month, scope, date, sort }],
        pageSize: MEDIA_PAGE_SIZE,
        getId: mediaId,
        fetchPage: async ({ page, limit, signal }) => {
            const payload = await apiGet<MediaListEnvelope>("media", {
                locale,
                signal,
                query: {
                    page,
                    limit,
                    ...(q !== undefined && q.length > 0 ? { q } : {}),
                    ...(type !== "all" ? { type } : {}),
                    ...(month !== undefined && month.length > 0 ? { month } : {}),
                    ...scopeQuery(scope),
                    ...tableViewParams(date, sort),
                },
            });
            const data = (payload.data ?? []).map(toAdminMedia);
            return { data, meta: payload.meta ?? { page, limit, total: data.length, lastPage: page } };
        },
        staleTime: 30_000,
    });
}

/**
 * The date menu and the sort as TableView params (`filter[]=created_at:…`, `sort[]=…`), the same
 * grammar every admin list speaks. Newest-first is the API default, so it sends no `sort[]`.
 */
function tableViewParams(date: TableViewFilter | null, sort: MediaSort): Record<string, string[]> {
    const pairs = serializeTableViewQuery({
        page: 1,
        limit: 20,
        filter: date === null ? [] : [date],
        filterOr: [],
        sort: sort === "newest" ? [] : sortQuery(sort),
    });
    const out: Record<string, string[]> = {};
    for (const [key, value] of pairs) (out[key] ??= []).push(value);
    return out;
}

/** Fetch a single row — used by the modal when prev/next reaches a row not in the cached list. */
export function useMedia(id: number | null): UseQueryResult<AdminMedia, Error> {
    const locale = useLocale() as Locale;
    return useQuery<MediaResourceEnvelope, Error, AdminMedia>({
        queryKey: ["admin", "media", "detail", { locale, id }],
        queryFn: () => apiGet<MediaResourceEnvelope>(`media/${id}`, { locale }),
        select: (payload) => toAdminMedia(payload.data),
        staleTime: 30_000,
        enabled: id !== null,
    });
}

/** The API's `limit` ceiling: a product gallery never comes near it, so one request covers it. */
const BY_IDS_LIMIT = 100;

/** One `GET media?filter[]=id:in:…` request for up to {@link BY_IDS_LIMIT} sorted ids. */
function byIdsQuery(locale: Locale, ids: readonly number[]) {
    return {
        queryKey: [...BY_IDS_KEY, { locale, ids: ids.join(",") }] as const,
        queryFn: ({ signal }: { signal: AbortSignal }) =>
            apiGet<MediaListEnvelope>("media", {
                locale,
                signal,
                query: {
                    limit: BY_IDS_LIMIT,
                    "filter[]": serializeTableViewQuery({
                        page: 1,
                        limit: 20,
                        filter: [{ field: "id", op: "in", value: [...ids] }],
                        filterOr: [],
                        sort: [],
                    })
                        .filter(([key]) => key === "filter[]")
                        .map(([, value]) => value),
                },
            }),
        select: (payload: MediaListEnvelope) => new Map((payload.data ?? []).map((row) => [row.id, toAdminMedia(row)])),
        enabled: ids.length > 0,
        placeholderData: keepPreviousData,
        staleTime: 30_000,
    };
}

function sortedIds(ids: readonly number[]): number[] {
    return [...new Set(ids)].filter((id) => Number.isFinite(id)).sort((a, b) => a - b);
}

/**
 * Full rows (alt, dimensions, size, file name) for a known set of ids, in one request
 * (`GET media?filter[]=id:in:…`), as `id → row`. The product gallery reads its soft checks and the
 * viewer's facts from it. The key is the sorted id set, so a reorder costs nothing and an added
 * image refetches while the previous rows stay on screen. Refreshed after an alt edit. Ids past
 * {@link BY_IDS_LIMIT} are left out; {@link useMediaMapByIds} reads any number.
 */
export function useMediaByIds(ids: readonly number[]): UseQueryResult<Map<number, AdminMedia>, Error> {
    const locale = useLocale() as Locale;
    return useQuery(byIdsQuery(locale, sortedIds(ids).slice(0, BY_IDS_LIMIT)));
}

/**
 * Like {@link useMediaByIds} for any number of ids (a blog post holds up to 150 pictures): the
 * sorted ids go in requests of {@link BY_IDS_LIMIT}, run side by side, merged into one `id → row`
 * map. `undefined` until the first request answers; each chunk keeps its previous rows while it
 * refetches.
 */
export function useMediaMapByIds(ids: readonly number[]): Map<number, AdminMedia> | undefined {
    const locale = useLocale() as Locale;
    const sorted = sortedIds(ids);
    const chunks: number[][] = [];
    for (let at = 0; at < sorted.length; at += BY_IDS_LIMIT) chunks.push(sorted.slice(at, at + BY_IDS_LIMIT));
    return useQueries({
        queries: chunks.map((chunk) => byIdsQuery(locale, chunk)),
        combine: mergeMediaMaps,
    });
}

/** Stable, so the merged map changes only when a chunk's rows do. */
function mergeMediaMaps(results: readonly { data?: Map<number, AdminMedia> }[]): Map<number, AdminMedia> | undefined {
    if (results.every((result) => result.data === undefined)) return undefined;
    if (results.length === 1) return results[0]!.data;
    const merged = new Map<number, AdminMedia>();
    for (const result of results) for (const [id, row] of result.data ?? []) merged.set(id, row);
    return merged;
}

/**
 * Rows by id, in one list request (`filter[]=id:in:…`): the picker's preselected files that are
 * not on a loaded page (a product's gallery opens with its 11 images chosen, most of them further
 * down the library). Ids past the API's page cap (100) are left out.
 */
export function useMediaRowsByIds(ids: readonly number[]): UseQueryResult<AdminMedia[], Error> {
    const locale = useLocale() as Locale;
    const wanted = [...new Set(ids)].sort((a, b) => a - b).slice(0, 100);
    return useQuery<MediaListEnvelope, Error, AdminMedia[]>({
        queryKey: ["admin", "media", "by-ids", { locale, ids: wanted }],
        queryFn: ({ signal }) => {
            const pairs = serializeTableViewQuery({
                page: 1,
                limit: wanted.length,
                filter: [{ field: "id", op: "in", value: wanted }],
                filterOr: [],
                sort: [],
            });
            const filter = pairs.filter(([key]) => key === "filter[]").map(([, value]) => value);
            return apiGet<MediaListEnvelope>("media", {
                locale,
                signal,
                query: { page: 1, limit: wanted.length, "filter[]": filter },
            });
        },
        select: (payload) => (payload.data ?? []).map(toAdminMedia),
        enabled: wanted.length > 0,
        staleTime: 30_000,
    });
}

const REFERENCES_KEY = ["admin", "media", "references"] as const;

/**
 * «کاربردها»: every place in the shop that uses the item (`GET media/:id/references`). Shared by the
 * sheet and the delete confirm, so opening the confirm from the sheet costs no second request.
 */
export function useMediaReferences(id: number | null): UseQueryResult<MediaReference[], Error> {
    const locale = useLocale() as Locale;
    return useQuery<{ data: MediaReference[] }, Error, MediaReference[]>({
        queryKey: [...REFERENCES_KEY, { locale, id }],
        queryFn: ({ signal }) => apiGet<{ data: MediaReference[] }>(`media/${id}/references`, { locale, signal }),
        select: (payload) => payload.data ?? [],
        enabled: id !== null,
    });
}

/** Distinct `YYYY-MM` buckets — server-side; falls back to whatever the SSR seed provided. */
export function useMediaMonths(): UseQueryResult<string[], Error> {
    const locale = useLocale() as Locale;
    return useQuery<{ data: string[] }, Error, string[]>({
        queryKey: [...MONTHS_KEY, locale],
        queryFn: () => apiGet<{ data: string[] }>("media/months", { locale }),
        select: (payload) => payload.data ?? [],
        staleTime: 60_000,
    });
}

export interface UpdateMediaInput {
    id: number;
    title?: string | null;
    alt?: string | null;
    caption?: string | null;
    description?: string | null;
    filename?: string;
}

/**
 * Partial-update a media row. Optimistically replaces the row in every cached list page so the
 * modal autosave reflects in the underlying grid immediately; on error the pages are restored and
 * the listing is invalidated.
 */
export function useUpdateMedia() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<MediaResourceEnvelope, Error, UpdateMediaInput, { previous: MediaListSnapshots }>({
        mutationFn: ({ id, ...rest }) => apiMutate<MediaResourceEnvelope>("PATCH", `media/${id}`, { shop, locale, body: rest }),
        onMutate: async ({ id, ...rest }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = patchInfiniteLists<AdminMedia>(queryClient, LIST_KEY, (rows) =>
                rows.map((row) => (row.id === id ? mergeMedia(row, rest) : row)),
            );
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context !== undefined) restoreInfiniteLists(queryClient, context.previous);
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
            void queryClient.invalidateQueries({ queryKey: BY_IDS_KEY });
            void queryClient.invalidateQueries({ queryKey: ["admin", "media", "detail"] });
        },
    });
}

/** Delete a single media row. Drops it from every cached list page. */
export function useDeleteMedia() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<void, Error, { id: number }, { previous: MediaListSnapshots }>({
        mutationFn: async ({ id }) => {
            await apiMutate<void>("DELETE", `media/${id}`, { shop, locale });
        },
        onMutate: async ({ id }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const previous = patchInfiniteLists<AdminMedia>(
                queryClient,
                LIST_KEY,
                (rows) => rows.filter((row) => row.id !== id),
                -1,
            );
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context !== undefined) restoreInfiniteLists(queryClient, context.previous);
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
        },
    });
}

/**
 * Sequentially delete a batch of rows. Sequential is intentional — the upstream's per-request
 * accounting stays honest and partial failures still benefit from the optimistic cache strip.
 */
export function useBulkDeleteMedia() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<void, Error, { ids: number[] }, { previous: MediaListSnapshots }>({
        mutationFn: async ({ ids }) => {
            for (const id of ids) {
                await apiMutate<void>("DELETE", `media/${id}`, { shop, locale });
            }
        },
        onMutate: async ({ ids }) => {
            await queryClient.cancelQueries({ queryKey: LIST_KEY });
            const drop = new Set(ids);
            const previous = patchInfiniteLists<AdminMedia>(
                queryClient,
                LIST_KEY,
                (rows) => rows.filter((row) => !drop.has(row.id)),
                -ids.length,
            );
            return { previous };
        },
        onError: (_error, _vars, context) => {
            if (context !== undefined) restoreInfiniteLists(queryClient, context.previous);
        },
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
        },
    });
}

/**
 * Multipart upload through the same-origin admin proxy via {@link apiUpload} (XHR, so the dropzone
 * gets a real per-file progress event; CSRF stamped like {@link apiMutate}).
 */
export interface UploadMediaInput {
    file: File;
    /** File the upload in this folder (the one the library shows). */
    folderId?: number | null;
    onProgress?: (percent: number) => void;
}

export function useUploadMedia() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<AdminMedia, Error, UploadMediaInput>({
        mutationFn: async ({ file, folderId, onProgress }) => {
            const body = new FormData();
            body.append("file", file);
            if (folderId !== undefined && folderId !== null) body.append("folder_id", String(folderId));
            const payload = await apiUpload<MediaResourceEnvelope>("media", body, { shop, locale, onProgress });
            return toAdminMedia(payload.data);
        },
        onSuccess: (created) => {
            /**
             * Prepend the new row to the first page so it shows instantly, then refetch: the
             * invalidation re-reads every loaded page, which settles the offsets the insert shifted
             * (the de-dupe in the infinite helper hides the row repeated on the next page meanwhile).
             */
            patchInfiniteLists<AdminMedia>(
                queryClient,
                LIST_KEY,
                (rows, pageIndex) => (pageIndex === 0 && !rows.some((row) => row.id === created.id) ? [created, ...rows] : rows),
                1,
            );
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: MONTHS_KEY });
            void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
        },
    });
}

/** The API's longest `alt` for an import (`importMediaValidator`); a longer pasted one is cut, not refused. */
const IMPORT_ALT_MAX = 512;

export interface ImportMediaInput {
    /** The image's address (the API accepts public `https:` only and refuses the rest). */
    url: string;
    alt?: string | null;
}

/**
 * Import an image from an address into the library (`POST media/import`: the API downloads it and
 * stores it like an upload). The blog post's paste uses it for images pasted from another site.
 */
export function useImportMedia() {
    const queryClient = useQueryClient();
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    return useMutation<AdminMedia, Error, ImportMediaInput>({
        mutationFn: async ({ url, alt }) => {
            const trimmed = alt?.trim().slice(0, IMPORT_ALT_MAX) ?? "";
            const body = trimmed !== "" ? { url, alt: trimmed } : { url };
            const payload = await apiMutate<MediaResourceEnvelope>("POST", "media/import", { shop, locale, body });
            return toAdminMedia(payload.data);
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: MONTHS_KEY });
            void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
        },
    });
}

interface OverviewWire {
    total: number;
    images: number;
    files: number;
    unfiled: number;
    folders: Array<{ id: number; parent_id: number | null; name: string; position: number; media_count: number }>;
    groups: MediaOverview["groups"];
}

function toFolder(row: OverviewWire["folders"][number]): MediaFolder {
    return { id: row.id, parentId: row.parent_id, name: row.name, position: row.position, mediaCount: row.media_count };
}

/**
 * The library at a glance (`GET media/overview`): exact totals for the header, the folders with
 * their counts, and the smart groups' counts. Refreshed after every upload, move and delete.
 */
export function useMediaOverview(): UseQueryResult<MediaOverview, Error> {
    const locale = useLocale() as Locale;
    return useQuery<{ data: OverviewWire }, Error, MediaOverview>({
        queryKey: [...OVERVIEW_KEY, locale],
        queryFn: ({ signal }) => apiGet<{ data: OverviewWire }>("media/overview", { locale, signal }),
        select: ({ data }) => ({ ...data, folders: data.folders.map(toFolder) }),
    });
}

/** Refetch everything a folder or filing change can move: the overview and the lists. */
function useInvalidateLibrary() {
    const queryClient = useQueryClient();
    return useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
        void queryClient.invalidateQueries({ queryKey: LIST_KEY });
    }, [queryClient]);
}

/** Create a folder (top level, or under a top-level `parentId`). */
export function useCreateMediaFolder() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const invalidate = useInvalidateLibrary();
    return useMutation<MediaFolder, Error, { name: string; parentId?: number | null }>({
        mutationFn: async ({ name, parentId }) => {
            const payload = await apiMutate<{ data: OverviewWire["folders"][number] }>("POST", "media/folders", {
                shop,
                locale,
                body: { name, parent_id: parentId ?? null },
            });
            return toFolder(payload.data);
        },
        onSuccess: invalidate,
    });
}

/** Rename a folder, or move it under another top-level folder (`parentId: null` = top level). */
export function useUpdateMediaFolder() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const invalidate = useInvalidateLibrary();
    return useMutation<MediaFolder, Error, { id: number; name?: string; parentId?: number | null }>({
        mutationFn: async ({ id, name, parentId }) => {
            const payload = await apiMutate<{ data: OverviewWire["folders"][number] }>("PATCH", `media/folders/${id}`, {
                shop,
                locale,
                body: { ...(name !== undefined ? { name } : {}), ...(parentId !== undefined ? { parent_id: parentId } : {}) },
            });
            return toFolder(payload.data);
        },
        onSuccess: invalidate,
    });
}

/** Delete a folder (and its subfolders); its files become unfiled. */
export function useDeleteMediaFolder() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const invalidate = useInvalidateLibrary();
    return useMutation<void, Error, { id: number }>({
        mutationFn: async ({ id }) => {
            await apiMutate<void>("DELETE", `media/folders/${id}`, { shop, locale });
        },
        onSuccess: invalidate,
    });
}

/**
 * Persist one level's folder order (`POST media/folders/reorder`). Patches the overview cache with
 * the new positions so the rail does not snap back while the refetch lands.
 */
export function useReorderMediaFolders() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const queryClient = useQueryClient();
    return useMutation<void, Error, { parentId: number | null; ids: number[] }>({
        mutationFn: async ({ parentId, ids }) => {
            await apiMutate<void>("POST", "media/folders/reorder", { shop, locale, body: { parent_id: parentId, ids } });
        },
        onSuccess: (_data, { ids }) => {
            queryClient.setQueriesData<{ data: OverviewWire }>({ queryKey: OVERVIEW_KEY }, (current) => {
                if (current === undefined) return current;
                const rank = new Map(ids.map((id, index) => [id, index]));
                return {
                    data: {
                        ...current.data,
                        folders: current.data.folders.map((row) =>
                            rank.has(row.id) ? { ...row, position: rank.get(row.id)! } : row,
                        ),
                    },
                };
            });
            void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
        },
    });
}

/** File items in a folder (`folderId: null` unfiles them). Resolves to how many moved. */
export function useMoveMedia() {
    const locale = useLocale() as Locale;
    const shop = useShopSlug();
    const invalidate = useInvalidateLibrary();
    return useMutation<number, Error, { ids: number[]; folderId: number | null }>({
        mutationFn: async ({ ids, folderId }) => {
            const payload = await apiMutate<{ data: { moved: number } }>("POST", "media/move", {
                shop,
                locale,
                body: { ids, folder_id: folderId },
            });
            return payload.data.moved;
        },
        onSuccess: invalidate,
    });
}

function mergeMedia(row: AdminMedia, update: Omit<UpdateMediaInput, "id">): AdminMedia {
    return {
        ...row,
        ...(update.title !== undefined ? { title: update.title } : {}),
        ...(update.alt !== undefined ? { alt: update.alt } : {}),
        ...(update.caption !== undefined ? { caption: update.caption } : {}),
        ...(update.description !== undefined ? { description: update.description } : {}),
        ...(update.filename !== undefined ? { filename: update.filename } : {}),
    };
}
