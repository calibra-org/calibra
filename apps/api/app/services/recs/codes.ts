/**
 * Wire names ↔ stored codes of the recommendation tables (`rec_events.widget / source / variant /
 * kind`, `rec_daily.widget / source / variant`). Arm variants live in `#services/recs/rollout`
 * (`REC_VARIANT`). Codes are permanent: a new widget or source gets a new number, an old number is
 * never reused.
 */

/**
 * Widgets, numbered after the spec's catalogue (`docs/recommendations.md` §3.3): W1 Similar items,
 * W2 Also viewed, W3 Goes well with, W5 Keep shopping for, W6 {category} picks for you, W7 {category}
 * under {price}, W8 Deals for you (the band), W9 Related to items you viewed, W10 Popular in your
 * categories, W11 Picked for you, W12 Complete your cart, W13 For your next order, W14 the empty-state
 * suggestions, W15 Best sellers, W16 Trending this week, W19 the category page's shortcuts. The 2×2
 * "Deals for you" card is W8 on another surface, so it gets its own code (80) to keep the band's
 * numbers clean.
 */
export const REC_WIDGET = {
    similar: 1,
    also_viewed: 2,
    goes_with: 3,
    keep_shopping: 5,
    category_picks: 6,
    price_band: 7,
    deals_for_you: 8,
    related_viewed: 9,
    popular_in_categories: 10,
    picked_for_you: 11,
    cart_complements: 12,
    next_order: 13,
    empty_state: 14,
    best_sellers: 15,
    trending: 16,
    category_shortcuts: 19,
    deals_card: 80,
} as const;
export type RecWidgetKey = keyof typeof REC_WIDGET;
export const REC_WIDGET_KEYS = Object.keys(REC_WIDGET) as RecWidgetKey[];

/**
 * The widgets a page may ask the batched personal endpoint for. `offer_cards` is the home's personal
 * offer cards section: it answers W5, W6, W7 and the deals card, each measured under its own code.
 * Phase 2 adds W10 / W11 (the home's `for_you_rail` sources, behind the harness gate), W19 (a category
 * page's shortcuts) and W13 (the order confirmation).
 */
export const REC_REQUEST_WIDGETS = [
    "deals_for_you",
    "related_viewed",
    "offer_cards",
    "popular_in_categories",
    "picked_for_you",
    "category_shortcuts",
    "next_order",
] as const;
export type RecRequestWidget = (typeof REC_REQUEST_WIDGETS)[number];

/** The pages that send the batched request. */
export const REC_PAGES = ["home", "category", "checkout_success"] as const;
export type RecPage = (typeof REC_PAGES)[number];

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
 * from the rest of the band's pool; `trending`: popular right now in a category the shopper likes;
 * `new`: a new arrival there; `complement`: goes with something the shopper just bought.
 */
export const REC_REASONS = [
    "price_drop",
    "viewed",
    "in_category",
    "related",
    "on_sale",
    "trending",
    "new",
    "complement",
] as const;
export type RecReason = (typeof REC_REASONS)[number];
