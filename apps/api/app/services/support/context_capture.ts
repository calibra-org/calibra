import { SUPPORT_LIMITS } from "#services/support/ticket_rules";

/**
 * The «اطلاعات پیوست‌شده» a ticket carries (`docs/support.md` §2 step 8): the page, role, plan,
 * browser and screen, app build and the last failed requests, each removable by the member before
 * sending. Pure. Only known keys survive, every string is capped and cleaned of control characters,
 * and URLs lose their query string and fragment (they can carry tokens). The result is what the
 * ticket stores; nothing here trusts the client.
 */

/** One failed request the dashboard remembered (its `ProxyError` ring buffer). */
export interface CapturedFailedRequest {
    request_id: string | null;
    status: number | null;
    code: string | null;
    method: string | null;
    path: string | null;
    at: string | null;
}

export interface CapturedContext {
    page?: string;
    role?: string;
    plan?: string;
    browser?: string;
    screen?: string;
    app_build?: string;
    locale?: string;
    timezone?: string;
    failed_requests?: CapturedFailedRequest[];
}

const STRING_CAPS: Record<Exclude<keyof CapturedContext, "failed_requests">, number> = {
    page: 300,
    role: 20,
    plan: 40,
    browser: 200,
    screen: 40,
    app_build: 60,
    locale: 10,
    timezone: 60,
};

/** Control and bidi-override characters never belong in a stored label. */
// oxlint-disable-next-line no-control-regex -- stripping control characters from client-sent labels is the point
const CONTROL = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

function cleanString(value: unknown, max: number): string | null {
    if (typeof value !== "string") return null;
    const text = value.replace(CONTROL, "").trim();
    if (text.length === 0) return null;
    return [...text].slice(0, max).join("");
}

/** A path or URL without its query string and fragment. */
export function stripQuery(value: string): string {
    return value.split(/[?#]/)[0]!;
}

function cleanPath(value: unknown, max: number): string | null {
    const text = cleanString(value, max * 2);
    if (text === null) return null;
    return cleanString(stripQuery(text), max);
}

function cleanFailedRequest(value: unknown): CapturedFailedRequest | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;
    const status =
        typeof raw.status === "number" && Number.isInteger(raw.status) && raw.status >= 0 && raw.status < 1000
            ? raw.status
            : null;
    const at = cleanString(raw.at, 40);
    const entry: CapturedFailedRequest = {
        request_id: cleanString(raw.request_id, 100),
        status,
        code: cleanString(raw.code, 60),
        method: cleanString(raw.method, 10)?.toUpperCase() ?? null,
        path: cleanPath(raw.path, 300),
        at: at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : null,
    };
    return entry.request_id || entry.status !== null || entry.code || entry.path ? entry : null;
}

/** The stored form of a client-sent context object; unknown keys and junk are dropped. */
export function sanitizeContext(input: unknown): CapturedContext {
    if (!input || typeof input !== "object" || Array.isArray(input)) return {};
    const raw = input as Record<string, unknown>;
    const out: CapturedContext = {};
    for (const [key, max] of Object.entries(STRING_CAPS) as Array<[keyof typeof STRING_CAPS, number]>) {
        const value = key === "page" ? cleanPath(raw[key], max) : cleanString(raw[key], max);
        if (value !== null) out[key] = value;
    }
    if (Array.isArray(raw.failed_requests)) {
        const requests = raw.failed_requests
            .slice(-SUPPORT_LIMITS.contextFailedRequestsMax * 2)
            .map(cleanFailedRequest)
            .filter((entry): entry is CapturedFailedRequest => entry !== null)
            .slice(-SUPPORT_LIMITS.contextFailedRequestsMax);
        if (requests.length > 0) out.failed_requests = requests;
    }
    return out;
}
