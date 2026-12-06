import { ProxyError } from "#/lib/queries/api-client";

/** The first `errors[]` entry of a proxy error's body (`{ errors: [{ code, field }] }`). */
function firstError(error: unknown): { code?: string; field?: string } | null {
    if (!(error instanceof ProxyError)) return null;
    const body = error.body as { errors?: { code?: string; field?: string }[] } | undefined;
    return body?.errors?.[0] ?? null;
}

/** The API error code of a failed account call, if any. */
export function apiErrorCode(error: unknown): string | null {
    return firstError(error)?.code ?? null;
}

/** The field a failed account call points at (`current_password`, `email`, `code`, …), if any. */
export function apiErrorField(error: unknown): string | null {
    return firstError(error)?.field ?? null;
}
