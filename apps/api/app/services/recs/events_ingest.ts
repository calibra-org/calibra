import { SESSION_TIMEOUT_MINUTES, visitorHash } from "#services/audience/visit_ingest";
import {
    REC_EVENT_KIND,
    REC_SOURCE,
    REC_WIDGET,
    type RecEventKindKey,
    type RecSourceKey,
    type RecWidgetKey,
} from "#services/recs/codes";
import { assignVisitorArm, isPersonalizationActive, type RecBeaconVariant, REC_VARIANT } from "#services/recs/rollout";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * Recommendation measurement from the storefront's signed beacon (`POST /storefront/rec-events`,
 * `docs/recommendations.md` §5.3, §7.2, D10):
 *
 * - **Impressions** are only counted, never stored per visitor: one upsert per (Tehran day, widget,
 *   source, variant) into `rec_daily` (`impressions`, and `viewable` once at least half the section
 *   was on screen for a second).
 * - **Clicks and adds** become `rec_events` rows (no visitor hash; the visit's session id for
 *   same-visit attribution, the customer id for erasure) and bump the same `rec_daily` row.
 * - **The visit's arm and outcome.** The arm is never taken from the browser: it is derived here
 *   from the signed visitor id (`assignVisitorArm`, GPC / DNT forwarded by the BFF) and written only
 *   while personalization is live for the shop and the visitor is analysed. The first arm of a visit
 *   stays (`rec_variant`); eligibility only ever turns on (`rec_eligible`), so the visit in which a
 *   shopper becomes eligible counts. The browser's `eligible` is a hint, the only part it sends.
 *   `cart_adds` counts the visit's adds to cart, the experiment's primary outcome.
 *
 * Everything runs on the request transaction (RLS). A beacon from a visit the API has not seen yet
 * (no open session) still counts its impressions and clicks; it only lacks the visit link.
 */

export interface RecImpression {
    widget: RecWidgetKey;
    source: RecSourceKey;
    variant: RecBeaconVariant;
    viewable: boolean;
}

export interface RecEvent {
    kind: RecEventKindKey;
    widget: RecWidgetKey;
    source: RecSourceKey;
    variant: RecBeaconVariant;
    productId: number;
    position: number | null;
    requestId: string | null;
}

export interface RecBeacon {
    visitorId: string | null;
    customerId: number | null;
    /** The browser sent GPC / DNT (forwarded by the BFF): never analysed. */
    noTracking: boolean;
    /** The page reported that a personal widget had enough items (`null`: no arm part in the beacon). */
    eligibleHint: boolean | null;
    impressions: RecImpression[];
    events: RecEvent[];
    cartAdds: number;
    now: Date;
}

export interface RecBeaconResult {
    impressions: number;
    events: number;
    sessionId: number | null;
}

const TEHRAN_DAY = "(?::timestamptz AT TIME ZONE 'Asia/Tehran')::date";

/** The visitor's open session (last pageview within the session timeout), if any. */
async function openSession(visitorId: string, now: Date): Promise<number | null> {
    const tenantId = currentTenantId();
    const rows = await currentTrx().rawQuery<{ rows: Array<{ id: string | number }> }>(
        `SELECT id FROM analytics_sessions
          WHERE tenant_id = ? AND visitor_hash = ? AND last_seen_at >= ?
          ORDER BY last_seen_at DESC LIMIT 1`,
        [String(tenantId), visitorHash(tenantId, visitorId), new Date(now.getTime() - SESSION_TIMEOUT_MINUTES * 60_000)],
    );
    const row = rows.rows[0];
    return row ? Number(row.id) : null;
}

