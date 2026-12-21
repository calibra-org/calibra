import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";
import { createHash } from "node:crypto";

import { AUDIENCE_TZ, rollupAudience, VITALS_RETENTION_DAYS } from "#services/audience/rollup";
import { normalizePath } from "#services/audience/visit_ingest";
import { pageTypeOf, rateVital, type VitalMetric } from "#services/audience/vitals";

/**
 * LOCAL DEV ONLY — synthetic Audience traffic for the demo shops (`dev:audience-backfill`), so the
 * Analytics → Audience report can be looked at with realistic numbers before real visitors exist.
 *
 * The mix is Iranian-realistic: ~80% mobile, mostly Android (Chrome, Samsung Internet, Instagram's
 * in-app browser), Instagram / Telegram / Torob / Google as the big sources, Persian-language
 * browsers, a busier Thursday evening / Friday, and one SMS campaign spike. It is consistent with
 * the shop's own demo orders: every order in the window gets the visit that placed it (same day,
 * the order's customer as a member, its total as revenue), so conversion and AOV per device are
 * the real orders' numbers. Rows are flagged `synthetic`, re-runs replace only synthetic rows, and
 * real collected visits are never touched. Pageviews of the last 30 days also get synthetic Web
 * Vitals (lognormal per device and page type, slowly improving over the window; metric ids start
 * with `demo-`, which is how a re-run finds and replaces them).
 */

/** A tiny deterministic PRNG (mulberry32) so a re-run for the same shop draws the same traffic. */
export function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

type Weighted<T> = Array<[T, number]>;

function pick<T>(rand: () => number, options: Weighted<T>): T {
    const total = options.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = rand() * total;
    for (const [value, weight] of options) {
        roll -= weight;
        if (roll <= 0) return value;
    }
    return options[options.length - 1]![0];
}

type Device = "mobile" | "tablet" | "desktop";

const DEVICES: Weighted<Device> = [
    ["mobile", 80],
    ["desktop", 16],
    ["tablet", 4],
];

const OS_BY_DEVICE: Record<Device, Weighted<string>> = {
    mobile: [
        ["android", 83],
        ["ios", 17],
    ],
    tablet: [
        ["android", 58],
        ["ios", 42],
    ],
    desktop: [
        ["windows", 79],
        ["macos", 11],
        ["linux", 7],
        ["other", 3],
    ],
};

const BROWSER_BY_OS: Record<string, Weighted<string>> = {
    android: [
        ["chrome", 68],
        ["samsung", 12],
        ["other", 12],
        ["firefox", 4],
        ["opera", 4],
    ],
    ios: [
        ["safari", 70],
        ["other", 18],
        ["chrome", 12],
    ],
    windows: [
        ["chrome", 72],
        ["firefox", 14],
        ["edge", 10],
        ["opera", 4],
    ],
    macos: [
        ["safari", 52],
        ["chrome", 42],
        ["firefox", 6],
    ],
    linux: [
        ["firefox", 55],
        ["chrome", 45],
    ],
    other: [["chrome", 100]],
};

const SCREEN_BY_DEVICE: Record<Device, Weighted<string>> = {
    mobile: [
        ["xs", 94],
        ["sm", 6],
    ],
    tablet: [
        ["sm", 35],
        ["md", 65],
    ],
    desktop: [
        ["md", 6],
        ["lg", 56],
        ["xl", 38],
    ],
};

const LANGUAGES: Weighted<string> = [
    ["fa", 92],
    ["en", 6],
    ["ar", 1],
    ["tr", 1],
];

interface SourcePick {
    source: string;
    name: string | null;
    campaign?: string;
}

