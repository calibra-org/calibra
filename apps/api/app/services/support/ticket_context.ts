import type SupportTicket from "#models/support_ticket";
import { ActorDirectory } from "#services/members/actor_directory";
import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { adminShopUrl } from "#services/platform/admin_url";
import { shopUrlFor } from "#services/platform/shop_url";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import env from "#start/env";

/**
 * The console's shop sidebar next to a ticket (`docs/support.md` §3 "Right: shop context sidebar"),
 * built on the ticket's shop transaction (`postgres_admin` with an explicit `tenant_id` filter): the
 * plan and subscription, domains with TLS / DNS, payment gateways, the last 7 days of orders, the
 * members, previous tickets with their rating, recent shop audit rows, an error-tracker link and the
 * quick actions (sign in as the requester only while temporary access is granted).
 */

const iso = (value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/** The error tracker's home, from `GLITCHTIP_DSN` (`https://key@host/1` → `https://host/`), or `null`. */
export function errorsUrl(dsn: string | null | undefined): string | null {
    if (!dsn) return null;
    try {
        const url = new URL(dsn);
        return `${url.protocol}//${url.host}/`;
    } catch {
        return null;
    }
}

/** `PlatformSupportTicketContext`. */
export async function ticketContext(ticket: SupportTicket, operator: { role: string }) {
    const trx = currentTrx();
    const tenantId = Number(currentTenantId());
    const shop = (await trx
        .from("tenants as t")
        .leftJoin("plans as p", "p.id", "t.plan_id")
        .where("t.id", tenantId)
        .select(
            "t.id",
            "t.name",
            "t.slug",
            "t.status",
            "t.created_at",
            "t.health_score",
            "t.health_band",
            "p.key as plan_key",
            "p.name as plan_name",
        )
        .first()) as Record<string, unknown>;
    const subscription = (await trx
        .from("subscriptions")
        .where("tenant_id", tenantId)
        .orderBy("id", "desc")
        .select("status", "trial_ends_at", "current_period_end", "cancel_at_period_end")
        .first()) as Record<string, unknown> | null;
    const domains = (await trx
        .from("tenant_domains")
        .where("tenant_id", tenantId)
        .orderBy([
            { column: "is_primary", order: "desc" },
            { column: "id", order: "asc" },
        ])
        .select("domain", "kind", "is_primary", "dns_status", "tls_status", "cert_expires_at", "last_check_error")) as Array<
        Record<string, unknown>
    >;
    const gateways = (await trx
        .from("payment_gateways")
        .where("tenant_id", tenantId)
        .orderBy("ordering", "asc")
        .select("code", "enabled")) as Array<{ code: string; enabled: boolean }>;
    const failures = (await trx
        .from("payment_attempts")
        .where("tenant_id", tenantId)
        .where("created_at", ">", new Date(Date.now() - 7 * 86_400_000))
        .groupBy("gateway_code_snapshot")
        .select(
            "gateway_code_snapshot as gateway_code",
            trx.raw("count(*)::int as total"),
            trx.raw("count(*) filter (where status = 'failed')::int as failed"),
        )) as Array<{ gateway_code: string; total: number; failed: number }>;
    const failureOf = new Map(failures.map((row) => [row.gateway_code, row]));
    const orders = (await trx
        .from("orders")
        .whereRaw(ORDER_LISTED_SQL)
        .where("tenant_id", tenantId)
        .whereNull("deleted_at")
        .whereIn("status", ["processing", "completed", "on_hold"])
        .where("created_at", ">", new Date(Date.now() - 7 * 86_400_000))
        .select(trx.raw("count(*)::int as count"), trx.raw("coalesce(sum(grand_total), 0)::bigint as gmv"))
        .first()) as { count: number; gmv: string | number } | null;
    const memberRows = (await trx
        .from("users")
        .where("tenant_id", tenantId)
        .whereIn("role", ["owner", "admin", "staff"])
        .whereNull("deleted_at")
        .orderBy("id", "asc")
        .limit(50)
        .select("id", "role")) as Array<{ id: number | string; role: string }>;
    const labels = await ActorDirectory.labels(
        tenantId,
        memberRows.map((row) => Number(row.id)),
        trx,
    );
    const previous = (await trx
        .from("support_tickets")
        .where("tenant_id", tenantId)
        .whereNot("id", Number(ticket.id))
        .orderBy("created_at", "desc")
        .limit(10)
        .select("id", "number", "subject", "status", "csat_score", "created_at")) as Array<Record<string, unknown>>;
    const audit = (await trx
        .from("admin_audit_log")
        .where("tenant_id", tenantId)
        .orderBy("occurred_at", "desc")
        .limit(15)
        .select("action", "entity_kind", "entity_id", "actor_user_id", "occurred_at")) as Array<Record<string, unknown>>;

    const requesterId = ticket.requesterUserId === null ? null : Number(ticket.requesterUserId);
    const accessUntil =
        ticket.accessGrantedUntil && ticket.accessGrantedUntil.toMillis() > Date.now() ? ticket.accessGrantedUntil : null;
    const requesterLive = requesterId !== null && memberRows.some((row) => Number(row.id) === requesterId);
    let impersonationReason: "no_grant" | "requester_gone" | null = null;
    if (!accessUntil) impersonationReason = "no_grant";
    else if (!requesterLive) impersonationReason = "requester_gone";
    const slug = String(shop?.slug ?? "");

    return {
        shop: {
            id: tenantId,
            name: String(shop?.name ?? ""),
            slug,
            status: String(shop?.status ?? ""),
            created_at: iso(shop?.created_at),
            plan: shop?.plan_key ? { key: String(shop.plan_key), name: String(shop.plan_name ?? shop.plan_key) } : null,
            subscription: subscription
                ? {
                      status: String(subscription.status),
                      trial_ends_at: iso(subscription.trial_ends_at),
                      current_period_end: iso(subscription.current_period_end),
                      cancel_at_period_end: subscription.cancel_at_period_end === true,
                  }
                : null,
            health:
                shop?.health_score === null || shop?.health_score === undefined
                    ? null
                    : { score: Number(shop.health_score), band: shop.health_band === null ? null : String(shop.health_band) },
            storefront_url: slug ? shopUrlFor(slug) : null,
            admin_url: slug ? adminShopUrl(slug) : null,
        },
        domains: domains.map((row) => ({
            domain: String(row.domain),
            kind: String(row.kind),
            is_primary: row.is_primary === true,
            dns_status: row.dns_status === null ? null : String(row.dns_status),
            tls_status: row.tls_status === null ? null : String(row.tls_status),
            cert_expires_at: iso(row.cert_expires_at),
            last_check_error: row.last_check_error === null ? null : String(row.last_check_error),
        })),
        gateways: gateways.map((row) => {
            const stats = failureOf.get(row.code);
            return {
                code: row.code,
                enabled: row.enabled,
                attempts_7d: stats ? Number(stats.total) : 0,
                failed_7d: stats ? Number(stats.failed) : 0,
            };
        }),
        orders_7d: { count: Number(orders?.count ?? 0), gmv: Number(orders?.gmv ?? 0) },
        members: memberRows.map((row) => {
            const label = labels.get(Number(row.id));
            return {
                user_id: Number(row.id),
                name: label?.name ?? label?.label ?? null,
                role: row.role,
                is_requester: Number(row.id) === requesterId,
            };
        }),
        previous_tickets: previous.map((row) => ({
            id: Number(row.id),
            number: Number(row.number),
            subject: String(row.subject),
            status: String(row.status),
            csat_score: row.csat_score === null ? null : Number(row.csat_score),
            created_at: iso(row.created_at),
        })),
        audit: audit.map((row) => ({
            action: String(row.action),
            entity_kind: String(row.entity_kind),
            entity_id: row.entity_id === null ? null : Number(row.entity_id),
            actor_user_id: row.actor_user_id === null ? null : Number(row.actor_user_id),
            occurred_at: iso(row.occurred_at),
        })),
        errors_url: errorsUrl(env.get("GLITCHTIP_DSN")),
        actions: {
            impersonate: {
                allowed: impersonationReason === null,
                reason: impersonationReason,
                target_user_id: requesterLive ? requesterId : null,
                until: accessUntil ? accessUntil.toUTC().toISO() : null,
            },
            extend_trial: operator.role === "owner" && subscription?.status === "trialing",
        },
    };
}
