/**
 * Wire names ↔ stored codes of the recommendation tables (`rec_events.widget / source / variant /
 * kind`, `rec_daily.widget / source / variant`). Arm variants live in `#services/recs/rollout`
 * (`REC_VARIANT`). Codes are permanent: a new widget or source gets a new number, an old number is
 * never reused.
 */

/**
 * Widgets, numbered after the spec's catalogue (`docs/recommendations.md` §3.3): W1 Similar items,
 * W2 Also viewed, W3 Goes well with, W5 Keep shopping for, W6 {category} picks for you, W8 Deals for
 * you (the band), W9 Related to items you viewed, W12 Complete your cart. The 2×2 "Deals for you"
 * card is W8 on another surface, so it gets its own code (80) to keep the band's numbers clean.
 */
export const REC_WIDGET = {
    similar: 1,
    also_viewed: 2,
    goes_with: 3,
    keep_shopping: 5,
    category_picks: 6,
    deals_for_you: 8,
    related_viewed: 9,
    cart_complements: 12,
    deals_card: 80,
} as const;
export type RecWidgetKey = keyof typeof REC_WIDGET;
export const REC_WIDGET_KEYS = Object.keys(REC_WIDGET) as RecWidgetKey[];

/**
 * The widgets a page may ask the batched personal endpoint for. `offer_cards` is the home's personal
 * offer cards section: it answers W5, W6 and the deals card, each measured under its own code.
 */
export const REC_REQUEST_WIDGETS = ["deals_for_you", "related_viewed", "offer_cards"] as const;
export type RecRequestWidget = (typeof REC_REQUEST_WIDGETS)[number];

/**
 * What a widget showed: the personal list, its public fallback (holdout, too little evidence), or a
 * public widget's own list (the product page's lists and the cart's complements, the same for everyone).
 */
export const REC_SOURCE = { personal: 1, fallback: 2, public: 3 } as const;
export type RecSourceKey = keyof typeof REC_SOURCE;
export const REC_SOURCE_KEYS = Object.keys(REC_SOURCE) as RecSourceKey[];

/** `rec_events.kind`: a click on a recommended item, and a cart add that followed one. */
export const REC_EVENT_KIND = { click: 1, add: 2 } as const;
export type RecEventKindKey = keyof typeof REC_EVENT_KIND;
export const REC_EVENT_KIND_KEYS = Object.keys(REC_EVENT_KIND) as RecEventKindKey[];

/**
 * Why an item is in a personal list (§6.6 step 8). `price_drop`: the shopper viewed it and it got
 * cheaper since; `viewed`: the shopper viewed it; `in_category`: it sits in a category the shopper
 * shows real interest in; `related`: a neighbour of something the shopper viewed; `on_sale`: filler
 * from the rest of the band's pool.
 */
export const REC_REASONS = ["price_drop", "viewed", "in_category", "related", "on_sale"] as const;
export type RecReason = (typeof REC_REASONS)[number];
