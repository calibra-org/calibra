import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { isIPv4, isIPv6 } from "node:net";

import { isPublicAddress } from "#services/net/public_address";

/**
 * A server-side HTTPS GET that cannot be pointed at the inside of the network (`docs/mcp.md`
 * §4.1.6): the CIMD document fetch, and later the media URL import.
 *
 *  - `https:` on port 443 only, no userinfo.
 *  - The host is resolved once; every address must be public ({@link isPublicAddress}), and the
 *    connection is pinned to the checked address through a custom `lookup` (no second resolution a
 *    DNS rebinding could answer differently). An IP literal is checked the same way.
 *  - Redirects are never followed: any 3xx is an error.
 *  - Connect and total timeouts; the body is cut off past `maxBytes`.
 *
 * Tests swap the resolver and the transport ({@link setSafeFetchResolver},
 * {@link setSafeFetchTransport}); the checks around them stay real.
 */

export type SafeFetchFailure =
    | "invalid_url"
    | "scheme"
    | "port"
    | "userinfo"
    | "dns"
    | "address"
    | "redirect"
    | "timeout"
    | "too_large"
    | "network";

export class SafeFetchError extends Error {
    constructor(readonly reason: SafeFetchFailure) {
        super(`safe fetch refused: ${reason}`);
    }
}

export interface SafeFetchOptions {
    /** The body cap in bytes; a longer body is an error, not a truncation. */
    maxBytes: number;
    /** `Accept` header. */
    accept?: string;
    connectTimeoutMs?: number;
    totalTimeoutMs?: number;
}

export interface SafeFetchResponse {
    status: number;
    /** Lower-cased header names. */
    headers: Record<string, string>;
    body: Buffer;
}

/** What the transport receives: the parsed URL and the one checked address to connect to. */
export interface SafeFetchTransportInput {
    url: URL;
    address: string;
    family: 4 | 6;
    headers: Record<string, string>;
    maxBytes: number;
    connectTimeoutMs: number;
    totalTimeoutMs: number;
}

export type SafeFetchTransport = (input: SafeFetchTransportInput) => Promise<SafeFetchResponse>;
export type SafeFetchResolver = (hostname: string) => Promise<string[]>;

const DEFAULT_CONNECT_MS = 5000;
const DEFAULT_TOTAL_MS = 10_000;

async function systemResolve(hostname: string): Promise<string[]> {
    const rows = await dnsLookup(hostname, { all: true, verbatim: true });
    return rows.map((row) => row.address);
}

/** The real transport: `node:https` dialing the pinned address, SNI and `Host` from the URL. */
const httpsTransport: SafeFetchTransport = (input) =>
    new Promise<SafeFetchResponse>((resolve, reject) => {
        const pinned: LookupFunction = (_hostname, options, callback) => {
            if (typeof options === "object" && options !== null && (options as { all?: boolean }).all) {
                (callback as unknown as (err: null, list: Array<{ address: string; family: number }>) => void)(null, [
                    { address: input.address, family: input.family },
                ]);
                return;
            }
            callback(null, input.address, input.family);
        };
        let settled = false;
        const finish = (error: SafeFetchError | null, value?: SafeFetchResponse) => {
            if (settled) return;
            settled = true;
            clearTimeout(total);
            if (error) reject(error);
            else resolve(value!);
        };
        const req = httpsRequest(
            {
                host: input.url.hostname.replace(/^\[|\]$/g, ""),
                servername: isIPv4(input.url.hostname) || isIPv6(input.url.hostname) ? undefined : input.url.hostname,
                port: 443,
                path: `${input.url.pathname}${input.url.search}`,
                method: "GET",
                headers: input.headers,
                lookup: pinned,
                timeout: input.connectTimeoutMs,
                agent: false,
            },
            (res) => {
                const chunks: Buffer[] = [];
                let size = 0;
                res.on("data", (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > input.maxBytes) {
                        req.destroy();
                        finish(new SafeFetchError("too_large"));
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on("end", () => {
                    const headers: Record<string, string> = {};
                    for (const [name, value] of Object.entries(res.headers)) {
                        if (typeof value === "string") headers[name.toLowerCase()] = value;
                        else if (Array.isArray(value)) headers[name.toLowerCase()] = value.join(", ");
                    }
                    finish(null, { status: res.statusCode ?? 0, headers, body: Buffer.concat(chunks) });
                });
                res.on("error", () => finish(new SafeFetchError("network")));
            },
        );
        const total = setTimeout(() => {
            req.destroy();
            finish(new SafeFetchError("timeout"));
        }, input.totalTimeoutMs);
        req.on("timeout", () => {
            req.destroy();
            finish(new SafeFetchError("timeout"));
        });
        req.on("error", () => finish(new SafeFetchError("network")));
        req.end();
    });

let resolver: SafeFetchResolver = systemResolve;
let transport: SafeFetchTransport = httpsTransport;

/** Test seam: replaces DNS resolution (`null` restores the system resolver). */
export function setSafeFetchResolver(next: SafeFetchResolver | null): void {
    resolver = next ?? systemResolve;
}

/** Test seam: replaces the HTTPS transport (`null` restores `node:https`). */
export function setSafeFetchTransport(next: SafeFetchTransport | null): void {
    transport = next ?? httpsTransport;
}

/** The URL checks that need no network: scheme, port, userinfo. */
export function parseSafeUrl(raw: string): URL {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new SafeFetchError("invalid_url");
    }
    if (url.protocol !== "https:") throw new SafeFetchError("scheme");
    if (url.port !== "" && url.port !== "443") throw new SafeFetchError("port");
    if (url.username !== "" || url.password !== "") throw new SafeFetchError("userinfo");
    if (url.hostname === "") throw new SafeFetchError("invalid_url");
    return url;
}

/** The one address to dial for `hostname`, after every resolved address passed the public check. */
async function pinAddress(hostname: string): Promise<{ address: string; family: 4 | 6 }> {
    const literal = hostname.replace(/^\[|\]$/g, "");
    if (isIPv4(literal) || isIPv6(literal)) {
        if (!isPublicAddress(literal)) throw new SafeFetchError("address");
        return { address: literal, family: isIPv4(literal) ? 4 : 6 };
    }
    let addresses: string[];
    try {
        addresses = await resolver(hostname);
    } catch {
        throw new SafeFetchError("dns");
    }
    if (addresses.length === 0) throw new SafeFetchError("dns");
    if (!addresses.every((address) => isPublicAddress(address))) throw new SafeFetchError("address");
    const address = addresses[0]!;
    return { address, family: isIPv4(address) ? 4 : 6 };
}

/** Fetches `raw` under every rule above, or throws {@link SafeFetchError}. */
export async function safeFetch(raw: string, options: SafeFetchOptions): Promise<SafeFetchResponse> {
    const url = parseSafeUrl(raw);
    const { address, family } = await pinAddress(url.hostname);
    const response = await transport({
        url,
        address,
        family,
        headers: {
            "Accept": options.accept ?? "*/*",
            "User-Agent": "Raayti/1.0 (+https://raayti.com)",
            "Accept-Encoding": "identity",
        },
        maxBytes: options.maxBytes,
        connectTimeoutMs: options.connectTimeoutMs ?? DEFAULT_CONNECT_MS,
        totalTimeoutMs: options.totalTimeoutMs ?? DEFAULT_TOTAL_MS,
    });
    if (response.status >= 300 && response.status < 400) throw new SafeFetchError("redirect");
    if (response.body.length > options.maxBytes) throw new SafeFetchError("too_large");
    return response;
}
