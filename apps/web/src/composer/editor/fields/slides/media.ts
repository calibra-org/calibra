"use client";

import { useSyncExternalStore } from "react";

import type { ResolvedRefs } from "#/composer/runtime/types";

import type { EditorApi } from "../../state/api";

/**
 * Banner artwork for the slides editor: uploads through the editor BFF (`POST /api/editor/media` →
 * the API's media pipeline: WebP, metadata stripped, object storage, this shop only), the media
 * library listing, and a small per-tab cache of what each media id looks like (the draft's resolved
 * refs, adopted legacy banners, uploads and library picks), so a thumbnail shows the moment an
 * image is added, before the server render catches up.
 */

export interface MediaInfo {
    url: string;
    /** A small rendition for thumbnails when the pipeline made one. */
    thumb?: string;
    width: number | null;
    height: number | null;
}

const known = new Map<string, MediaInfo>();
const listeners = new Set<() => void>();

export function rememberMedia(entries: Record<string, MediaInfo> | ResolvedRefs["media"]): void {
    let changed = false;
    for (const [id, info] of Object.entries(entries)) {
        if (known.get(id)?.url === info.url) continue;
        known.set(id, { ...known.get(id), ...info });
        changed = true;
    }
    if (changed) for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** What the editor knows about one media id (`undefined` until it does). */
export function useMediaInfo(id: number | null | undefined): MediaInfo | undefined {
    const key = id === null || id === undefined ? "" : String(id);
    return useSyncExternalStore(
        subscribe,
        () => (key ? known.get(key) : undefined),
        () => undefined,
    );
}

/** The library / upload row shape (`AdminMedia`) the editor reads. */
interface MediaRow {
    id: number;
    url: string;
    filename?: string | null;
    mime?: string | null;
    width: number | null;
    height: number | null;
    variants?: Record<string, { url?: string } | null> | null;
}

export interface UploadedImage {
    id: number;
    filename: string;
    info: MediaInfo;
}

function toInfo(row: MediaRow): MediaInfo {
    const thumb = row.variants?.thumbnail?.url ?? row.variants?.medium?.url ?? undefined;
    return { url: row.url, thumb, width: row.width, height: row.height };
}

export type UploadResult = { ok: true; image: UploadedImage } | { ok: false; status: number; message: string | null };

/**
 * Uploads one image through the editor BFF. Multipart, so it does not go through `api.request()`
 * (JSON only); it carries the same marker, tab and locale headers, and the browser adds the
 * same-origin `Origin` / `Sec-Fetch-Site` the BFF requires on writes.
 */
export async function uploadImage(api: EditorApi, file: File, locale: string): Promise<UploadResult> {
    const body = new FormData();
    body.append("file", file, file.name);
    try {
        const res = await fetch("/api/editor/media", {
            method: "POST",
            headers: { "x-composer": "1", "x-composer-tab": api.tabId, "x-composer-locale": locale },
            body,
            credentials: "same-origin",
            cache: "no-store",
        });
        const payload = (await res.json().catch(() => null)) as {
            data?: MediaRow;
            errors?: Array<{ message?: string }>;
        } | null;
        if (!res.ok || !payload?.data) {
            return { ok: false, status: res.status, message: payload?.errors?.[0]?.message ?? null };
        }
        const row = payload.data;
        const info = toInfo(row);
        rememberMedia({ [String(row.id)]: info });
        return { ok: true, image: { id: row.id, filename: row.filename ?? file.name, info } };
    } catch {
        return { ok: false, status: 0, message: null };
    }
}

export interface LibraryPage {
    items: UploadedImage[];
    hasMore: boolean;
}

/** One page of the shop's image library, newest first. */
export async function loadLibrary(api: EditorApi, page: number): Promise<LibraryPage | null> {
    const res = await api.request<MediaRow[]>("GET", `media?type=image&limit=24&page=${page}&sort[]=created_at:desc`);
    if (!res.ok) return null;
    const rows = Array.isArray(res.data) ? res.data : [];
    const items = rows.map((row) => ({ id: row.id, filename: row.filename ?? "", info: toInfo(row) }));
    rememberMedia(Object.fromEntries(items.map((item) => [String(item.id), item.info])));
    return { items, hasMore: rows.length === 24 };
}
