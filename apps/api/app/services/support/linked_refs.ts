import type { HttpContext } from "@adonisjs/core/http";
import type { QueryClientContract } from "@adonisjs/lucid/types/database";

import { SupportRuleException } from "#exceptions/domain_exceptions";
import { ORDER_LISTED_O_SQL, ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { SUPPORT_LIMITS } from "#services/support/ticket_rules";

/**
 * Records a ticket points at (`docs/support.md` §2 step 6): stored as `{kind, id}` refs, never copies,
 * so a chip always shows the record as it is now. On write every ref must name a record of this shop;
 * on read each resolves to a short label (or `exists: false` once the record is gone).
 */

export const LINKED_REF_KINDS = ["order", "product", "customer", "payment", "domain", "page", "return"] as const;
export type LinkedRefKind = (typeof LINKED_REF_KINDS)[number];

export interface LinkedRef {
    kind: LinkedRefKind;
    id: number;
}

export interface ResolvedRef extends LinkedRef {
    label: string | null;
    exists: boolean;
}

export function isLinkedRefKind(value: unknown): value is LinkedRefKind {
    return typeof value === "string" && (LINKED_REF_KINDS as readonly string[]).includes(value);
}

/** `order:123` → `{ kind: "order", id: 123 }`, else `null`. */
export function parseRef(value: string | null | undefined): LinkedRef | null {
    const match = /^([a-z]+):([1-9][0-9]{0,17})$/.exec((value ?? "").trim());
    if (!match || !isLinkedRefKind(match[1])) return null;
    const id = Number(match[2]);
    return Number.isSafeInteger(id) ? { kind: match[1], id } : null;
}

/** The stored refs of a ticket's `linked_refs` column (junk dropped). */
export function storedRefs(value: unknown): LinkedRef[] {
    if (!Array.isArray(value)) return [];
    return value
        .filter((ref): ref is LinkedRef => !!ref && isLinkedRefKind(ref.kind) && Number.isSafeInteger(Number(ref.id)))
        .map((ref) => ({ kind: ref.kind, id: Number(ref.id) }));
}

/** Deduplicates refs, keeping the first of each `kind:id`. */
export function dedupeRefs(refs: readonly LinkedRef[]): LinkedRef[] {
    const seen = new Set<string>();
    const out: LinkedRef[] = [];
    for (const ref of refs) {
        const key = `${ref.kind}:${ref.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: ref.kind, id: ref.id });
    }
    return out;
}

/** Labels of each ref kind, keyed by id, read on `client` with an explicit tenant filter. */
async function labelsOf(
    client: QueryClientContract,
    tenantId: string,
    kind: LinkedRefKind,
    ids: number[],
): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    if (ids.length === 0) return out;
    let rows: Array<{ id: number | string; label: string | number | null }> = [];
    switch (kind) {
        case "order":
            rows = await client
                .from("orders")
                .whereRaw(ORDER_LISTED_SQL)
                .where("tenant_id", tenantId)
                .whereIn("id", ids)
                .whereNull("deleted_at")
                .select("id", client.raw("'#' || order_number as label"));
            break;
        case "product":
            rows = await client
                .from("products as p")
                .leftJoin("product_translations as t", (join) => {
                    join.on("t.product_id", "p.id").andOnVal("t.locale", "fa");
                })
                .where("p.tenant_id", tenantId)
                .whereIn("p.id", ids)
                .whereNull("p.deleted_at")
                .select("p.id", "t.name as label");
            break;
        case "customer":
            rows = await client
                .from("users")
                .where("tenant_id", tenantId)
                .whereIn("id", ids)
                .where("role", "customer")
                .whereNull("deleted_at")
                .select("id", client.raw("coalesce(nullif(trim(display_name), ''), email, phone) as label"));
            break;
        case "payment":
            rows = await client
                .from("payment_attempts as a")
                .leftJoin("orders as o", "o.id", "a.order_id")
                .where("a.tenant_id", tenantId)
                .whereIn("a.id", ids)
                /** The payment of an unpaid sales invoice is a real record, but its order has no number to show yet. */
                .select("a.id", client.raw(`CASE WHEN ${ORDER_LISTED_O_SQL} THEN '#' || o.order_number END as label`));
            break;
        case "domain":
            rows = await client
                .from("tenant_domains")
                .where("tenant_id", tenantId)
                .whereIn("id", ids)
                .select("id", "domain as label");
            break;
        case "page":
            rows = await client
                .from("shop_pages as p")
                .leftJoin("shop_page_translations as t", (join) => {
                    join.on("t.page_id", "p.id").andOnVal("t.locale", "fa");
                })
                .where("p.tenant_id", tenantId)
                .whereIn("p.id", ids)
                .whereNull("p.deleted_at")
                .select("p.id", client.raw("coalesce(nullif(trim(t.title), ''), p.slug) as label"));
            break;
        case "return":
            rows = await client
                .from("return_requests")
                .where("tenant_id", tenantId)
                .whereIn("id", ids)
                .select("id", client.raw("'#' || return_number as label"));
            break;
    }
    for (const row of rows) out.set(Number(row.id), row.label === null ? "" : String(row.label));
    return out;
}

/** Resolves refs to labels; a missing record stays in the list with `exists: false`. */
export async function resolveRefs(
    client: QueryClientContract,
    tenantId: bigint | number | string,
    refs: readonly LinkedRef[],
): Promise<ResolvedRef[]> {
    const byKind = new Map<LinkedRefKind, number[]>();
    for (const ref of refs) byKind.set(ref.kind, [...(byKind.get(ref.kind) ?? []), ref.id]);
    const labels = new Map<LinkedRefKind, Map<number, string>>();
    for (const [kind, ids] of byKind) labels.set(kind, await labelsOf(client, String(tenantId), kind, [...new Set(ids)]));
    return refs.map((ref) => {
        const found = labels.get(ref.kind)?.get(ref.id);
        return { ...ref, label: found === undefined ? null : found || null, exists: found !== undefined };
    });
}

/** 422 `E_SUPPORT_REF`: a linked record that is not this shop's (or no longer exists). */
export function unknownRef(ctx: HttpContext | null, ref: LinkedRef): SupportRuleException {
    const message = ctx
        ? ctx.i18n.t("messages.support.errors.ref_unknown", {}, "A linked record could not be found.")
        : "A linked record could not be found.";
    return new SupportRuleException("E_SUPPORT_REF", message, 422, {
        kind: ref.kind,
        id: ref.id,
        max: SUPPORT_LIMITS.linkedRefsMax,
    });
}

/** Validates refs for a write: deduplicated, capped, and each one a live record of this shop. */
export async function validateRefs(
    ctx: HttpContext | null,
    client: QueryClientContract,
    tenantId: bigint | number | string,
    refs: readonly LinkedRef[],
): Promise<LinkedRef[]> {
    const unique = dedupeRefs(refs).slice(0, SUPPORT_LIMITS.linkedRefsMax);
    const resolved = await resolveRefs(client, tenantId, unique);
    const missing = resolved.find((ref) => !ref.exists);
    if (missing) throw unknownRef(ctx, missing);
    return unique;
}