/** Add to one `rec_daily` row (created on first use). */
async function bumpDaily(
    key: { widget: RecWidgetKey; source: RecSourceKey; variant: RecBeaconVariant },
    counts: { impressions?: number; viewable?: number; clicks?: number; adds?: number },
    now: Date,
): Promise<void> {
    const values = [counts.impressions ?? 0, counts.viewable ?? 0, counts.clicks ?? 0, counts.adds ?? 0];
    await currentTrx().rawQuery(
        `INSERT INTO rec_daily (tenant_id, day, widget, source, variant, impressions, viewable, clicks, adds)
         VALUES (?, ${TEHRAN_DAY}, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, day, widget, source, variant) DO UPDATE SET
            impressions = rec_daily.impressions + EXCLUDED.impressions,
            viewable = rec_daily.viewable + EXCLUDED.viewable,
            clicks = rec_daily.clicks + EXCLUDED.clicks,
            adds = rec_daily.adds + EXCLUDED.adds`,
        [String(currentTenantId()), now, REC_WIDGET[key.widget], REC_SOURCE[key.source], REC_VARIANT[key.variant], ...values],
    );
}

/** Record one beacon (tenant context required). */
export async function recordRecBeacon(beacon: RecBeacon): Promise<RecBeaconResult> {
    const trx = currentTrx();
    const tenant = String(currentTenantId());
    const sessionId = beacon.visitorId ? await openSession(beacon.visitorId, beacon.now) : null;

    /** Impressions grouped per rollup row first: one statement per row, not per section. */
    const grouped = new Map<string, { key: RecImpression; impressions: number; viewable: number }>();
    for (const impression of beacon.impressions) {
        const id = `${impression.widget}:${impression.source}:${impression.variant}`;
        const entry = grouped.get(id) ?? { key: impression, impressions: 0, viewable: 0 };
        entry.impressions += 1;
        if (impression.viewable) entry.viewable += 1;
        grouped.set(id, entry);
    }
    for (const entry of grouped.values()) {
        await bumpDaily(entry.key, { impressions: entry.impressions, viewable: entry.viewable }, beacon.now);
    }

    let recorded = 0;
    for (const event of beacon.events) {
        const inserted = await trx.rawQuery<{ rows: unknown[] }>(
            `INSERT INTO rec_events (tenant_id, occurred_at, kind, widget, source, variant, position, product_id, request_id, session_id, customer_id)
             SELECT ?, ?, ?, ?, ?, ?, ?, p.id, ?, ?, ?
               FROM products p WHERE p.tenant_id = ? AND p.id = ?
             RETURNING id`,
            [
                tenant,
                beacon.now,
                REC_EVENT_KIND[event.kind],
                REC_WIDGET[event.widget],
                REC_SOURCE[event.source],
                REC_VARIANT[event.variant],
                event.position,
                event.requestId,
                sessionId,
                beacon.customerId,
                tenant,
                event.productId,
            ] as never,
        );
        /** A product this shop does not have is not counted at all. */
        if (inserted.rows.length === 0) continue;
        recorded += 1;
        await bumpDaily(event, event.kind === "click" ? { clicks: 1 } : { adds: 1 }, beacon.now);
    }

    if (sessionId !== null) {
        if (beacon.eligibleHint !== null) {
            const arm = assignVisitorArm({ visitorId: beacon.visitorId, noTracking: beacon.noTracking });
            if (arm.analyzed && (await isPersonalizationActive())) {
                await trx.rawQuery(
                    `UPDATE analytics_sessions
                        SET rec_variant = COALESCE(rec_variant, ?), rec_eligible = COALESCE(rec_eligible, false) OR ?
                      WHERE id = ? AND tenant_id = ?`,
                    [REC_VARIANT[arm.variant], beacon.eligibleHint, sessionId, tenant],
                );
            }
        }
        if (beacon.cartAdds > 0) {
            await trx.rawQuery(
                "UPDATE analytics_sessions SET cart_adds = LEAST(32767, cart_adds + ?) WHERE id = ? AND tenant_id = ?",
                [beacon.cartAdds, sessionId, tenant],
            );
        }
    }
    return { impressions: beacon.impressions.length, events: recorded, sessionId };
}
