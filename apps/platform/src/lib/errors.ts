import { ApiError } from "#/lib/api-client";

/** One entry of the control-plane `{ errors: [...] }` envelope. */
export interface ServerErrorEntry {
    message?: string;
    code?: string;
    field?: string;
    [key: string]: unknown;
}

/** The parsed error entries of a failed request, or `[]` for non-API failures. */
export function serverErrors(err: unknown): ServerErrorEntry[] {
    if (!(err instanceof ApiError)) return [];
    const body = err.body as { errors?: ServerErrorEntry[] } | null;
    return Array.isArray(body?.errors) ? body.errors : [];
}

/** First server `message`, or `null` when the response carried none. */
export function serverMessage(err: unknown): string | null {
    return serverErrors(err).find((e) => typeof e.message === "string")?.message ?? null;
}

/** First server error `code` (e.g. `E_PLAN_IN_USE`), or `null`. */
export function serverCode(err: unknown): string | null {
    return serverErrors(err).find((e) => typeof e.code === "string")?.code ?? null;
}

/** First full entry carrying `code`, so callers can read its meta (`tenant_count`, `from`, …). */
export function serverErrorWithCode(err: unknown, code: string): ServerErrorEntry | null {
    return serverErrors(err).find((e) => e.code === code) ?? null;
}

/**
 * Map `errors[].field` (VineJS 422s and the platform's field-tagged errors) to a field → message
 * record for inline rendering. The first message per field wins.
 */
export function fieldErrors(err: unknown): Record<string, string> {
    const out: Record<string, string> = {};
    for (const entry of serverErrors(err)) {
        if (typeof entry.field === "string" && typeof entry.message === "string" && !(entry.field in out)) {
            out[entry.field] = entry.message;
        }
    }
    return out;
}

/**
 * Push server field errors into a form's error state via a `setError`-shaped callback (works for
 * react-hook-form's `setError` and for a plain `setState` adapter). Returns true when at least one
 * field matched, so the caller can skip a generic toast.
 */
export function applyServerErrors(setError: (field: string, message: string) => void, err: unknown): boolean {
    const fields = fieldErrors(err);
    for (const [field, message] of Object.entries(fields)) setError(field, message);
    return Object.keys(fields).length > 0;
}
