import { createHmac } from "node:crypto";

import { currentTenantId, currentTrx } from "#services/tenant_context";
import env from "#start/env";

/**
 * Pageview ingestion for the Audience report (`POST /api/v1/storefront/visits`). The storefront BFF
 * classifies the visit (device / OS / browser / traffic source) and forwards it; this module
 * re-checks it, sessionizes it, and writes it — a handful of indexed statements on the request
 * transaction, so RLS scopes every row to the shop.
 *
 * Privacy: the visitor cookie value is never stored, only a keyed hash scoped to the shop
 * ({@link visitorHash}); no IP, no raw User-Agent, no query string, no referrer URL.
 */

/** A visit closes after this much inactivity; the next pageview opens a new session. */
export const SESSION_TIMEOUT_MINUTES = 30;

export type DeviceType = "mobile" | "tablet" | "desktop";
export type SourceCategory = "direct" | "search" | "social" | "marketplace" | "campaign" | "referral";

export interface VisitInput {
    visitorId: string;
    path: string;
    source: SourceCategory;
    sourceName?: string | null;
    utmCampaign?: string | null;
    device: DeviceType;
    os: string;
    browser: string;
    screenWidth?: number | null;
    language?: string | null;
    orderKey?: string | null;
    userAgent?: string | null;
    /** The signed-in shopper's customer id (members); `null` for guests. */
    customerId: number | null;
    /** The product a product page shows, as the page reported it (checked against the shop). */
    productId?: number | null;
    /** Clock seam for tests; defaults to now. */
    at?: Date;
}

export type VisitOutcome = { recorded: true; sessionId: number; newSession: boolean } | { recorded: false; reason: "bot" };

/**
 * Defense in depth behind the BFF's own (fuller) bot filter: generic crawler / headless / HTTP
 * library tokens. A visit whose forwarded UA matches is dropped, even if the BFF let it through.
 */
const BOT_UA =
    /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|phantomjs|puppeteer|playwright|selenium|webdriver|python-|curl\/|wget|go-http-client|okhttp|axios|node-fetch|undici|libwww|scrapy|facebookexternalhit|whatsapp\//i;

/** Whether a forwarded User-Agent is a bot. A missing UA is not judged here (the BFF always sends one). */
export function isBotUserAgent(userAgent: string | null | undefined): boolean {
    if (userAgent === null || userAgent === undefined) return false;
    const ua = userAgent.trim();
    return ua.length < 12 || BOT_UA.test(ua);
}

/**
 * The path a report groups by: query string and fragment dropped (they can carry tokens or personal
 * data), percent-decoding undone, the `/en` locale prefix folded into the Persian path (one page,
 * one row), numeric segments collapsed to `:id` (`/account/orders/123` → `/account/orders/:id`),
 * trailing slash trimmed, capped at 255 chars.
 */
