/**
 * Read a user-facing message out of an API failure. The API localizes messages through
 * `Accept-Language`, so the text is already in the shopper's language. Shapes handled: the
 * `{ errors: [{ message, code, field }] }` envelope (validation + business errors), a bare
 * `{ message, code }`, and the SDK's `BackendError` wrapper around either.
 */
export interface ApiErrorInfo {
    status: number | null;
    code: string | null;
    message: string | null;
    field: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function str(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** Normalize any thrown value (BackendError, plain body, Error) into {@link ApiErrorInfo}. */
export function apiError(error: unknown): ApiErrorInfo {
    const status = isRecord(error) && typeof error.status === "number" ? error.status : null;
    /** A plain `Error` (network, bug) carries a developer message, never one to show a shopper. */
    if (error instanceof Error && !("body" in error)) return { status: null, code: null, message: null, field: null };
    const body = isRecord(error) && "body" in error ? error.body : error;
    if (isRecord(body)) {
        const first = Array.isArray(body.errors) && isRecord(body.errors[0]) ? body.errors[0] : null;
        if (first) {
            return {
                status,
                code: str(first.code) ?? str(body.code),
                message: str(first.message),
                field: str(first.field),
            };
        }
        if (str(body.message) || str(body.code) || str(body.error)) {
            return { status, code: str(body.code) ?? str(body.error), message: str(body.message), field: null };
        }
    }
    return { status, code: null, message: null, field: null };
}

/** The message to show, falling back to a generic localized one. */
export function apiErrorMessage(error: unknown, fallback: string): string {
    return apiError(error).message ?? fallback;
}

/** Whether the failure is an expired/missing session (the shopper must sign in again). */
export function isUnauthorized(error: unknown): boolean {
    return apiError(error).status === 401;
}

/** Whether the failure is a 404 for the requested resource. */
export function isNotFound(error: unknown): boolean {
    return apiError(error).status === 404;
}