/** Mobile visits come from Instagram / Telegram far more; desktop visits from search and typed URLs. */
const SOURCES: Record<"mobile" | "desktop", Weighted<SourcePick>> = {
    mobile: [
        [{ source: "direct", name: null }, 24],
        [{ source: "social", name: "instagram" }, 25],
        [{ source: "social", name: "telegram" }, 10],
        [{ source: "social", name: "whatsapp" }, 2],
        [{ source: "social", name: "aparat" }, 1],
        [{ source: "search", name: "google" }, 15],
        [{ source: "search", name: "bing" }, 0.5],
        [{ source: "marketplace", name: "torob" }, 10],
        [{ source: "marketplace", name: "emalls" }, 2],
        [{ source: "marketplace", name: "digikala" }, 1],
        [{ source: "campaign", name: "sms", campaign: "weekly-offers" }, 4],
        [{ source: "campaign", name: "email", campaign: "newsletter" }, 1],
        [{ source: "referral", name: "virgool.io" }, 1],
    ],
    desktop: [
        [{ source: "direct", name: null }, 34],
        [{ source: "search", name: "google" }, 30],
        [{ source: "search", name: "bing" }, 2],
        [{ source: "search", name: "yandex" }, 1],
        [{ source: "social", name: "telegram" }, 8],
        [{ source: "social", name: "instagram" }, 5],
        [{ source: "marketplace", name: "torob" }, 10],
        [{ source: "marketplace", name: "emalls" }, 3],
        [{ source: "campaign", name: "email", campaign: "newsletter" }, 3],
        [{ source: "referral", name: "zoomit.ir" }, 3],
        [{ source: "referral", name: "virgool.io" }, 1],
    ],
};

/** Hour-of-day weights (Tehran): quiet nights, a lunch bump, the evening peak 20:00–23:00. */
const HOURS: Weighted<number> = Array.from({ length: 24 }, (_, hour): [number, number] => {
    if (hour < 7) return [hour, hour < 2 ? 2.5 : 0.6];
    if (hour < 12) return [hour, 2 + (hour - 7) * 0.6];
    if (hour < 17) return [hour, 4.5];
    if (hour < 20) return [hour, 5.5];
    return [hour, hour < 23 ? 8 : 5];
});

export interface BackfillPlanInput {
    tenantId: number;
    days: number;
    now: Date;
    products: string[];
    categories: string[];
    members: number[];
    orders: Array<{ id: number; createdAt: Date; grandTotal: number; customerId: number | null; member: boolean }>;
    /** Average visits per day before seasonality (defaults by shop). */
    dailyVisits?: number;
}

export interface PlannedSession {
    visitorHash: string;
    customerId: number | null;
    startedAt: Date;
    lastSeenAt: Date;
    landingPath: string;
    device: Device;
    os: string;
    browser: string;
    screen: string;
    language: string;
    source: string;
    sourceName: string | null;
    utmCampaign: string | null;
    isNewVisitor: boolean;
    reachedCheckout: boolean;
    orderId: number | null;
    orderTotal: number | null;
    paths: Array<{ path: string; at: Date }>;
}

