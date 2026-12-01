import logger from "@adonisjs/core/services/logger";
import db from "@adonisjs/lucid/services/db";

import { storefrontConfig } from "#config/storefront";
import { recordStorefrontRevalidate } from "#services/metrics/domain_metrics";

import { signRevalidateBody, REVALIDATE_SIGNATURE_HEADER } from "./signature.js";
import { isValidShopSlug } from "./tags.js";

/** One webhook delivery: the tags of one shop, with a unique id the receiver uses against replays. */
export interface RevalidatePayload {
    id: string;
    tenantSlug: string;
    tags: string[];
}

/** How a delivery ended: done, worth retrying later, or refused for good. */
export type DeliveryOutcome = "sent" | "retry" | "rejected" | "skipped";

/** The HTTP hop, swappable by specs (`setRevalidateTransport`). */
export type RevalidateTransport = (
    url: string,
    init: { headers: Record<string, string>; body: string; timeoutMs: number },
) => Promise<{ status: number }>;

const fetchTransport: RevalidateTransport = async (url, init) => {
    const response = await fetch(url, {
        method: "POST",
        headers: init.headers,
        body: init.body,
        signal: AbortSignal.timeout(init.timeoutMs),
        redirect: "manual",
    });
    await response.body?.cancel();
    return { status: response.status };
};

let transport: RevalidateTransport = fetchTransport;

/** Test seam: route deliveries through `next` (pass `null` to restore real HTTP). */
export function setRevalidateTransport(next: RevalidateTransport | null): void {
    transport = next ?? fetchTransport;
}

/** Whether the webhook is configured (URL and secret both set). */
export function revalidateEnabled(): boolean {
    return storefrontConfig.revalidate.url !== null && storefrontConfig.revalidate.secret !== null;
}

/** Slugs are immutable after provisioning, so id → slug is memoised for the life of the process. */
const slugs = new Map<string, string>();

/**
 * The shop slug for a tenant id, read on the control-plane connection (the `tenants` table is
 * global; this runs after commit, outside any tenant transaction). `null` when the tenant is gone.
 */
/** Forget memoised slugs (specs reuse tenant ids across files with different slugs). */
export function clearTenantSlugs(): void {
    slugs.clear();
}

export async function slugForTenant(tenantId: string | number | bigint): Promise<string | null> {
    const key = String(tenantId);
    const known = slugs.get(key);
    if (known) return known;
    const row = (await db.connection("postgres_admin").from("tenants").where("id", key).select("slug").first()) as
        | { slug: string }
        | undefined;
    if (!row || !isValidShopSlug(row.slug)) return null;
    slugs.set(key, row.slug);
    return row.slug;
}

/** Retry on transport errors, 5xx, 408 and 429; any other non-2xx is a contract or secret mismatch. */
function classify(status: number): DeliveryOutcome {
    if (status >= 200 && status < 300) return "sent";
    if (status >= 500 || status === 408 || status === 429) return "retry";
    return "rejected";
}

/**
 * POST one signed revalidation to the web receiver. Body: `{ id, tenant_slug, tags }`; header
 * `x-calibra-signature: t=<unix>,v1=<hex HMAC-SHA256(secret, t + "." + body)>`. Signed at send time,
 * so a retry hours later still lands inside the receiver's ±300 s window (the `id` stays the same,
 * so the receiver's replay guard drops a duplicate of a POST that did land). Never throws.
 */
export async function deliverRevalidation(payload: RevalidatePayload): Promise<DeliveryOutcome> {
    const { url, secret, timeoutMs } = storefrontConfig.revalidate;
    if (url === null || secret === null || payload.tags.length === 0) {
        recordStorefrontRevalidate("skipped");
        return "skipped";
    }
    const body = JSON.stringify({ id: payload.id, tenant_slug: payload.tenantSlug, tags: payload.tags });
    const timestamp = Math.floor(Date.now() / 1000);
    let outcome: DeliveryOutcome;
    try {
        const { status } = await transport(url, {
            headers: {
                "content-type": "application/json",
                [REVALIDATE_SIGNATURE_HEADER]: signRevalidateBody(body, secret, timestamp),
            },
            body,
            timeoutMs,
        });
        outcome = classify(status);
        if (outcome !== "sent") {
            logger.warn({ status, id: payload.id, tenant: payload.tenantSlug }, "storefront revalidation not accepted");
        }
    } catch (error) {
        logger.warn({ err: error, id: payload.id, tenant: payload.tenantSlug }, "storefront revalidation failed");
        outcome = "retry";
    }
    recordStorefrontRevalidate(outcome);
    return outcome;
}
