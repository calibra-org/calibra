import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";

/**
 * The shopper-facing Meilisearch reads (`/indexes/{uid}/search`, `/multi-search`) over `node:http`
 * with a keep-alive agent, instead of the client library's `fetch`.
 *
 * Measured against Meilisearch 1.11 on loopback: through `fetch` (undici, keep-alive) every response
 * larger than ~1 KB took ~45 ms (a search returning 100+ ids), against ~2 ms through `node:http` on the
 * same kept-alive connection; small responses were ~2 ms either way. Index writes stay on the
 * `meilisearch` client, where latency does not matter.
 */

export class MeiliReadError extends Error {
    constructor(
        readonly status: number,
        readonly code: string | null,
        message: string,
    ) {
        super(message);
    }
}

const httpAgent = new HttpAgent({ keepAlive: true, maxSockets: 32 });
const httpsAgent = new HttpsAgent({ keepAlive: true, maxSockets: 32 });

/** POST `body` as JSON to `path` on `host` (the configured Meilisearch base URL); rejects past `timeoutMs`. */
export function meiliPost<T>(host: string, apiKey: string, path: string, body: unknown, timeoutMs: number): Promise<T> {
    const url = new URL(path.replace(/^\//, ""), host.endsWith("/") ? host : `${host}/`);
    const secure = url.protocol === "https:";
    const payload = JSON.stringify(body);
    return new Promise<T>((resolve, reject) => {
        let timer: NodeJS.Timeout | undefined;
        const req = (secure ? httpsRequest : httpRequest)(
            url,
            {
                method: "POST",
                agent: secure ? httpsAgent : httpAgent,
                headers: {
                    authorization: `Bearer ${apiKey}`,
                    "content-type": "application/json",
                    "content-length": Buffer.byteLength(payload),
                },
            },
            (res) => {
                const chunks: Buffer[] = [];
                res.on("data", (chunk: Buffer) => chunks.push(chunk));
                res.on("end", () => {
                    clearTimeout(timer);
                    const text = Buffer.concat(chunks).toString("utf8");
                    const status = res.statusCode ?? 0;
                    let parsed: unknown = null;
                    try {
                        parsed = text === "" ? null : JSON.parse(text);
                    } catch {
                        parsed = null;
                    }
                    if (status >= 200 && status < 300) {
                        resolve(parsed as T);
                        return;
                    }
                    const error = (parsed ?? {}) as { code?: string; message?: string };
                    reject(new MeiliReadError(status, error.code ?? null, error.message ?? `Meilisearch answered ${status}`));
                });
                res.on("error", reject);
            },
        );
        timer = setTimeout(() => req.destroy(new Error(`Meilisearch read timed out after ${timeoutMs} ms`)), timeoutMs);
        req.on("error", (error) => {
            clearTimeout(timer);
            reject(error);
        });
        req.end(payload);
    });
}
