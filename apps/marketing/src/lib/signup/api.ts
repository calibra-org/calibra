import { headers } from "next/headers";

import { apiBase, clientHeaders } from "#/lib/api-origin";

import { type SignupError, type SignupErrorCode, pageErrorCode } from "./flow";

/** How long a call waits for the API unless it says otherwise. */
const API_TIMEOUT_MS = 8000;

/** An answer from a signup endpoint, whatever its status. */
export interface ApiAnswer {
    status: number;
    data: Record<string, unknown> | null;
    error: Record<string, unknown> | null;
}

/** Calls a signup endpoint; `null` when the API is unset, unreachable or too slow. Never throws. */
export async function callSignup(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown; headers?: Record<string, string>; timeout?: number },
): Promise<ApiAnswer | null> {
    const base = apiBase();
    if (!base) return null;
    try {
        const response = await fetch(`${base}/api/v1/signup${path}`, {
            method: init.method,
            headers: {
                accept: "application/json",
                "accept-language": "fa",
                ...(init.body === undefined ? {} : { "content-type": "application/json" }),
                ...clientHeaders(await headers()),
                ...init.headers,
            },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
            cache: "no-store",
            signal: AbortSignal.timeout(init.timeout ?? API_TIMEOUT_MS),
        });
        const json = (await response.json().catch(() => null)) as {
            data?: Record<string, unknown>;
            errors?: Record<string, unknown>[];
        } | null;
        return { status: response.status, data: json?.data ?? null, error: json?.errors?.[0] ?? null };
    } catch {
        return null;
    }
}

/**
 * A refusal with no signup code: a 429 is the rate limit, a validation answer on `shop_name` is the
 * name, any other 4xx is `E_GENERIC` (retrying the same input would fail the same way), and a 5xx is
 * `E_DOWN`.
 */
function uncodedRefusal(answer: ApiAnswer): SignupErrorCode {
    if (answer.status === 429) return "E_SIGNUP_RATE_LIMITED";
    if (answer.status >= 500) return "E_DOWN";
    if (answer.error?.field === "shop_name") return "E_SHOP_NAME_INVALID";
    return "E_GENERIC";
}

/**
 * A refusal as the page's error. A missing answer or a 5xx without a signup code is `E_DOWN`
 * («بعداً دوباره امتحان کنید»); a known code keeps its `retry_after` and `limit`.
 */
export function refusal(answer: ApiAnswer | null): SignupError {
    if (!answer) return { code: "E_DOWN" };
    const raw = answer.error?.code;
    if (typeof raw !== "string") return { code: uncodedRefusal(answer) };
    const error: SignupError = { code: pageErrorCode(raw) };
    const wait = Number(answer.error?.retry_after);
    if (Number.isFinite(wait) && wait > 0) error.wait = Math.ceil(wait);
    const limit = Number(answer.error?.limit);
    if (Number.isInteger(limit) && limit > 0) error.limit = limit;
    return error;
}
