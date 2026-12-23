/** A product an API refusal names. */
export interface RefusedProduct {
    id: number;
    name: string;
}

/**
 * Read a failure out of anything an API call can throw. Shapes handled: the self-handled
 * `{ errors: [{ message, code, field, ...meta }] }` envelope (validation + domain errors), the coupon
 * endpoints' `{ error: <reason>, message, code: <coupon code>, hint }`, a bare `{ message, code }`,
 * the SDK's `BackendError` wrapper around any of them, and transport failures (network down,
 * timeout) that never reached the API.
 */
export interface ApiErrorInfo {
    status: number | null;
    /** A stable machine code (`E_INSUFFICIENT_STOCK`, a coupon reason like `expired`, …). */
    code: string | null;
    /** The API's own message (already in the request's `Accept-Language` when the API localizes it). */
    message: string | null;
    field: string | null;
    /** Extra numbers/strings the API attached (`available`, `hint`, `rule`, …). */
    meta: Record<string, unknown>;
    /** The products the refusal is about (`E_SAMPLE_PRODUCT` names the samples in the cart). */
    products?: RefusedProduct[];
    /** `network`: the API could not be reached; `timeout`: it did not answer in time. */
    transport: "network" | "timeout" | null;
}

const EMPTY: Omit<ApiErrorInfo, "status" | "transport"> = { code: null, message: null, field: null, meta: {} };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function str(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value : null;
}

const RESERVED = new Set(["message", "code", "field", "error", "errors", "rule", "name", "stack", "frames", "status"]);

function metaOf(record: Record<string, unknown>): Record<string, unknown> {
    const meta: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
        if (!RESERVED.has(key) && (typeof value === "string" || typeof value === "number")) meta[key] = value;
    }
    if (typeof record.rule === "string") meta.rule = record.rule;
    return meta;
}

/** The `products: [{ id, name }]` an error carries, malformed entries dropped. */
function refusedProducts(value: unknown): RefusedProduct[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry) => {
        const name = isRecord(entry) ? str(entry.name) : null;
        const id = isRecord(entry) ? Number(entry.id) : Number.NaN;
        return name && Number.isInteger(id) ? [{ id, name }] : [];
    });
}

function transportOf(error: unknown): ApiErrorInfo["transport"] {
    if (!(error instanceof Error)) return null;
    if (error.name === "TimeoutError" || error.name === "AbortError") return "timeout";
    const cause = (error as Error & { cause?: { code?: string } }).cause;
    if (cause?.code === "UND_ERR_CONNECT_TIMEOUT" || cause?.code === "UND_ERR_HEADERS_TIMEOUT") return "timeout";
    return "network";
}

/** Normalize any thrown value (BackendError, plain body, Error) into {@link ApiErrorInfo}. */
export function apiError(error: unknown): ApiErrorInfo {
    const status = isRecord(error) && typeof error.status === "number" ? error.status : null;
    /** A plain `Error` (fetch failed, timeout, bug) carries a developer message, never one to show a shopper. */
    if (error instanceof Error && !("body" in error)) return { status: null, ...EMPTY, transport: transportOf(error) };
    const body = isRecord(error) && "body" in error ? error.body : error;
    if (isRecord(body)) {
        const first = Array.isArray(body.errors) && isRecord(body.errors[0]) ? body.errors[0] : null;
        if (first) {
            const products = refusedProducts(first.products);
            return {
                status,
                code: str(first.code) ?? str(body.code),
                message: str(first.message) ?? str(first.title),
                field: str(first.field),
                meta: metaOf(first),
                ...(products.length > 0 ? { products } : {}),
                transport: null,
            };
        }
        /** The coupon endpoints put the reason in `error` and the coupon code itself in `code`. */
        const reason = str(body.error);
        if (reason || str(body.message) || str(body.code)) {
            return {
                status,
                code: reason ?? str(body.code),
                message: str(body.message),
                field: null,
                meta: metaOf(body),
                transport: null,
            };
        }
    }
    return { status, ...EMPTY, transport: null };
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
