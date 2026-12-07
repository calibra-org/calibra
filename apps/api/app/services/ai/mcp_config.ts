import logger from "@adonisjs/core/services/logger";
import { BlockList, isIPv4, isIPv6 } from "node:net";

import env from "#start/env";

/**
 * The MCP settings of this API process (`docs/mcp.md` §2.3, §2.5, §7.6), read from `start/env.ts`.
 * Secrets shorter than 32 bytes count as unset: a misconfigured environment answers "MCP off", never
 * a weak MAC.
 */

const MIN_SECRET_BYTES = 32;

function secret(value: string | undefined): string | null {
    if (!value) return null;
    return Buffer.from(value, "base64url").length >= MIN_SECRET_BYTES ? value : null;
}

/** The platform kill switch (`MCP_ENABLED`), false unless set. */
export function mcpEnabled(): boolean {
    return env.get("MCP_ENABLED") === true;
}

/** `https://mcp.<domain>` without a trailing slash, or `null`. The OAuth issuer. */
export function mcpPublicUrl(): string | null {
    const url = env.get("MCP_PUBLIC_URL");
    return url ? url.replace(/\/+$/, "") : null;
}

/** The canonical resource every token is bound to: `<MCP_PUBLIC_URL>/mcp`. */
export function mcpResource(): string | null {
    const base = mcpPublicUrl();
    return base === null ? null : `${base}/mcp`;
}

/** The secret shared with `apps/mcp`, or `null` when unset or too short. */
export function mcpServiceSecret(): string | null {
    return secret(env.get("MCP_SERVICE_SECRET"));
}

/** The API-only assertion HMAC key, or `null` when unset or too short. */
export function mcpAssertionKey(): string | null {
    return secret(env.get("MCP_ASSERTION_KEY"));
}

/** Whether dynamic client registration is on (`OAUTH_DCR_ENABLED`). */
export function oauthDcrEnabled(): boolean {
    return env.get("OAUTH_DCR_ENABLED") === true;
}

let cidrCache: { raw: string; list: BlockList } | null = null;

/**
 * Parses `MCP_INTERNAL_CIDR` (comma-separated addresses or CIDRs) into a `BlockList`, failing closed: an
 * entry with a missing, non-numeric, zero or out-of-range prefix (`10.0.0.0/`, `/0`, `/33`) or an
 * unparsable address is skipped and logged, never widened to "every address" and never thrown at
 * request time.
 */
export function parseInternalCidr(raw: string): BlockList {
    const list = new BlockList();
    for (const entry of raw
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)) {
        const slash = entry.indexOf("/");
        const address = slash === -1 ? entry : entry.slice(0, slash);
        const bits = slash === -1 ? null : entry.slice(slash + 1);
        const type = isIPv4(address) ? "ipv4" : isIPv6(address) ? "ipv6" : null;
        const max = type === "ipv4" ? 32 : 128;
        const prefix = bits === null ? max : /^\d{1,3}$/.test(bits) ? Number(bits) : Number.NaN;
        if (type === null || !(prefix > 0 && prefix <= max)) {
            logger.warn({ entry }, "MCP_INTERNAL_CIDR entry ignored: malformed address or prefix");
            continue;
        }
        try {
            list.addSubnet(address, prefix, type);
        } catch (error) {
            logger.warn({ err: error, entry }, "MCP_INTERNAL_CIDR entry ignored");
        }
    }
    return list;
}

/** The `mcp_internal` network (`MCP_INTERNAL_CIDR`) as a `BlockList`; empty when unset. */
export function mcpInternalNetwork(): BlockList {
    const raw = env.get("MCP_INTERNAL_CIDR") ?? "";
    if (cidrCache?.raw === raw) return cidrCache.list;
    const list = parseInternalCidr(raw);
    cidrCache = { raw, list };
    return list;
}

/** Whether a raw socket peer is inside `MCP_INTERNAL_CIDR` (IPv4-mapped IPv6 unwrapped). */
export function isMcpInternalPeer(address: string | undefined): boolean {
    if (!address) return false;
    const mapped = address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
    const list = mcpInternalNetwork();
    if (isIPv4(mapped)) return list.check(mapped, "ipv4");
    return isIPv6(mapped) ? list.check(mapped, "ipv6") : false;
}

/** Whether the eval fixtures may run here (never in production). */
export function mcpEvalEnabled(inProduction: boolean): boolean {
    return !inProduction && env.get("MCP_EVAL_ENABLED") === true && Boolean(env.get("MCP_EVAL_SECRET"));
}
