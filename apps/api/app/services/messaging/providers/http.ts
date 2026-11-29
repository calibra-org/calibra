import { SmsProviderError } from "#services/messaging/contracts";

export interface ProviderHttpResponse {
    status: number;
    /** Parsed JSON body, or `null` when the body was empty / not JSON. */
    json: unknown;
    text: string;
}

/**
 * `fetch` with a hard timeout and a uniform error surface for SMS adapters: an abort becomes
 * `SmsProviderError("timeout")`, a socket/DNS failure becomes `SmsProviderError("network")` (both
 * retryable). HTTP error statuses are returned, not thrown — each provider maps its own codes.
 */
export async function providerFetch(url: string, init: RequestInit, timeoutMs: number): Promise<ProviderHttpResponse> {
    let response: Response;
    try {
        response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
        const name = (error as { name?: string })?.name;
        if (name === "TimeoutError" || name === "AbortError") {
            throw new SmsProviderError("timeout", `SMS provider timed out after ${timeoutMs}ms`);
        }
        throw new SmsProviderError("network", `SMS provider unreachable: ${(error as Error)?.message ?? "fetch failed"}`);
    }
    const text = await response.text();
    let json: unknown = null;
    if (text.length > 0) {
        try {
            json = JSON.parse(text);
        } catch {
            json = null;
        }
    }
    return { status: response.status, json, text };
}

/** `application/x-www-form-urlencoded` body from a flat record, skipping null/undefined values. */
export function formBody(fields: Record<string, string | number | null | undefined>): URLSearchParams {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(fields)) {
        if (value !== null && value !== undefined && value !== "") params.set(key, String(value));
    }
    return params;
}

/** Strips trailing slashes so `${base}/path` never doubles up. */
export function trimBase(url: string): string {
    return url.replace(/\/+$/, "");
}
