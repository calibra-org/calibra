/**
 * Wire names ↔ stored codes of the recommendation tables (`rec_events.widget / source / kind`,
 * `rec_daily.widget / source`). Variants live in `#services/recs/rollout` (`REC_VARIANT`). Codes are
 * permanent: a new widget or source gets a new number, an old number is never reused.
 */

/** Widgets, numbered after the spec's catalogue (`docs/recommendations.md` §3.3: W8 = Deals for you). */
export const REC_WIDGET = { deals_for_you: 8 } as const;
export type RecWidgetKey = keyof typeof REC_WIDGET;
export const REC_WIDGET_KEYS = Object.keys(REC_WIDGET) as RecWidgetKey[];

/** What a widget showed: the personal list, or its public fallback (holdout, too little evidence). */
export const REC_SOURCE = { personal: 1, fallback: 2 } as const;
export type RecSourceKey = keyof typeof REC_SOURCE;
export const REC_SOURCE_KEYS = Object.keys(REC_SOURCE) as RecSourceKey[];

/** `rec_events.kind`: a click on a recommended item, and a cart add that followed one. */
export const REC_EVENT_KIND = { click: 1, add: 2 } as const;
export type RecEventKindKey = keyof typeof REC_EVENT_KIND;
export const REC_EVENT_KIND_KEYS = Object.keys(REC_EVENT_KIND) as RecEventKindKey[];

/**
 * Why an item is in a personal list (§6.6 step 8). `price_drop`: the shopper viewed it and it got
 * cheaper since; `viewed`: the shopper viewed it; `in_category`: it sits in a category the shopper
 * shows real interest in; `on_sale`: filler from the rest of the band's pool.
 */
export const REC_REASONS = ["price_drop", "viewed", "in_category", "on_sale"] as const;
export type RecReason = (typeof REC_REASONS)[number];
