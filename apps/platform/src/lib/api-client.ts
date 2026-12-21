"use client";

import { readCsrfCookie } from "#/lib/cookie-names";

/** A failed control-plane proxy response. `body` is the parsed JSON error envelope when present. */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly body: unknown,
    ) {
        super(`Control-plane request failed (${status})`);
        this.name = "ApiError";
    }
}

function readCsrf(): string {
    return readCsrfCookie() ?? "";
}

async function parse(res: Response): Promise<unknown> {
    const text = await res.text();
    if (text.length === 0) return null;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

/**
 * GET a control-plane resource through the same-origin proxy. Returns the raw envelope. Pass the
 * console's `locale` for a response with localized copy (the proxy otherwise forwards the browser's
 * `Accept-Language`).
 */
export async function platformGet<T>(path: string, options: { locale?: string } = {}): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (options.locale !== undefined) headers["accept-language"] = options.locale;
    const res = await fetch(`/api/platform/${path}`, { headers });
    const body = await parse(res);
    if (!res.ok) throw new ApiError(res.status, body);
    return body as T;
}

/** Send a mutating control-plane request (POST/PUT/PATCH/DELETE) with the double-submit CSRF header. */
export async function platformSend<T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
    const res = await fetch(`/api/platform/${path}`, {
        method,
        headers: { accept: "application/json", "content-type": "application/json", "x-csrf-token": readCsrf() },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const parsed = await parse(res);
    if (!res.ok) throw new ApiError(res.status, parsed);
    return parsed as T;
}

/**
 * POST a multipart form (a file upload) through the proxy with the CSRF header. The browser sets the
 * multipart boundary, so no `content-type` is sent.
 */
export async function platformUpload<T>(path: string, form: FormData, method: "POST" | "PUT" = "POST"): Promise<T> {
    const res = await fetch(`/api/platform/${path}`, {
        method,
        headers: { accept: "application/json", "x-csrf-token": readCsrf() },
        body: form,
    });
    const parsed = await parse(res);
    if (!res.ok) throw new ApiError(res.status, parsed);
    return parsed as T;
}