export function normalizePath(raw: string): string {
    let path = raw.split(/[?#]/)[0] ?? "/";
    try {
        path = decodeURIComponent(path);
    } catch {
        /** Malformed escapes keep their encoded form. */
    }
    if (!path.startsWith("/")) path = `/${path}`;
    path = path.replace(/\/{2,}/g, "/");
    if (path === "/en" || path.startsWith("/en/")) path = path.slice(3) || "/";
    path = path
        .split("/")
        .map((segment) => (/^\d+$/.test(segment) ? ":id" : segment))
        .join("/");
    if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
    return path.slice(0, 255) || "/";
}

/**
 * The product segment of a raw product-page path (`/product/<slug or id>`, `/en/product/…`), read
 * BEFORE {@link normalizePath} collapses all-digit segments to `:id` and cuts the path at 255 chars:
 * a product without a slug is served at `/product/<id>`, and an imported slug may be all digits.
 */
export function productSegment(raw: string): string | null {
    let path = raw.split(/[?#]/)[0] ?? "";
    try {
        path = decodeURIComponent(path);
    } catch {
        /** Malformed escapes keep their encoded form. */
    }
    const match = /^\/(?:en\/)?product\/([^/]+)\/?$/.exec(path.replace(/\/{2,}/g, "/"));
    const segment = match?.[1]?.trim() ?? "";
    return segment === "" || segment.length > 320 ? null : segment;
}

/**
 * The shop's product a pageview showed: the reported id when it is this shop's product, else the
 * path's segment as a slug (any locale), else as an id. One indexed lookup on the request
 * transaction (RLS-scoped, plus an explicit tenant predicate). `null` for any other page.
 */
async function resolveProductId(rawPath: string, reported: number | null | undefined): Promise<number | null> {
    const segment = productSegment(rawPath);
    if (!reported && segment === null) return null;
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    if (reported) {
        const row = await trx.rawQuery<{ rows: Array<{ id: string | number }> }>(
            "SELECT id FROM products WHERE tenant_id = ? AND id = ? AND deleted_at IS NULL",
            [tenant, reported],
        );
        if (row.rows[0]) return Number(row.rows[0].id);
        if (segment === null) return null;
    }
    const digits = /^\d{1,18}$/.test(segment!) ? segment! : null;
    const found = await trx.rawQuery<{ rows: Array<{ id: string | number }> }>(
        `SELECT p.id FROM products p
          WHERE p.tenant_id = ? AND p.deleted_at IS NULL
            AND (EXISTS (SELECT 1 FROM product_translations t WHERE t.product_id = p.id AND t.slug = ?)
                 OR p.id = ?::bigint)
          ORDER BY (p.id = ?::bigint) ASC
          LIMIT 1`,
        nullable([tenant, segment!, digits, digits]),
    );
    return found.rows[0] ? Number(found.rows[0].id) : null;
}

/** Whether a normalized path is a checkout step (the cart → checkout → success funnel). */
export function isCheckoutPath(path: string): boolean {
    return path === "/checkout" || path.startsWith("/checkout/");
}

/** Viewport-agnostic screen-width bucket (CSS px of the device screen). */
export function screenBucket(width: number | null | undefined): string | null {
    if (width === null || width === undefined || !Number.isFinite(width) || width <= 0) return null;
    if (width <= 480) return "xs";
    if (width <= 768) return "sm";
    if (width <= 1024) return "md";
    if (width <= 1440) return "lg";
    return "xl";
}

/** The primary language subtag of an `Accept-Language` value or BCP-47 tag (`fa-IR,fa;q=0.9` → `fa`). */
export function primaryLanguage(value: string | null | undefined): string | null {
    const first = value?.split(",")[0]?.split(";")[0]?.trim().toLowerCase() ?? "";
    const primary = first.split(/[-_]/)[0] ?? "";
    return /^[a-z]{2,3}$/.test(primary) ? primary : null;
}

/**
 * The stored visitor key: HMAC-SHA256 of `<tenant>:<cookie value>` under the app key, truncated to
 * 128 bits and shaped as a UUID. The database never holds the cookie value, and the same cookie on
 * two shops (impossible today — cookies are host-only) would still not link.
 */
export function visitorHash(tenantId: bigint | number, visitorId: string): string {
    const hex = createHmac("sha256", env.get("APP_KEY"))
        .update(`${String(tenantId)}:${visitorId}`)
        .digest("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Positional bindings that may hold SQL `NULL`. Knex types bindings as `StrictValues`, which omits
 * `null` although the pg driver binds it as `NULL`; this keeps the cast in one documented place.
 */
function nullable(values: Array<string | number | boolean | Date | null>): never {
    return values as never;
}

interface OpenSessionRow {
    id: string | number;
}

/**
 * Record one pageview: find the visitor's open session (last seen within
 * {@link SESSION_TIMEOUT_MINUTES}) and extend it, or open a new one carrying the entry dimensions;
 * append the pageview; link the order when this is the checkout success page. A per-visitor
 * transaction-scoped advisory lock serialises concurrent beacons from the same browser, so two tabs
 * opening at once never split one visit into two sessions.
 */
export async function recordVisit(input: VisitInput): Promise<VisitOutcome> {
    if (isBotUserAgent(input.userAgent)) return { recorded: false, reason: "bot" };

    const trx = currentTrx();
    const tenantId = currentTenantId();
    const at = input.at ?? new Date();
    const hash = visitorHash(tenantId, input.visitorId);
    const path = normalizePath(input.path);
    const checkout = isCheckoutPath(path);
    const cutoff = new Date(at.getTime() - SESSION_TIMEOUT_MINUTES * 60_000);

    await trx.rawQuery("SELECT pg_advisory_xact_lock(hashtextextended(?, ?))", [hash, String(tenantId)]);

    const open = await trx.rawQuery<{ rows: OpenSessionRow[] }>(
        `SELECT id FROM analytics_sessions
         WHERE tenant_id = ? AND visitor_hash = ? AND last_seen_at >= ?
         ORDER BY last_seen_at DESC LIMIT 1`,
        [String(tenantId), hash, cutoff],
    );

    let sessionId: number;
    let newSession = false;
    const existing = open.rows[0];
    if (existing) {
        sessionId = Number(existing.id);
        await trx.rawQuery(
            `UPDATE analytics_sessions
             SET last_seen_at = GREATEST(last_seen_at, ?), pageviews = pageviews + 1,
                 customer_id = COALESCE(customer_id, ?), reached_checkout = reached_checkout OR ?
             WHERE id = ?`,
            nullable([at, input.customerId, checkout, sessionId]),
        );
    } else {
        newSession = true;
        const inserted = await trx.rawQuery<{ rows: OpenSessionRow[] }>(
            `INSERT INTO analytics_sessions
                (tenant_id, visitor_hash, customer_id, started_at, last_seen_at, pageviews, landing_path, device, os,
                 browser, screen, language, source, source_name, utm_campaign, is_new_visitor, reached_checkout)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                 NOT EXISTS (SELECT 1 FROM analytics_sessions WHERE tenant_id = ? AND visitor_hash = ?), ?)
             RETURNING id`,
            nullable([
                String(tenantId),
                hash,
                input.customerId,
                at,
                at,
                path,
                input.device,
                input.os,
                input.browser,
                screenBucket(input.screenWidth),
                primaryLanguage(input.language),
                input.source,
                input.source === "direct" ? null : (input.sourceName ?? null),
                input.utmCampaign?.trim() || null,
                String(tenantId),
                hash,
                checkout,
            ]),
        );
        sessionId = Number(inserted.rows[0]!.id);
    }

    const productId = await resolveProductId(input.path, input.productId);
    await trx.rawQuery(
        "INSERT INTO analytics_events (tenant_id, session_id, occurred_at, path, product_id) VALUES (?, ?, ?, ?, ?)",
        nullable([String(tenantId), sessionId, at, path, productId]),
    );

    if (input.orderKey && path === "/checkout/success") {
        await linkOrder(sessionId, input.orderKey);
    }

    return { recorded: true, sessionId, newSession };
}

/**
 * Attribute the order the success page names to this visit (conversion + AOV per device). An order
 * is linked to at most one session (unique index); a reload in a later visit never moves it. The
 * lookup is RLS-scoped, so another shop's order key matches nothing. A staff order (placed from a
 * staff device, D21) is never linked: it is the owner testing the shop, not a conversion.
 */
async function linkOrder(sessionId: number, orderKey: string): Promise<void> {
    await currentTrx().rawQuery(
        // oxlint-disable-next-line raayti/orders-listed-scope -- single order by its key, from the checkout success page
        `UPDATE analytics_sessions s
         SET order_id = o.id, order_total = o.grand_total, reached_checkout = true
         FROM orders o
         WHERE s.id = ? AND s.order_id IS NULL
           AND o.order_key = ? AND o.deleted_at IS NULL AND NOT o.placed_by_staff
           AND NOT EXISTS (SELECT 1 FROM analytics_sessions x WHERE x.order_id = o.id)`,
        [sessionId, orderKey],
    );
}
