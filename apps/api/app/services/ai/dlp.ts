import db from "@adonisjs/lucid/services/db";

import { AiErrors } from "#exceptions/ai_error";
import type { McpRequestContext } from "#services/ai/grant_types";
import { currentMcpRequest } from "#services/ai/mcp_request_store";
import { toLatinDigits } from "#services/messaging/phone";
import nationalIdService from "#services/national_id_service";
import env from "#start/env";

/**
 * DLP on shopper-visible text written by grant requests (`docs/mcp.md` §4.9.5, §7.7): an AI app
 * must not leak a customer's contact details or point shoppers elsewhere through the shop's own
 * pages. For grant requests only, and only on **changed** values, text is refused with 422
 * `E_MCP_FIELD_FORBIDDEN { field, reason }` when it contains:
 *
 * - `phone`: an Iranian mobile number (after Persian / Arabic digits become Latin and spaces, dashes
 *   and ZWNJ are removed: `(+98|0098|98|0)?9` and nine digits);
 * - `email`: an email address;
 * - `national_id`: a run of exactly 10 digits that passes the national-id checksum;
 * - `url`: a link or a bare domain whose host is not one of the shop's own domains or the media origin.
 *
 * Dashboard requests pass through untouched. The grant request comes from `ctx.mcp` or, where a
 * service has no `ctx`, from the async call tree (`currentMcpRequest`).
 *
 * Drift from the doc: the shop has no contact phone or email in its general settings yet, so there
 * is nothing of the shop's own to allow; when those settings land, add them to {@link allowedOf}.
 */

export type DlpReason = "phone" | "email" | "national_id" | "url";

const ZWNJ = "‌";
/** A mobile number in the digits-only form (spaces, dashes and ZWNJ already removed). */
const MOBILE_RE = /(?<!\d)(?:\+98|0098|98|0)?9\d{9}(?!\d)/;
const DIGIT_RUN_RE = /(?<!\d)\d{10}(?!\d)/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
/** An explicit link: `scheme://host` or `www.host`. */
const LINK_RE = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)([^\s/?#"'<>()]+)/gi;
/**
 * Bare domains on the TLDs a merchant's text could plausibly point shoppers to. A closed list, so
 * `photo.jpg` or `v1.5` never read as a domain.
 */
const BARE_DOMAIN_RE =
    /(?<![@\w.-])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|ir|io|co|me|info|biz|app|dev|xyz|shop|store|online|site|link|ly|to|tv|ai|cc|us|uk|de|ru|tk|ws|top|click|gg|in|eu|pro|blog|page|website|tech|club|live))(?![\w-])/gi;

/** Digits-only text for the number checks: Latin digits, no spaces, dashes or ZWNJ. */
function compactDigits(text: string): string {
    return toLatinDigits(text)
        .replaceAll(ZWNJ, "")
        .replace(/[\s\-–—]/g, "");
}

function hostOf(url: string): string | null {
    try {
        return new URL(url).hostname.toLowerCase();
    } catch {
        return null;
    }
}

/** Whether `host` is `allowed` or one of its subdomains. */
function hostAllowed(host: string, allowed: ReadonlySet<string>): boolean {
    const bare = host.replace(/^www\./, "").replace(/\.$/, "");
    for (const own of allowed) {
        if (bare === own || bare.endsWith(`.${own}`)) return true;
    }
    return false;
}

/** The first leak in `text`, or `null` when it is clean. */
export function findLeak(text: string, allowedHosts: ReadonlySet<string>): DlpReason | null {
    const compact = compactDigits(text);
    if (MOBILE_RE.test(compact)) return "phone";
    if (EMAIL_RE.test(toLatinDigits(text))) return "email";
    for (const match of compact.matchAll(DIGIT_RUN_RE)) {
        if (nationalIdService.validate(match[0])) return "national_id";
    }
    for (const match of text.matchAll(LINK_RE)) {
        const host = (match[1] ?? "").split(":")[0]!.toLowerCase();
        if (host === "" || !hostAllowed(host, allowedHosts)) return "url";
    }
    for (const match of text.matchAll(BARE_DOMAIN_RE)) {
        if (!hostAllowed(match[1]!.toLowerCase(), allowedHosts)) return "url";
    }
    return null;
}