const uuidFrom = (seed: string) => {
    const hex = createHash("sha256").update(seed).digest("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

/**
 * Plan the synthetic visits (pure: no I/O, deterministic per shop) — exported for the unit test.
 */
export function planBackfill(input: BackfillPlanInput): PlannedSession[] {
    const rand = seededRandom(input.tenantId * 7919 + input.days);
    const today = DateTime.fromJSDate(input.now, { zone: AUDIENCE_TZ }).startOf("day");
    const start = today.minus({ days: input.days - 1 });
    const base = input.dailyVisits ?? 110 + (input.tenantId % 4) * 25;
    const product = () =>
        input.products.length > 0 ? `/product/${input.products[Math.floor(rand() * input.products.length)]}` : "/products";
    const category = () =>
        input.categories.length > 0
            ? `/category/${input.categories[Math.floor(rand() * input.categories.length)]}`
            : "/categories";
    const returningPool: Array<{ hash: string; device: Device; os: string; browser: string; screen: string }> = [];
    const campaignDay = Math.floor(input.days * 0.62);
    const sessions: PlannedSession[] = [];

    const visit = (dayStart: DateTime, opts: { forceDevice?: Device; order?: BackfillPlanInput["orders"][number] } = {}) => {
        const returning = !opts.order && returningPool.length > 20 && rand() < 0.38;
        const known = returning ? returningPool[Math.floor(rand() * returningPool.length)]! : null;
        const device: Device = opts.forceDevice ?? known?.device ?? pick(rand, DEVICES);
        const os = known?.os ?? pick(rand, OS_BY_DEVICE[device]);
        const browser = known?.browser ?? pick(rand, BROWSER_BY_OS[os] ?? BROWSER_BY_OS.other!);
        const screen = known?.screen ?? pick(rand, SCREEN_BY_DEVICE[device]);
        const hash = known?.hash ?? uuidFrom(`demo-audience:${input.tenantId}:${sessions.length}:${rand()}`);
        if (!known && rand() < 0.45) returningPool.push({ hash, device, os, browser, screen });

        const sourcePick = pick(rand, SOURCES[device === "desktop" ? "desktop" : "mobile"]);
        const at = opts.order
            ? DateTime.fromJSDate(opts.order.createdAt).minus({ minutes: 6 + Math.floor(rand() * 22) })
            : dayStart.plus({ hours: pick(rand, HOURS), minutes: Math.floor(rand() * 60) });

        const landing = (() => {
            if (sourcePick.source === "marketplace") return product();
            if (sourcePick.source === "search") return rand() < 0.65 ? product() : category();
            if (sourcePick.source === "social") return rand() < 0.55 ? product() : "/";
            if (sourcePick.source === "campaign") return rand() < 0.5 ? "/deals" : product();
            return rand() < 0.6 ? "/" : rand() < 0.5 ? category() : product();
        })();

        const checkout = Boolean(opts.order) || rand() < 0.045;
        const bounce = !checkout && rand() < (device === "desktop" ? 0.33 : 0.41);
        const views = bounce ? 1 : 2 + Math.floor(-Math.log(1 - rand()) * 3.2);
        const paths: Array<{ path: string; at: Date }> = [];
        let cursor = at;
        for (let i = 0; i < views; i++) {
            const path = i === 0 ? landing : rand() < 0.6 ? product() : rand() < 0.5 ? category() : "/search";
            paths.push({ path, at: cursor.toJSDate() });
            cursor = cursor.plus({ seconds: 20 + Math.floor(rand() * 140) });
        }
        if (checkout) {
            for (const path of ["/cart", "/checkout"]) {
                paths.push({ path, at: cursor.toJSDate() });
                cursor = cursor.plus({ seconds: 30 + Math.floor(rand() * 120) });
            }
        }
        if (opts.order) paths.push({ path: "/checkout/success", at: opts.order.createdAt });

        let customerId: number | null = null;
        if (opts.order) customerId = opts.order.member ? opts.order.customerId : null;
        else if (input.members.length > 0 && rand() < (returning ? 0.34 : 0.08)) {
            customerId = input.members[Math.floor(rand() * input.members.length)]!;
        }

        sessions.push({
            visitorHash: hash,
            customerId,
            startedAt: at.toJSDate(),
            lastSeenAt: paths[paths.length - 1]!.at,
            landingPath: landing,
            device,
            os,
            browser,
            screen,
            language: pick(rand, LANGUAGES),
            source: sourcePick.source,
            sourceName: sourcePick.name,
            utmCampaign: sourcePick.campaign ?? null,
            isNewVisitor: !returning,
            reachedCheckout: checkout,
            orderId: opts.order?.id ?? null,
            orderTotal: opts.order?.grandTotal ?? null,
            paths,
        });
    };

    for (let d = 0; d < input.days; d++) {
        const day = start.plus({ days: d });
        const weekday = day.weekday;
        const seasonal = weekday === 4 ? 1.18 : weekday === 5 ? 1.24 : weekday === 6 ? 1.05 : 1;
        const growth = 0.85 + (0.3 * d) / Math.max(1, input.days - 1);
        const spike = d === campaignDay ? 1.7 : 1;
        const isToday = d === input.days - 1;
        const fraction = isToday
            ? Math.max(0.05, DateTime.fromJSDate(input.now, { zone: AUDIENCE_TZ }).diff(day, "hours").hours / 24)
            : 1;
        const count = Math.round(base * seasonal * growth * spike * (0.88 + rand() * 0.24) * fraction);
        for (let i = 0; i < count; i++) visit(day);
    }

    for (const order of input.orders) {
        visit(start, { order, forceDevice: pick(rand, DEVICES) });
    }
    return sessions.filter((s) => s.startedAt.getTime() <= input.now.getTime());
}

/** Typical p50 per metric on a mobile phone; desktop and tablet scale it (see {@link planVitals}). */
const VITAL_MEDIAN: Record<VitalMetric, number> = { LCP: 2100, INP: 170, CLS: 0.035, FCP: 1450, TTFB: 480 };
/** Lognormal spread per metric (CLS is long-tailed: most pages barely shift, a few jump). */
const VITAL_SIGMA: Record<VitalMetric, number> = { LCP: 0.45, INP: 0.65, CLS: 1.1, FCP: 0.4, TTFB: 0.5 };
const DEVICE_FACTOR: Record<Device, number> = { mobile: 1, tablet: 0.85, desktop: 0.6 };
/** Product pages carry the gallery (slower LCP, the occasional shift); checkout is light. */
const PAGE_FACTOR: Record<string, number> = { product: 1.2, home: 1.1, listing: 1, search: 0.95, cart: 0.85, checkout: 0.8 };

export interface PlannedVital {
    metricId: string;
    visitorHash: string;
    occurredAt: Date;
    path: string;
    pageType: string;
    metric: VitalMetric;
    value: number;
    rating: "good" | "ni" | "poor";
    device: Device;
}

/**
 * Synthetic Web Vitals for the planned pageviews no older than the raw retention (pure,
 * deterministic per shop) — five metrics per pageview, drawn lognormal around a device × page-type
 * median, improving ~20% across the window so the Speed trend has a slope.
 */
export function planVitals(tenantId: number, sessions: PlannedSession[], now: Date): PlannedVital[] {
    const rand = seededRandom(tenantId * 104_729 + 17);
    const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    const floor = DateTime.fromJSDate(now, { zone: AUDIENCE_TZ })
        .startOf("day")
        .minus({ days: VITALS_RETENTION_DAYS - 1 })
        .toMillis();
    const span = Math.max(1, now.getTime() - floor);
    const out: PlannedVital[] = [];
    for (const session of sessions) {
        session.paths.forEach((view, index) => {
            const at = view.at.getTime();
            if (at < floor) return;
            const path = normalizePath(view.path);
            const pageType = pageTypeOf(path);
            const trend = 1.12 - 0.22 * ((at - floor) / span);
            for (const metric of Object.keys(VITAL_MEDIAN) as VitalMetric[]) {
                const scale = metric === "CLS" ? 1 : DEVICE_FACTOR[session.device];
                const median = VITAL_MEDIAN[metric] * scale * (PAGE_FACTOR[pageType] ?? 1) * trend;
                const raw = median * Math.exp(VITAL_SIGMA[metric] * normal());
                const value = metric === "CLS" ? Math.round(Math.min(raw, 3) * 10_000) / 10_000 : Math.round(raw);
                out.push({
                    metricId: `demo-${session.visitorHash.slice(0, 13)}-${index}-${metric}-${at}`,
                    visitorHash: session.visitorHash,
                    occurredAt: view.at,
                    path,
                    pageType,
                    metric,
                    value,
                    rating: rateVital(metric, value),
                    device: session.device,
                });
            }
        });
    }
    return out;
}

/** Write the plan for one shop (replacing its previous synthetic rows), then rebuild its rollup. */
export async function backfillShop(
    tenantId: number,
    options: { days: number; now?: Date; dailyVisits?: number },
): Promise<{ sessions: number; pageviews: number; orders: number; vitals: number }> {
    const admin = db.connection("postgres_admin");
    const now = options.now ?? new Date();
    const windowStart = DateTime.fromJSDate(now, { zone: AUDIENCE_TZ })
        .startOf("day")
        .minus({ days: options.days - 1 });

    const products = (
        await admin.from("product_translations").where({ tenant_id: tenantId, locale: "fa" }).select("slug").limit(400)
    ).map((row: { slug: string }) => row.slug);
    const categories = (
        await admin.from("product_category_translations").where({ tenant_id: tenantId, locale: "fa" }).select("slug").limit(80)
    ).map((row: { slug: string }) => row.slug);
    const members = (
        await admin.from("customers").where("tenant_id", tenantId).whereNotNull("user_id").select("id").limit(500)
    ).map((row: { id: string | number }) => Number(row.id));

    await admin.from("analytics_vitals").where("tenant_id", tenantId).whereLike("metric_id", "demo-%").delete();
    await admin.from("analytics_sessions").where({ tenant_id: tenantId, synthetic: true }).delete();

    const orders = (
        await admin
            // oxlint-disable-next-line raayti/orders-listed-scope -- dev demo data; links sessions to seeded orders
            .from("orders as o")
            .leftJoin("customers as c", "c.id", "o.customer_id")
            .where("o.tenant_id", tenantId)
            .whereNull("o.deleted_at")
            .whereNotIn("o.status", ["draft", "failed"])
            .where("o.created_at", ">=", windowStart.toUTC().toJSDate())
            .whereNotExists((q) => q.from("analytics_sessions as s").whereColumn("s.order_id", "o.id"))
            .select("o.id", "o.created_at", "o.grand_total", "o.customer_id", "c.user_id")
    ).map((row: { id: string; created_at: Date; grand_total: string; customer_id: string | null; user_id: string | null }) => ({
        id: Number(row.id),
        createdAt: new Date(row.created_at),
        grandTotal: Number(row.grand_total),
        customerId: row.customer_id === null ? null : Number(row.customer_id),
        member: row.user_id !== null,
    }));

    const plan = planBackfill({
        tenantId,
        days: options.days,
        now,
        products,
        categories,
        members,
        orders,
        dailyVisits: options.dailyVisits,
    });

    let pageviews = 0;
    const BATCH = 500;
    for (let i = 0; i < plan.length; i += BATCH) {
        const batch = plan.slice(i, i + BATCH);
        await admin.transaction(async (trx) => {
            const ids = (await trx
                .table("analytics_sessions")
                .insert(
                    batch.map((s) => ({
                        tenant_id: tenantId,
                        visitor_hash: s.visitorHash,
                        customer_id: s.customerId,
                        started_at: s.startedAt,
                        last_seen_at: s.lastSeenAt,
                        pageviews: s.paths.length,
                        landing_path: s.landingPath.slice(0, 255),
                        device: s.device,
                        os: s.os,
                        browser: s.browser,
                        screen: s.screen,
                        language: s.language,
                        source: s.source,
                        source_name: s.sourceName,
                        utm_campaign: s.utmCampaign,
                        is_new_visitor: s.isNewVisitor,
                        reached_checkout: s.reachedCheckout,
                        order_id: s.orderId,
                        order_total: s.orderTotal,
                        synthetic: true,
                    })),
                )
                .returning("id")) as Array<{ id: string | number }>;
            const events = batch.flatMap((s, index) =>
                s.paths.map((p) => ({
                    tenant_id: tenantId,
                    session_id: Number(ids[index]!.id),
                    occurred_at: p.at,
                    path: p.path.slice(0, 255),
                })),
            );
            pageviews += events.length;
            for (let j = 0; j < events.length; j += 2000) {
                await trx.table("analytics_events").insert(events.slice(j, j + 2000));
            }
        });
    }

    const vitals = planVitals(tenantId, plan, now);
    for (let i = 0; i < vitals.length; i += 2000) {
        await admin.table("analytics_vitals").insert(
            vitals.slice(i, i + 2000).map((v) => ({
                tenant_id: tenantId,
                visitor_hash: v.visitorHash,
                metric_id: v.metricId,
                occurred_at: v.occurredAt,
                path: v.path.slice(0, 255),
                page_type: v.pageType,
                metric: v.metric,
                value: v.value,
                rating: v.rating,
                nav_type: "navigate",
                device: v.device,
            })),
        );
    }

    await rollupAudience(windowStart.toISODate()!, DateTime.fromJSDate(now, { zone: AUDIENCE_TZ }).toISODate()!, {
        tenantId,
        now,
    });
    return { sessions: plan.length, pageviews, orders: orders.length, vitals: vitals.length };
}
