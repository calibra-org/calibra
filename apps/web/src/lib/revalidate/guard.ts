import { isTenantSlug, isTenantTag } from "#/lib/data/public/tags";

/**
 * The webhook body's shape and the tenant namespace rule. The API sends
 * `{ "tenant_slug": "electro", "tags": ["t:electro:catalog", "t:electro:product:812"], "id": "<uuid>" }`;
 * every tag must belong to the named shop (`t:{slug}` or `t:{slug}:…`), so a delivery for one shop
 * can never purge another's entries. Pure, unit-tested.
 */

/** The most tags one delivery may carry (the API coalesces a burst of writes into one delivery). */
export const MAX_TAGS = 256;

/** The largest body the receiver reads (bytes). */
export const MAX_BODY_BYTES = 64 * 1024;

export interface RevalidateDelivery {
    tenantSlug: string;
    tags: string[];
    id: string;
}

export type DeliveryFailure = "invalid-json" | "invalid-shape" | "foreign-tag";

/** Parse and check a verified body: the delivery, or why it is refused (nothing is revalidated then). */
export function readDelivery(body: string): { ok: true; delivery: RevalidateDelivery } | { ok: false; reason: DeliveryFailure } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        return { ok: false, reason: "invalid-json" };
    }
    if (typeof parsed !== "object" || parsed === null) return { ok: false, reason: "invalid-shape" };
    const { tenant_slug: slug, tags, id } = parsed as Record<string, unknown>;
    if (typeof slug !== "string" || !isTenantSlug(slug) || slug === "__shell__") return { ok: false, reason: "invalid-shape" };
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) return { ok: false, reason: "invalid-shape" };
    if (!Array.isArray(tags) || tags.length === 0 || tags.length > MAX_TAGS) return { ok: false, reason: "invalid-shape" };
    if (!tags.every((tag): tag is string => typeof tag === "string")) return { ok: false, reason: "invalid-shape" };
    if (!tags.every((tag) => isTenantTag(slug, tag))) return { ok: false, reason: "foreign-tag" };
    return { ok: true, delivery: { tenantSlug: slug, tags: [...new Set(tags)], id } };
}
