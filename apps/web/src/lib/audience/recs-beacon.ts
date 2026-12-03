import { isBotUserAgent, isPrefetchRequest } from "#/lib/audience/user-agent";

/**
 * The recommendation beacon (`k: "r"`, `lib/recs/measure.ts`) as the API takes it
 * (`POST /storefront/rec-events`). Pure: the route handler passes the parsed body and a header
 * getter. Drops speculative loads, bots and automation like every other beacon, then keeps only
 * well-formed entries (closed enums, positive ids, at most 20 of each).
 */

const WIDGETS = new Set(["deals_for_you"]);
const SOURCES = new Set(["personal", "fallback"]);
const VARIANTS = new Set(["treatment", "holdout"]);
const KINDS = new Set(["click", "add"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX = 20;

export interface RecEventsPayload {
    visitor_id?: string;
    arm?: { variant: "treatment" | "holdout"; eligible: boolean; analyzed: boolean };
    impressions?: Array<{
        widget: "deals_for_you";
        source: "personal" | "fallback";
        variant: "treatment" | "holdout";
        viewable: boolean;
    }>;
    events?: Array<{
        kind: "click" | "add";
        widget: "deals_for_you";
        source: "personal" | "fallback";
        variant: "treatment" | "holdout";
        product_id: number;
        position?: number;
        request_id?: string;
    }>;
    cart_adds?: number;
}

export type RecEventsDecision = { kind: "record"; payload: RecEventsPayload } | { kind: "drop"; reason: string };

/** Whether a beacon body is the recommendation kind. */
export function isRecsBeacon(body: unknown): boolean {
    return typeof body === "object" && body !== null && (body as { k?: unknown }).k === "r";
}

const record = (value: unknown): Record<string, unknown> | null =>
    typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const positiveInt = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;

/** Decide what to do with a recommendation beacon. */
export function buildRecEvents(input: {
    body: unknown;
    get: (name: string) => string | null;
    visitorId: string | null;
}): RecEventsDecision {
    const body = record(input.body);
    if (!body) return { kind: "drop", reason: "invalid" };
    if (isPrefetchRequest(input.get)) return { kind: "drop", reason: "prefetch" };
    if (isBotUserAgent(input.get("user-agent") ?? "")) return { kind: "drop", reason: "bot" };
    if (body.wd === true) return { kind: "drop", reason: "automation" };

    const payload: RecEventsPayload = {};
    if (input.visitorId) payload.visitor_id = input.visitorId;

    const arm = record(body.arm);
    if (
        arm &&
        typeof arm.variant === "string" &&
        VARIANTS.has(arm.variant) &&
        typeof arm.eligible === "boolean" &&
        typeof arm.analyzed === "boolean"
    ) {
        payload.arm = { variant: arm.variant as "treatment" | "holdout", eligible: arm.eligible, analyzed: arm.analyzed };
    }

    const impressions: NonNullable<RecEventsPayload["impressions"]> = [];
    for (const raw of Array.isArray(body.imp) ? body.imp.slice(0, MAX) : []) {
        const entry = record(raw);
        if (!entry) continue;
        const { widget, source, variant, viewable } = entry;
        if (typeof widget !== "string" || !WIDGETS.has(widget)) continue;
        if (typeof source !== "string" || !SOURCES.has(source)) continue;
        if (typeof variant !== "string" || !VARIANTS.has(variant)) continue;
        impressions.push({
            widget: "deals_for_you",
            source: source as "personal" | "fallback",
            variant: variant as "treatment" | "holdout",
            viewable: viewable === true,
        });
    }
    if (impressions.length > 0) payload.impressions = impressions;

    const events: NonNullable<RecEventsPayload["events"]> = [];
    for (const raw of Array.isArray(body.ev) ? body.ev.slice(0, MAX) : []) {
        const entry = record(raw);
        if (!entry) continue;
        const { kind, widget, source, variant, product_id: productId, position, request_id: requestId } = entry;
        if (typeof kind !== "string" || !KINDS.has(kind)) continue;
        if (typeof widget !== "string" || !WIDGETS.has(widget)) continue;
        if (typeof source !== "string" || !SOURCES.has(source)) continue;
        if (typeof variant !== "string" || !VARIANTS.has(variant)) continue;
        if (!positiveInt(productId)) continue;
        const event: NonNullable<RecEventsPayload["events"]>[number] = {
            kind: kind as "click" | "add",
            widget: "deals_for_you",
            source: source as "personal" | "fallback",
            variant: variant as "treatment" | "holdout",
            product_id: productId,
        };
        if (typeof position === "number" && Number.isInteger(position) && position >= 0 && position <= 100)
            event.position = position;
        if (typeof requestId === "string" && UUID.test(requestId)) event.request_id = requestId;
        events.push(event);
    }
    if (events.length > 0) payload.events = events;

    if (positiveInt(body.adds, 50)) payload.cart_adds = body.adds;

    if (!payload.arm && !payload.impressions && !payload.events && !payload.cart_adds) return { kind: "drop", reason: "empty" };
    return { kind: "record", payload };
}
