import { ProxyError } from "#/lib/queries/api-client";

/**
 * Readers for the API's `{ errors: [...] }` envelope on a failed proxy call, shared by every admin
 * screen that turns a refusal into a message, a field error or a "Linked from" list.
 */

/** One row of the API's `{ errors: [...] }` envelope. */
export interface ApiErrorItem {
    message?: unknown;
    code?: unknown;
    rule?: unknown;
    field?: unknown;
    references?: unknown;
    meta?: unknown;
}

/** The envelope's rows, or `[]` when `error` is not a proxy error with one. */
export function apiErrorItems(error: unknown): ApiErrorItem[] {
    if (!(error instanceof ProxyError)) return [];
    const body = error.body as { errors?: unknown } | undefined;
    return Array.isArray(body?.errors) ? (body.errors as ApiErrorItem[]) : [];
}

/** The domain error code of a failed call (`E_PAGE_REFERENCED`, `E_FORBIDDEN_CAPABILITY`, …), or `undefined`. */
export function apiErrorCode(error: unknown): string | undefined {
    for (const item of apiErrorItems(error)) {
        if (typeof item.code === "string") return item.code;
        if (typeof item.rule === "string" && item.rule.startsWith("E_")) return item.rule;
    }
    return undefined;
}

/** The first message of a failed call, already localized by the API, or `undefined`. */
export function apiErrorMessage(error: unknown): string | undefined {
    for (const item of apiErrorItems(error)) {
        if (typeof item.message === "string" && item.message.trim() !== "") return item.message;
    }
    return undefined;
}

/** The `references` a refusal with error `code` carried (a 409 "still linked" delete), or `null`. */
export function apiErrorReferences<T>(error: unknown, code: string): T[] | null {
    for (const item of apiErrorItems(error)) {
        if (item.code === code && Array.isArray(item.references)) return item.references as T[];
    }
    return null;
}
