import { isBotUserAgent, isPrefetchRequest } from "#/lib/audience/user-agent";
import { prefersNoTracking } from "#/lib/audience/visit";
import { REC_WIDGETS, type RecBeaconVariant, type RecSource, type RecWidget } from "#/lib/recs/measure";

/**
 * The recommendation beacon (`k: "r"`, `lib/recs/measure.ts`) as the API takes it
 * (`POST /storefront/rec-events`). Pure: the route handler passes the parsed body and a header
 * getter. Drops speculative loads, bots and automation like every other beacon, then keeps only
 * well-formed entries (closed enums, positive ids, at most 20 of each).
 *
 * The arm is never forwarded: the API derives it from the signed visitor id and the GPC / DNT
 * preference this handler adds (`no_tracking`). Only the page's `eligible` bit goes on, as a hint.
 */

const WIDGETS = new Set<string>(REC_WIDGETS);
const SOURCES = new Set(["personal", "fallback", "public"]);
/** An arm (the visit's `arm` takes only these). */
const VARIANTS = new Set(["treatment", "holdout"]);
/** An impression's or event's variant: an arm, or `none` for a public widget. */
const ENTRY_VARIANTS = new Set(["treatment", "holdout", "none"]);
const KINDS = new Set(["click", "add"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX = 20;

export interface RecEventsPayload {
    visitor_id?: string;
    /** The browser asked not to be tracked (GPC / DNT): the API never analyses the visit. */
    no_tracking?: boolean;
    /** Only the eligibility hint; the API derives the arm itself. */
    arm?: { eligible: boolean };
    impressions?: Array<{
        widget: RecWidget;
        source: RecSource;
        variant: RecBeaconVariant;
        viewable: boolean;
    }>;
    events?: Array<{
        kind: "click" | "add";
        widget: RecWidget;
        source: RecSource;
        variant: RecBeaconVariant;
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
        payload.arm = { eligible: arm.eligible };
    }

    const impressions: NonNullable<RecEventsPayload["impressions"]> = [];
    for (const raw of Array.isArray(body.imp) ? body.imp.slice(0, MAX) : []) {
        const entry = record(raw);
        if (!entry) continue;
        const { widget, source, variant, viewable } = entry;
        if (typeof widget !== "string" || !WIDGETS.has(widget)) continue;
        if (typeof source !== "string" || !SOURCES.has(source)) continue;
        if (typeof variant !== "string" || !ENTRY_VARIANTS.has(variant)) continue;
        impressions.push({
            widget: widget as RecWidget,
            source: source as RecSource,
            variant: variant as RecBeaconVariant,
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
        if (typeof variant !== "string" || !ENTRY_VARIANTS.has(variant)) continue;
        if (!positiveInt(productId)) continue;
        const event: NonNullable<RecEventsPayload["events"]>[number] = {
            kind: kind as "click" | "add",
            widget: widget as RecWidget,
            source: source as RecSource,
            variant: variant as RecBeaconVariant,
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
    if (prefersNoTracking(input.get)) payload.no_tracking = true;
    return { kind: "record", payload };
}
