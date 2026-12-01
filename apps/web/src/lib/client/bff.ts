"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import type { ActionFailure, ActionResult } from "#/actions/result";

/**
 * Client reads through the storefront's GET route handlers (`/api/*`). Reads are plain GETs, never
 * server actions: actions are POSTs that run one at a time per page (a cart reload would queue
 * behind an add-to-cart), hold up router transitions and can never be cached. The handlers answer
 * `{ data }` on success and an `ActionFailure` (already translated) on failure.
 */

/** A read that failed: the handler's `ActionFailure`, or `null` when the request never got an answer. */
export class BffReadError extends Error {
    constructor(readonly failure: ActionFailure | null) {
        super(failure?.error ?? "storefront read failed");
    }
}

export { bffUrl } from "./bff-url";

/**
 * GET a route handler and return its `data`, for a `queryFn`: throws a {@link BffReadError} on
 * failure (TanStack Query keeps the last good data and retries per its options).
 */
export async function fetchBff<T>(url: string, signal?: AbortSignal): Promise<T> {
    let response: Response;
    try {
        response = await fetch(url, { signal, headers: { accept: "application/json" } });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new BffReadError(null);
    }
    const body = (await response.json().catch(() => null)) as { data?: T } | ActionFailure | null;
    if (!response.ok) throw new BffReadError(body && "ok" in body && body.ok === false ? body : null);
    return (body as { data: T }).data;
}

/**
 * A read as an `ActionResult`, for code that already handles action results (checkout): never
 * throws; a request that got no answer becomes the same retryable "network" / "server" failure
 * `useActionRunner` reports for a failed action.
 */
export function useBffRead() {
    const t = useTranslations("errors");
    return useCallback(
        async <T>(url: string): Promise<ActionResult<T>> => {
            try {
                return { ok: true, data: await fetchBff<T>(url) };
            } catch (error) {
                if (error instanceof BffReadError && error.failure) return error.failure;
                const offline = typeof navigator !== "undefined" && navigator.onLine === false;
                return { ok: false, error: t(offline ? "network" : "server"), code: "E_NETWORK", field: null, retryable: true };
            }
        },
        [t],
    );
}
