/**
 * Uploads one image through the editor BFF (`POST /api/editor/media` → the API's media pipeline:
 * tenant object storage, WebP, EXIF stripped, SVG sanitized). The editor's JSON client does not
 * speak multipart, so this sends the same marker and tab headers itself. The cookie rides along.
 */
export async function uploadImage(
    file: File,
    headers: { tabId: string; locale: string },
): Promise<{ ok: true; id: number; url: string } | { ok: false }> {
    const body = new FormData();
    body.append("file", file);
    try {
        const res = await fetch("/api/editor/media", {
            method: "POST",
            headers: { "x-composer": "1", "x-composer-tab": headers.tabId, "x-composer-locale": headers.locale },
            body,
            credentials: "same-origin",
            cache: "no-store",
        });
        if (!res.ok) return { ok: false };
        const payload = (await res.json().catch(() => null)) as { data?: { id?: unknown; url?: unknown } } | null;
        const id = payload?.data?.id;
        const url = payload?.data?.url;
        return typeof id === "number" && typeof url === "string" ? { ok: true, id, url } : { ok: false };
    } catch {
        return { ok: false };
    }
}

/**
 * URLs of images uploaded in this editor visit (the draft's `refs` only know what existed when the
 * draft was loaded). Module state: it outlives the panel being closed and reopened.
 */
const uploaded = new Map<number, string>();

export function rememberImage(id: number, url: string): void {
    uploaded.set(id, url);
}

export function uploadedImage(id: number): string | undefined {
    return uploaded.get(id);
}