/** The hosts a grant's text may link to, per grant request (the shop's domains + the media origin). */
const allowedCache = new WeakMap<McpRequestContext, Promise<ReadonlySet<string>>>();

async function loadAllowed(mcp: McpRequestContext): Promise<ReadonlySet<string>> {
    const hosts = new Set<string>();
    const media = hostOf(env.get("MEDIA_PUBLIC_URL"));
    if (media) hosts.add(media);
    /** `tenant_domains` is a global table (no RLS): read it on the admin connection with the tenant filter. */
    const rows = (await db
        .connection("postgres_admin")
        .from("tenant_domains")
        .where("tenant_id", String(mcp.grant.tenantId))
        .select("domain")) as Array<{ domain: string }>;
    for (const row of rows) hosts.add(String(row.domain).toLowerCase());
    return hosts;
}

function allowedOf(mcp: McpRequestContext): Promise<ReadonlySet<string>> {
    let cached = allowedCache.get(mcp);
    if (!cached) {
        cached = loadAllowed(mcp);
        allowedCache.set(mcp, cached);
    }
    return cached;
}

/** The grant request this call serves, if any. */
function grantRequest(mcp?: McpRequestContext | null): McpRequestContext | undefined {
    return mcp ?? currentMcpRequest();
}

/** One shopper-visible text: its field path, the value written, and the value it replaces. */
export interface ShopperText {
    field: string;
    value: unknown;
    previous?: unknown;
}

/** Every string leaf of `value` keyed by its dotted path below `prefix` (string arrays included). */
function stringLeaves(prefix: string, value: unknown, out: Map<string, string>): void {
    if (typeof value === "string") {
        out.set(prefix, value);
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => stringLeaves(`${prefix}.${index}`, item, out));
        return;
    }
    if (value !== null && typeof value === "object") {
        for (const [key, item] of Object.entries(value)) stringLeaves(prefix === "" ? key : `${prefix}.${key}`, item, out);
    }
}

/**
 * Refuses the first changed string leaf of `texts` that leaks (422 `E_MCP_FIELD_FORBIDDEN` with the
 * leaf's field path and the reason). A no-op for dashboard requests. Objects and arrays are walked,
 * so a design or page draft can pass its whole changed tree with the stored tree as `previous`.
 */
export async function assertShopperTextsSafe(texts: readonly ShopperText[], mcp?: McpRequestContext | null): Promise<void> {
    const grant = grantRequest(mcp);
    if (!grant) return;
    let allowed: ReadonlySet<string> | null = null;
    for (const text of texts) {
        const next = new Map<string, string>();
        const before = new Map<string, string>();
        stringLeaves(text.field, text.value, next);
        stringLeaves(text.field, text.previous, before);
        for (const [field, value] of next) {
            if (value.trim() === "" || before.get(field) === value) continue;
            allowed ??= await allowedOf(grant);
            const reason = findLeak(value, allowed);
            if (reason !== null) throw AiErrors.fieldForbidden(field, reason);
        }
    }
}

/** {@link assertShopperTextsSafe} for one field. */
export async function assertShopperTextSafe(
    field: string,
    value: unknown,
    previous?: unknown,
    mcp?: McpRequestContext | null,
): Promise<void> {
    await assertShopperTextsSafe([{ field, value, previous }], mcp);
}

/**
 * The translation rows of a write as shopper texts: each listed field of each sent row, against the
 * stored row of the same locale (`stored`, keyed by locale). Field paths read `translations.<i>.<field>`.
 */
export function translationTexts(
    rows: ReadonlyArray<Record<string, unknown>> | null | undefined,
    fields: readonly string[],
    stored: ReadonlyMap<string, Record<string, unknown>>,
    prefix = "translations",
): ShopperText[] {
    const out: ShopperText[] = [];
    (rows ?? []).forEach((row, index) => {
        const previous = stored.get(String(row.locale));
        for (const field of fields) {
            if (!(field in row)) continue;
            out.push({ field: `${prefix}.${index}.${field}`, value: row[field], previous: previous?.[field] });
        }
    });
    return out;
}
