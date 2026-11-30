import db from "@adonisjs/lucid/services/db";
import { randomUUID } from "node:crypto";

import { TEST_TENANT_ID } from "#tests/helpers/tenant";

/** One synthetic visit for the Audience specs (defaults: a guest's one-page mobile visit, now). */
export interface SeedVisit {
    tenantId?: number;
    visitorHash?: string;
    customerId?: number | null;
    startedAt?: Date;
    device?: "mobile" | "tablet" | "desktop";
    os?: string;
    browser?: string;
    screen?: string | null;
    language?: string | null;
    source?: string;
    sourceName?: string | null;
    campaign?: string | null;
    isNew?: boolean;
    checkout?: boolean;
    orderId?: number | null;
    orderTotal?: number | null;
    paths?: string[];
}

/** Insert visits + their pageviews straight into the raw tables (admin connection, explicit tenant). */
export async function seedVisits(visits: SeedVisit[]): Promise<number[]> {
    const admin = db.connection("postgres_admin");
    const ids: number[] = [];
    for (const v of visits) {
        const startedAt = v.startedAt ?? new Date();
        const paths = v.paths ?? ["/"];
        const [row] = (await admin
            .table("analytics_sessions")
            .insert({
                tenant_id: v.tenantId ?? TEST_TENANT_ID,
                visitor_hash: v.visitorHash ?? randomUUID(),
                customer_id: v.customerId ?? null,
                started_at: startedAt,
                last_seen_at: new Date(startedAt.getTime() + (paths.length - 1) * 60_000),
                pageviews: paths.length,
                landing_path: paths[0],
                device: v.device ?? "mobile",
                os: v.os ?? "android",
                browser: v.browser ?? "chrome",
                screen: v.screen === undefined ? "xs" : v.screen,
                language: v.language === undefined ? "fa" : v.language,
                source: v.source ?? "direct",
                source_name: v.sourceName ?? null,
                utm_campaign: v.campaign ?? null,
                is_new_visitor: v.isNew ?? true,
                reached_checkout: v.checkout ?? false,
                order_id: v.orderId ?? null,
                order_total: v.orderTotal ?? null,
            })
            .returning("id")) as Array<{ id: string | number }>;
        const id = Number(row!.id);
        ids.push(id);
        await admin.table("analytics_events").insert(
            paths.map((path, index) => ({
                tenant_id: v.tenantId ?? TEST_TENANT_ID,
                session_id: id,
                occurred_at: new Date(startedAt.getTime() + index * 60_000),
                path,
            })),
        );
    }
    return ids;
}

/** Wipe every Audience table (raw + rollup), all tenants. */
export async function clearAudience(): Promise<void> {
    const admin = db.connection("postgres_admin");
    await admin.from("analytics_events").delete();
    await admin.from("analytics_sessions").delete();
    await admin.from("analytics_daily").delete();
}
