import logger from "@adonisjs/core/services/logger";

/**
 * Transport failure talking to a PSP: the request never produced a business answer. `kind`
 * drives the engine's mapping — `timeout` / `network` / `server_error` are retryable for
 * idempotent calls (verify, inquiry) and leave a verify for reconcile instead of failing the
 * payment; `invalid_response` means the PSP answered with something we can't parse.
 */
export class PspTransportError extends Error {
    constructor(
        readonly kind: "timeout" | "network" | "server_error" | "invalid_response",
        message: string,
        readonly status?: number,
    ) {
        super(message);
        this.name = "PspTransportError";
    }

    /** Stable `payment_attempts.error_code` for this failure. */
    get errorCode(): string {
        if (this.kind === "timeout") return "gateway_timeout";
        if (this.kind === "network") return "gateway_unreachable";
        if (this.kind === "server_error") return "gateway_server_error";
        return "gateway_invalid_response";
    }
}

export interface PspHttpResponse {
    status: number;
    body: unknown;
}

export interface PspRequestOptions {
    headers?: Record<string, string>;
    /**
     * Safe to repeat (verify / inquiry). Idempotent calls are retried on transport failures with a
     * short backoff; `createPayment` must pass `false` so a slow PSP never mints two authorities.
     */
    idempotent?: boolean;
}

export interface PspHttpClient {
    postJson(url: string, body: Record<string, unknown>, options?: PspRequestOptions): Promise<PspHttpResponse>;
}

/** Keys never written to logs, at any depth. */
const REDACTED_KEYS = new Set([
    "merchant_id",
    "merchant",
    "api_key",
    "api",
    "token",
    "access_token",
    "authorization",
    "secret",
    "password",
    "card_hash",
]);

/** Deep-copies `value` replacing secret-bearing keys with `"[redacted]"`. Used for logs and forensic payloads. */
export function redactSecrets(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(redactSecrets);
    if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
            out[key] = REDACTED_KEYS.has(key.toLowerCase()) ? "[redacted]" : redactSecrets(inner);
        }
        return out;
    }
    return value;
}

export interface PspHttpClientOptions {
    provider: string;
    timeoutMs?: number;
    /** Extra attempts for idempotent calls (default 1 → at most two tries). */
    retries?: number;
    retryDelayMs?: number;
}

/**
 * The only way providers reach the network. Wraps the built-in `fetch` with a hard timeout,
 * maps DNS/TCP/TLS/abort/5xx into {@link PspTransportError}, retries idempotent calls, and logs
 * one structured line per call (provider, path, status, duration) with secrets redacted. 4xx
 * responses are returned, not thrown — Iranian PSPs encode business errors (`-51`, `-54`) in
 * 4xx bodies, and only the provider knows how to read them.
 */
export function createPspHttpClient(options: PspHttpClientOptions): PspHttpClient {
    const timeoutMs = options.timeoutMs ?? 10_000;
    const retries = options.retries ?? 1;
    const retryDelayMs = options.retryDelayMs ?? 250;

    async function once(url: string, body: Record<string, unknown>, headers: Record<string, string>): Promise<PspHttpResponse> {
        const started = Date.now();
        const path = safePath(url);
        let response: Response;
        try {
            response = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(timeoutMs),
            });
        } catch (error) {
            const name = (error as { name?: string })?.name;
            const kind = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
            logger.warn({ psp: options.provider, path, kind, ms: Date.now() - started }, "psp_http_transport_error");
            throw new PspTransportError(kind, `${options.provider} ${path}: ${kind}`);
        }
        const text = await response.text();
        let parsed: unknown = null;
        if (text) {
            try {
                parsed = JSON.parse(text);
            } catch {
                parsed = text;
            }
        }
        logger.info({ psp: options.provider, path, status: response.status, ms: Date.now() - started }, "psp_http_call");
        if (response.status >= 500) {
            throw new PspTransportError("server_error", `${options.provider} ${path}: HTTP ${response.status}`, response.status);
        }
        if (typeof parsed === "string") {
            throw new PspTransportError("invalid_response", `${options.provider} ${path}: non-JSON body`, response.status);
        }
        return { status: response.status, body: parsed };
    }

    return {
        async postJson(url, body, requestOptions = {}) {
            const attempts = requestOptions.idempotent ? retries + 1 : 1;
            let lastError: unknown;
            for (let i = 0; i < attempts; i += 1) {
                try {
                    return await once(url, body, requestOptions.headers ?? {});
                } catch (error) {
                    lastError = error;
                    const retryable = error instanceof PspTransportError && error.kind !== "invalid_response";
                    if (!retryable || i === attempts - 1) break;
                    await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (i + 1)));
                }
            }
            throw lastError;
        },
    };
}

function safePath(url: string): string {
    try {
        return new URL(url).pathname;
    } catch {
        return "<invalid-url>";
    }
}
