# Recommendations: reference

What the shipped recommendation system does, for maintainers. Phases 0–2 are built in `apps/api`, `apps/web` (the bazaar template), `apps/admin` and `packages/composer`. Phase 3 was not approved and is not built. The code is the source of truth; this page describes it, and the ids below (W, D, PR, P) are the ones the code comments cite.

Code map:

- API: `#services/recs/*` (scorers, re-ranker, jobs, reports), `app/jobs/recs_*_job.ts`, `commands/recs_{run,eval,rollout}.ts`, controllers `storefront/recs_controller.ts`, `admin/recommendations_controller.ts`, `admin/recommendations_report_controller.ts`, migrations `1750036000000`–`1750040000000`. Per-part detail and the test inventory: [`apps/api/AGENTS.md`](../apps/api/AGENTS.md), the "Recommendations" sections.
- Storefront: `apps/web/src/lib/recs/*`, `lib/client/use-personal-recs.ts`, `app/api/recs/route.ts`, the islands under `templates/bazaar/{home,catalog,checkout}`. Detail: [`apps/web/AGENTS.md`](../apps/web/AGENTS.md).
- Admin: `views/settings/recommendations/*`, `views/analytics/recommendations/*`, the Audience card `views/analytics/audience/recs-card.tsx`, the product editor's `cards/related-recs.tsx`.
- Composer: the section settings in `packages/composer/src/templates/bazaar/{home,product,listing}.ts`.

## Architecture

### Tables

Every table carries `tenant_id` with FORCE row-level security, except the two control-plane tables.

| Table | Holds | Retention |
|---|---|---|
| `product_price_changes` | One row per change of a product's regular or effective price, written by the `products_price_history` trigger (cause `0` seed, `1` edit, `2` sale window, `3` deal, `4` import) | 180 days, keeping each product's price at the cutoff |
| `product_stats` | Nightly counters, `ref_price`, the frozen `popularity_rank`, `trend` | Rows of deleted products pruned; left out of backups |
| `product_neighbors` | One row per product × kind (`1 similar`, `2 also_viewed`, `3 goes_with`): ≤ 30 `neighbor_ids` with parallel `scores` and `sources` (`1 picked`, `2 co_view`, `3 co_cart`, `4 co_buy`, `5 content`), `support` | Derived; left out of backups |
| `rec_shop_state` | Tier, counts (merged with `||`), `ranked_by`, `inputs_hash`, the harness gates | Derived; left out of backups |
| `rec_events` | Clicks and adds: widget, source, variant, product, session. No visitor hash | 90 days; `customer_id` cascades on account deletion |
| `rec_daily` | Day × widget × source × variant: impressions, viewable, clicks, adds, orders and revenue (direct / assisted) | Kept |
| `rec_settings` | Merchant exclusions: products, categories (with descendants), brands, `automatic_off_product_ids` | Kept |
| `rec_category_settings` | Per category: card `headline` `{ fa?, en? }`, `price_band_threshold` (minor units), `price_band_enabled` | Kept; a row holding only defaults is deleted |
| `search_terms_daily` | Day × folded term: searches, zero results. No visitor, session or customer link | 13 months (395 days) |
| `rec_rollout` (control plane) | The platform rollout percent of personal mode | Kept |
| `rec_platform_reads` (control plane) | The pooled holdout read across shops | Kept |

New columns on existing tables: `analytics_events.product_id`, `analytics_sessions.cart_adds / rec_variant / rec_eligible`, `orders.placed_by_staff`.

### Jobs and the recs-worker (D22)

All recommendation jobs ride the `recs` queue, consumed only by the `recs-worker` container (same image, `queue:work --queue=recs --concurrency=1`, 1 CPU, 768 MB). Every per-shop body runs under `forEachTenant` on `raayti_app`, so RLS applies.

| Job | When (Tehran) | Does |
|---|---|---|
| `recs-dispatch` | 03:30 | Enqueues one delayed `RecsStatsJob` per active shop at `hash(tenant) % 180` minutes (→ 06:30), clear of the 02:15 backup |
| `RecsStatsJob` | Per shop, at its offset | Stats + popularity rank + trend, then neighbour lists (own transaction), then the weekly harness gate (own transaction), under a per-shop lock |
| `recs-trend` | :20 every hour | Trend scores of T2+ shops with activity in the last hour; skipped while the shop's nightly lock is held |
| `recs-rollup` | Every 15 min | Same-visit attribution into `rec_daily`, the pooled read into `rec_platform_reads`, busts every shop's `adminRecs` |
| `recs-prune` | 05:45 | Retention (table above) |
| `RecsContentJob` | On product save | Content lists for just-saved products, coalesced 30 s per shop, ≤ 50 ids (else the night); only where no behavioural list exists |

A moved popularity rank (or a move in the trending top 48) busts `catalog:products` after commit. Changed neighbour lists bust `recs:product:{id}` (web `t:{slug}:recs:{id}`); above 200 changed products one `recs:all` (web `t:{slug}:recs`).

### Endpoints

| Endpoint | Caching | Purpose |
|---|---|---|
| `GET /products?sort=popularity` | Catalog cache | Best sellers (W15); answers `meta.ranked_by: sales \| engagement` |
| `GET /products?sort=trending` | Catalog cache | Rails only; products with `trend > 0`, ties by best-seller rank |
| `GET /products/{slug}` → `data.recs` | Detail cache, tagged `recs:product:{id}` + `recs:all` | W1–W3 lists (`ProductRecs`: `similar`, `also_viewed`, `goes_with`, each `{ kind, source: list \| fallback, ids, sources }` or `null`) |
| `POST /storefront/recs/personal` | `private, no-store` | The batched personal request (below). Signed beacon only, members by bearer, `recsPersonalLimiter` (30 / min per visitor, 120 / min per shop without one) |
| `POST /storefront/rec-events` | — | The measurement beacon. Signed beacon only |
| `GET /storefront/search-terms` | 1 h under `catalog:products` | W14's no-results chips |
| `/admin/recommendations/*` | Never cached | Merchant controls (see Merchant controls) |
| `GET /admin/reports/recommendations[/widgets\|/products\|/search-terms]` | 2 min under `adminRecs`, `?fresh=1` | Analytics |

Caddy refuses both signed storefront paths on the public API host.

### The batched personal request (D8, D9)

One `POST /api/recs` per page (the storefront BFF), which signs and forwards one `POST /storefront/recs/personal` with a 300 ms budget; on a timeout the public fallback simply stays. The body carries the page (`home`, `category`, `checkout_success`), the widgets it holds and the seeds: the browser's viewed list, cart ids, the device's purchase list and its "not interested" list. Seeds travel only in the body, never a URL (PR-14). Members' history is read on the API from their own tables.

- Widgets: `deals_for_you` (4–16), `related_viewed` (6–24), `offer_cards` (1–4 cards), `popular_in_categories` (6–24), `picked_for_you` (8–24), `category_shortcuts` (1–4), `next_order` (4–12). Counts are clamped per widget.
- Live only when `isPersonalizationActive()` (setting on and the shop inside the rollout); also served as the tenant profile's `recs_active`.
- Scoring runs in both arms, so `eligible` (some widget had ≥ 4 relevant items) means the same in each; a holdout visitor gets `personal: false` and every fallback.
- Page dedupe, in scoring order band → cards → W9 → Phase 2 widgets: a product shows in one personal section; the page's recently-viewed rail (W4) keeps its list and the others skip it, except W8 price drops and the keep-shopping card.
- Nothing about the visitor is written by this request.

### Storefront islands and the caching rule (D9)

The page shell, including every public rail, is cached and identical for all visitors. Personal sections are client islands over a same-size public fallback rendered in that shell:

1. Personal results never enter a shared cache.
2. The island swaps only when the shop is live, the visitor is in the treatment arm, the widget is personal and its list fills the fallback (`personalSwap`); otherwise the fallback stays.
3. Every personal section reserves its header line (subtitle and the "Why am I seeing these?" link) in the fallback too, so the swap never moves layout.
4. One request per page: `pageRecsWidgets(zone)` builds the page's widget list on the server from the published design; every island passes the same list.
5. A guest with no seeds never asks; the editor never asks.
6. Late rails (W13, W14, W19) sit behind placeholders of their own size or at positions where nothing below moves.

No-flash: the layout's head script marks `html[data-recs="1"]` when the browser keeps ≥ 2 views and personalization is on; `[data-recs-slot="pending"]` then shows a same-size skeleton for at most 600 ms, after which the fallback shows whatever happens.

### The beacon

`lib/recs/measure.ts` keeps one observer per page. One impression per shown list (viewable after 1 s at 50% on screen), clicks at once, adds to cart (a click is remembered in `sessionStorage` for the later add) and the arm on page hide, all as beacon kind `r` through `/api/visit` → `POST /storefront/rec-events`. On the API (`#services/recs/events_ingest`): impressions only bump `rec_daily`; clicks and adds are `rec_events` rows (the product must be this shop's) linked to the visitor's open session. The arm is derived on the server from the signed visitor id; the browser only hints `eligible`. While personalization is live the first arm of a visit stays on `analytics_sessions.rec_variant`, `rec_eligible` only turns on, and `cart_adds` accumulates. Public widgets (product page, cart) report source `public` and variant `none` and never set a visit's arm.

## Data tiers and gates

Each shop is placed in a tier nightly (`shopTier`, from product views in 90 days and sellable products):

| Tier | Rule | Effect |
|---|---|---|
| T0 Cold | < 1,000 views or < 30 sellable | Content lists, merchant picks, popularity; the affinity prior drops the view share |
| T1 Warm | 1,000–9,999 views | Behavioural pairs wherever they pass their gate |
| T2 Active | 10,000–250,000 views | Trend windows shrink to 24 h vs 7 d and refresh hourly |
| T3 Large | > 250,000 views or > 20,000 sellable | As T2 |

Per-item and per-visitor gates matter more than the tier:

- Pair gate: ≥ 3 distinct visitors / carts, ≥ 2 distinct buyers for co-buy (Co-occurrence).
- Visitor gate for W5–W8 and the cards: 2+ distinct products viewed, or a cart / wishlist / alert, within 30 days.
- List minimums: W2 stored only with ≥ 4; W3 hides below 2; W9 ≥ 6; W10 ≥ 6; W11 ≥ 8; W13 ≥ 4; W8's personal title ≥ 4 relevant items; a card needs 4 tiles.
- Best sellers from sales: 20 qualifying orders and 4 listed items with 2+ buyers, else `ranked_by: engagement`.
- **Harness gates for W10 and W11 (D18, P2.5).** `#services/recs/gates`: on the `next_7_days` task, NDCG@10 must beat the better of `category_picks` (W6) and `hybrid_k20` (W9) by ≥ 5% on 200+ test events. Evaluated weekly per shop inside `RecsStatsJob` (stored in `rec_shop_state.counts.gates`), or on demand with `node ace recs:eval --tenant=<shop> --record-gates`. Closed by default; closed means the section keeps its public rail. To open them for local QA: `node ace recs:eval --tenant=<shop> --open-gates=popular_in_categories,picked_for_you` (refused in production).

## Algorithms

### Signals and decay

Visitor-profile seeds (`#services/recs/profile` `SIGNALS`): view w 1, H 7 d; cart 3, 14 d (a cart line has no timestamp and weighs as fresh); wishlist 3, 30 d; alert 3, 30 d; purchase 5, 60 d. Decay is `2^(−age/H)`. At most 50 seeds; only events in the last 30 days count as evidence, older ones keep their decayed weight for ranking.

Noise filters at the source (`#services/recs/signals`): synthetic sessions, sessions with > 60 product views, > 30 views averaging under 2 s apart, visitors with > 50 sessions in a Tehran day, staff orders and staff devices (D21), deleted and non-sale orders.

### Popularity, best sellers and `ranked_by` (D11)

`computeShopStats` (`#services/recs/popularity`):

- `sold(i)` = Σ min(qty, 3) · 2^(−age/30 d) over `on_hold | processing | completed`, non-staff, non-deleted orders in 90 days; 0 unless 2+ distinct buyers (customer id, else the billing phone's last 10 digits).
- `pop(i)` = views + 3 × cart adds + 5 × purchases, decayed 2^(−age/7 d).
- The sales basis needs 20 qualifying orders and 4 listed items with 2+ buyers; otherwise the shop ranks by `pop` and reports `ranked_by: engagement`.
- `sort=popularity` keeps its key and its «پرفروش‌ترین» label but orders by the frozen `product_stats.popularity_rank` (`POPULARITY_RANK_SQL`: unranked products after the ranked ones, by review count, then id). The storefront titles rails from `ranked_by`: «پرفروش‌ترین کالاها» for sales, «پربازدیدترین کالاها» for engagement.

### Trending (W16)

```
trend(i) = (c_s + 3) / (c_l · T_s / T_l + 3) · ln(1 + c_s)
c_s, c_l = weighted events (view 1, cart add 3, purchase 5) in the short and long windows
T0–T1: 3 days vs 28 days; T2+: 24 hours vs 7 days
gate: 3+ distinct visitors in the short window, else 0
```

Written by the nightly run, hourly for active T2+ shops. Offered on rails only, never as a paginated listing sort. Below `TRENDING_MIN` (4) items the storefront falls back to best sellers under their own title.

### Co-occurrence (D6)

`#services/recs/cooccurrence`, pure. Baskets per relation:

| Relation | Basket | Window | Half-life | Min distinct support |
|---|---|---|---|---|
| `co_view` | One clean visit's first 20 distinct products | 90 d | 30 d | 3 visitors |
| `co_cart` | One cart | 180 d | 60 d | 3 carts |
| `co_buy` | One buyer's qualifying orders merged within 30 days | 365 d | 180 d | 2 buyers |

```
ω_b  = 2^(−age_b / H)
n_i  = Σ ω_b · u_bi        u_bi = 0.25 for a view within 10 min after a rec click on it, else 1
n_ij = Σ ω_b · min(u_bi, u_bj)
keep (i, j) when v_ij ≥ v_min and n_ij > n_i · n_j / n and G² ≥ τ = 10.83 (p ≈ 0.001, 1 df)
cf(i, j) = n_ij / sqrt(n_i · n_j) · n_ij / (n_ij + h),  h = 5;  top 30 per item
```

Support is counted in people, never baskets, so one person can never create a pair. Thresholds count raw distinct things; decayed weights only rank.

### Content similarity

`#services/recs/content`, pure `ContentModel`:

```
attr = 0.30 tree + 0.25 title + 0.20 terms + 0.15 price + 0.10 brand
```

Title is TF-IDF over folded fa + en names (the shop is the vocabulary); terms are idf-weighted attribute terms and tags. Candidates come from the same parent category (≤ 500); lists keep `attr ≥ 0.2`, 30 per item. `alternative(i, j)` = `attr ≥ 0.6`, or same leaf and title ≥ 0.5: a substitute rather than a complement.

### Blending (D7)

`#services/recs/blend`, pure:

- `similar(i)` = merchant upsells (their order), then `w_i · rank_cf + (1 − w_i) · rank_content` with `w_i = s_i / (s_i + 20)`, `s_i` = distinct visitors who viewed i with another product, `rank_x = 1 − (r − 1)/30`. Co-viewed candidates need `attr ≥ 0.2` (a co-viewed charger is a complement, not "similar").
- `also_viewed(i)` = the gated co-view list, stored only with ≥ 4 items.
- `goes_with(i)` = merchant cross-sells, then gated co-buy, then gated co-cart; alternatives the merchant did not pick are dropped.
- Hysteresis (`listChanged`): a stored list is rewritten only when picks changed, the displayed top 12 changed by ≥ 2 items (or its length changed), or it shows an item that is no longer showable. The whole shop is skipped when `inputs_hash` (baskets, catalog, picks, exclusions, week number) is unchanged.

### The visitor profile

Category affinity smoothed toward the shop's own mix (`categoryAffinity`):

```
W(c) = Σ_e w_e · [product_e ∈ c or a descendant]   split across a product's leaf categories
D(c) = distinct products viewed in c + 2 · [any cart, wishlist or alert in c]
p(c) = max(0.5 · view_share + 0.5 · product_share, 0.2 / K)     T0: max(product_share, 0.2 / K)
a(c) = (W(c) + α · p(c)) / (W + α),  α = 4
```

A category counts only with `D(c) ≥ 2` and a listing of at least 8 products. Brand affinity `b(·)` (W19) is computed the same way with the brand's share of the listing as prior. Guests' profiles are computed per request from the body (D8); nothing is stored.

### Scoring the personal widgets

Shared: `nbr(d)` = max over the newest 10 views of `ρ^(r−1)` · the seed's similar-list rank, ρ = 0.7. Purchases in the last 60 days and cart items never appear.

- **W8 Deals for you** (`rankDealsForYou`, pool = the band's own: curated deals, else on-sale products, ≤ 500, cached 60 s): only honest discounts take part.
  ```
  q(d)     = 0.35 · rank(disc) + 0.35 · rank(pop) + 0.30 · ends_soon(d)   ends soon: < 24 h, or < 20% of a cap left
  rel(d)   = 1 if price drop since the view | 0.5 + 0.5 · max(nbr, aff) if seen deal | 0.6 · nbr + 0.4 · aff
  score(d) = 0.7 · rel(d) + 0.3 · q(d)   for rel > 0
  ```
  Price drops first (a known price at the view must be higher than today's; only without one does a discount start after the view count), ≤ 2 seen deals (none the W4 rail shows), then the re-ranker with 2 per leaf category. The rest of the pool fills to the band's count (curated keep the merchant's order), then the band's other public items. Personal title needs ≥ 4 relevant items.
- **W9 Related to items you viewed**: Σ over the newest 5 views of their similar lists; ≥ 6 items; `seed` names a view carrying ≥ 70% of the shown score (title «چون «X» را دیدید»).
- **Offer cards (W5, W6, W7, W8 card)**: card-level categories (depth ≤ 1, eligible by the profile, none bought from in 30 days, no ancestor / descendant pair) ranked by a(c). The top one may be **W5 keep shopping** (≥ 2 viewed, not bought, 14 days, topped up with neighbours to 4). One **deals card** from every live discount, only when the page's band is not personal for this visitor. The rest are **W6 picks**: 4 sub-category tiles (children with an 8-product listing, engaged first, a photo each) or 4 product tiles by `0.6 · rank(pop) + 0.4 · nbr`, on-sale first. At most one **W7 price band** card: the first ranked category whose listing has p90 / p10 ≥ 2.5 and 6+ sellable products at or under T*; T = the merchant's threshold, else the lower median of current prices; T* = T rounded up to two significant digits in the display currency, returned as `price_max`. Tiles: the best 4 under T*. The shopper's price level is never an input (D13). A card is answered only with 4 tiles.
- **W10 Popular in your categories**: the top two eligible card-level categories' lists (trend first for T1+, else popularity) taken in turns.
- **W11 Picked for you**: needs 3+ distinct products with evidence; W9 candidates + popular + newest in the top 3 categories + members' purchase complements, rank-normalized and summed, matched to the profile's category mix (`mixMatchedPick`); 8–24 after filters.
- **W12 Complete your cart** (storefront, `rankCartComplements`): `score(j) = Σ_lines complement(l, j) · (1 + 0.3 · [price_j ≤ 0.5 · highest line price])`, `complement = 1 − (r − 1)/30`; ≤ 6, hidden below 2.
- **W13 For your next order**: complements of the just-bought products (current cross-sells, then stored `goes_with`) summed over the anchors, ≥ 4; otherwise W9 from the views (`basis: views`).
- **W19 Shortcuts**: up to 2 child categories (own listing ≥ 4 sellable) and 2 brands (listing × brand ≥ 4) with D ≥ 2, by a(·) / b(·). Excluded categories / brands never become chips; price chips are never personal.

### The re-ranking layer

`#services/recs/rerank`, every widget:

1. Hard filters: published, `catalog_visibility` visible / catalog, `stock_status` instock / onbackorder, price > 0; merchant exclusions; not interested; cart; anchor; 60-day purchases where passed; page-level `shown`; `honestOnly` for discount widgets (PR-10).
2. Merchant picks first, in their order, never diversified away.
3. Diversity: MMR with λ = 0.7; similarity 1 for a shared leaf, 0.5 shared parent, 0.3 same brand or price within ±20%. Caps: with ≥ 3 categories at most half the list from one; with ≥ 3 brands at most 2 per brand per 8 slots.
4. Minimum count: below the widget's minimum the list is reported short (`enough: false`) and the caller falls back; a half-empty rail is never shown.

Candidate facts load in one `id = ANY` statement and are never cached.

### Cold start and fallbacks

A new product gets a content list within about a minute of saving (`RecsContentJob`). Serving (`relatedProducts`): `similar` falls back to the same category, then sibling categories, by popularity rank (`source: fallback`, title «محبوب‌ترین‌های همین دسته»), then hides; `also_viewed` below 4 hands over to W1's list under W1's title; `goes_with` never pads, it hides. Personal widgets fall back to their public rail under its own honest title. A shop with `automatic_off` on a product gets picks only, with no fallback.

### Honest discounts (PR-10, D23)

`honestDiscount` / `loadHonestDiscounts` (`#services/recs/reference_price`): the reference is the lowest effective price in the 30 days before the discount began (deal `starts_at`, else `sale_starts_at`, else the history). A product whose regular price rose in that window is no deal. A discount running since before the deploy seed is measured against the seed's regular price; only a `cause = seed` row may stand in, so a product created already discounted is no deal until it has sold at its regular price. A deal needs ≥ 5%.

## Widget catalogue

Ids are permanent wire codes (`REC_WIDGET` in `#services/recs/codes`); a retired number is never reused.

| Id | Code / key | Title (fa) | Kind | Where it renders |
|---|---|---|---|---|
| W1 | 1 `similar` | «کالاهای مشابه» (fallback «محبوب‌ترین‌های همین دسته») | Public | Product page, `pdp_related` (`source: auto`) |
| W2 | 2 `also_viewed` | «کسانی که این کالا را دیدند، این‌ها را هم دیدند» | Public | Product page, `pdp_related` (`source: also_viewed`) |
| W3 | 3 `goes_with` | «مناسب برای استفاده با این کالا» / «معمولاً با هم خریده می‌شوند» (≥ 2 shown co-buy items) | Public | Product page, `pdp_bought_together` |
| W4 | — | Recently viewed (existing rail) | Personal | Home, product, cart, empty states; not measured, the batch dedupes against it |
| W5 | 5 `keep_shopping` | «ادامهٔ خرید در {category}» | Personal | Home `offer_grids` (`personalize`, `keep_shopping`) |
| W6 | 6 `category_picks` | «منتخب {category} برای شما» (or the merchant's headline) | Personal | Home `offer_grids` (`personalize`) |
| W7 | 7 `price_band` | «{category} زیر {price}» | Personal | Home `offer_grids` (`price_band`, default on) |
| W8 | 8 `deals_for_you`, card 80 `deals_card` | «تخفیف‌هایی که شاید بپسندید» + badge «ارزان‌تر از زمان بازدید شما» | Personal | Home `deals_rail` (`personalize`, default on); the deals card in `offer_grids` |
| W9 | 9 `related_viewed` | «مرتبط با بازدیدهای شما» / «چون «X» را دیدید» | Personal | Home `for_you_rail` (`source: browsing`) |
| W10 | 10 `popular_in_categories` | «پرطرفدارهای {category}» | Personal, gated | Home `for_you_rail` (`source: trending_categories`) |
| W11 | 11 `picked_for_you` | «پیشنهاد برای شما» | Personal, gated | Home `for_you_rail` (`source: picked`) |
| W12 | 12 `cart_complements` | «سبدتان را کامل کنید» | Public (live page) | Cart |
| W13 | 13 `next_order` | «برای سفارش بعدی» | Personal | Order confirmation, lazy below a rail-sized placeholder |
| W14 | 14 `empty_state` | Recently viewed, best sellers, «جست‌وجوهای پرتکرار» | Mixed | Empty cart, no-results, shop 404, empty wishlist / history |
| W15 | 15 `best_sellers` | «پرفروش‌ترین کالاها» / «پربازدیدترین کالاها» by `ranked_by` | Public | `best_sellers`, `cat_ranked`, `category_rail` |
| W16 | 16 `trending` | «پرطرفدارهای این هفته» | Public | `best_sellers` / `cat_ranked` `rank: trending`, `category_rail` `sort: trending` |
| W17 | — | New arrivals (existing) | Public | `newest_rail`, `cat_newest` |
| W18 | — | Buy it again | — | Not built (Phase 3) |
| W19 | 19 `category_shortcuts` | «بر اساس بازدیدهای شما» + chips | Personal | Category listing: end of the phone chip bar, desktop sort row |

Personal section subtitles: «بر اساس بازدیدهای شما در همین فروشگاه» (W8, W9), «بر اساس بازدیدها و خریدهای شما در همین فروشگاه» (W11). Reasons in answers: `price_drop`, `viewed`, `in_category`, `related`, `on_sale`, `trending`, `new`, `complement`.

## Measurement

- **Rollout cohorts (D-Q3).** A shop is live when `recommendations.personalization` is on (default on) and its fixed bucket `sha256(tenant) % 100` is below the platform percent (`rec_rollout`, default 20; `node ace recs:rollout --percent=N`). Raising the percent only adds shops.
- **The 10% holdout (D15).** `HMAC(RECS_EXPERIMENT_SALT, experiment + ":" + visitor id) % 100 < 10` → holdout, experiment id `recs-p0-deals-for-you`. The salt is dedicated (never `APP_KEY`, so rotating the app key never reshuffles arms). No salt, no visitor id, or GPC / DNT → treatment, not analysed (PR-13). A member keeps the device visitor id's arm after sign-in.
- **`rec_events` / `rec_daily` (D10).** See The beacon. `recs-rollup` attributes orders in the same visit: direct = the clicked product was in the order, assisted = any order after a click; staff and non-sale orders never count.
- **The pooled gain** (`#services/recs/experiment`). Unit: the eligible visitor; outcome: share who added to cart. Each shop is a stratum; per-shop differences in proportions are pooled with inverse-variance weights and expressed relative to the pooled holdout rate (the holdout rate's noise is ignored in the interval, a stated choice). A chi-square sample-ratio check against 90/10 stops the read at p < 0.001 (`srm`). Status `collecting` below 200 holdout visitors or 14 days; 28-day window. A shop's own estimate is shown only above 2,000 holdout visitors.
- **The D20 wording rule.** Merchants see descriptive numbers and the pooled platform gain. Attributed orders are labelled "involved a recommendation", never "caused by", with the note that many would have happened anyway. No per-shop gain below the minimum sample.

## Privacy rules

| # | Rule | As built |
|---|---|---|
| PR-1 | Shop-scoped only | Every table is tenant-scoped under RLS; no cross-shop profile or identifier (D14) |
| PR-2 | Minimal data | Product-level events only; search terms only as shop aggregates, 7+ digit and `@` terms never stored |
| PR-3 | No server-side guest profile; purpose limit | Guests personalize from their browser's list (D8); the pseudonymous analytics history feeds shop-level aggregates and experiment outcomes only |
| PR-4 | Transparency | Every personal section names its source and opens the "Why am I seeing these?" sheet (no privacy-page paragraph: D-Q5) |
| PR-5 | Controls | See Shopper controls |
| PR-6 | Erasure | `rec_events.customer_id` cascades on account deletion; members' seeds are their existing history tables |
| PR-7 | Sensitive categories | Not built (D-Q4): exclusions are manual only |
| PR-8 | Children | Not built (D-Q6b) |
| PR-9 | Shared devices | Personal results never sit in a shared cache; titles never reveal anything embarrassing |
| PR-10 | Honest deals, no personal prices | W8 re-ranks public discounts checked against the 30-day low; a copy test (web) and the headline validator (API) reject phrases promising a personal price or exclusivity |
| PR-11 | Messaging | No recommendation messaging is sent |
| PR-12 | No compulsive patterns | Rails end (W11 caps at 24), nothing autoplays |
| PR-13 | GPC / DNT | Session-only cookie; treatment, left out of analysis; on-device personalization still works |
| PR-14 | Logs | Seeds travel in POST bodies, never URLs |
| PR-15 | Consent mode | Not built (D-Q6) |

Staff exclusion (D21): the browser that opened `/__editor/start` gets a signed `raayti_staff` cookie; its beacons are dropped at `/api/visit`, and its checkout submits carry `x-raayti-staff` (`HMAC(STOREFRONT_REVALIDATE_SECRET, t + ".raayti-staff-order")`), stamping `orders.placed_by_staff`. Staff orders never count as sales in recommendation signals, the dashboard or analytics reports.

### Shopper controls

On the device only (`lib/recs/device.ts`), for guests and members alike:

- «به این علاقه ندارم» on personal rail cards (`raayti.recs_hidden`): removed at once, toast «دیگر از این کالا برای پیشنهادها استفاده نمی‌کنیم», sent as `not_interested`, never a seed again.
- The Why sheet, opened from the reserved header line, with the switch «پیشنهادهای شخصی‌سازی‌شده» (`raayti.recs_personal`): off = no request, no no-flash slot; the Why link stays so it can be turned back on.
- Clearing recently viewed (existing).

## Merchant controls and admin pages

- **Settings → Recommendations**: the "Personal suggestions" switch (default on, D-Q3); exclusions of products, categories (with descendants) and brands (≤ 500 each; foreign ids → 422 `recs_unknown_ids`; a change busts `recs:all`); per-category headline (≤ 60 chars, personal-price phrases rejected) and price band (threshold, enabled); the explain sheet.
- **Product editor, «محصولات مرتبط»**: similar / goes-with picks (the product's upsells / cross-sells, read at serve time so edits show at once) and "Also show automatic suggestions" (`automatic_off_product_ids`).
- **Explain view** (`GET /admin/recommendations/explain/:id`): each list as stored and as shown now, per item its source, stored score, the distinct people behind the pair (recomputed live), content similarity and the hidden reason.
- **Analytics → Recommendations**: totals, one row per widget (CTR on viewable impressions, add rate, orders direct / assisted, fallback share, daily series), data maturity (tier, counts, what the next tier and sales-based best sellers still need), the 10 most clicked recommended products, the most searched terms with zero-result counts, the pooled gain.
- **Analytics → Audience, Recommendations card**: Deals for you's impressions, clicks, CTR, orders that involved a recommendation (direct, with assisted beside it, never summed), the platform read and, once its sample is big enough, the shop's own estimate.

Writes are owners-only on `admin_writes`, never cached; same-value writes are no-ops (`changed: false`, no audit, no bust). Audit actions: `recommendations.exclusions.update`, `recommendations.product.automatic`, `recommendations.category.headline`, `recommendations.category.price_band`. A merchant pick is never excluded; the public deals band stays the merchant's own choice.

## Operations

```sh
node ace recs:run [--tenant=<shop>] [--prune] [--no-stats] [--no-neighbors] [--force]
node ace recs:eval --tenant=<shop> [--split=<iso>] [--horizon=14d] [--strategy=…] [--task=…] [--json=<path>] [--md=<path>]
node ace recs:eval --tenant=<shop> --record-gates          # store the W10 / W11 gate
node ace recs:eval --tenant=<shop> --open-gates=popular_in_categories,picked_for_you   # local QA only
node ace recs:rollout [--percent=N]
```

- **Offline harness** (`#services/recs/eval`): time split; tasks `next_view` (rec-click views never targets), `hidden_basket`, `next_7_days`; full-catalog ranking; HR@10 / NDCG@10 with seeded bootstrap 95% intervals (1,000 samples), coverage, popularity percentile, intra-list diversity; `*` below 200 events. Strategies: popularity, same_category, content, co_view, zscore, hybrid_k5/10/20/40, goes_with, category_picks, popular_in_categories, picked. Aggregates only. The planted-structure generator (`#services/recs/planted`) backs `recs_engine.spec.ts` (≥ 90% recovery in the top 10, no control pair, < 1% false pairs).
- **Retention**: `rec_events` 90 days, price history 180 days (keeping the price at the cutoff), `search_terms_daily` 395 days, `product_stats` of deleted products; `rec_daily` kept.
- **Backups**: `product_stats`, `product_neighbors` and `rec_shop_state` rows are left out (`deploy/backup/derived_tables.sh`). After a restore: `docker compose exec recs-worker node ace recs:run`.
- **Production env**: set `RECS_EXPERIMENT_SALT` (`deploy/.env.production.example`), or no visitor is held out and nothing is analysed.
- **Dev spins**: the spin's queue worker does not consume `recs`, so nothing runs nightly; run `node ace recs:run --tenant=<shop>` by hand. `RECS_EXPERIMENT_SALT` is unset, so every visitor is treatment. Personal mode needs the shop inside the rollout: `node ace recs:rollout --percent=100`. Open the W10 / W11 gates with `--open-gates` as above. Under Japa, on-save content is off unless `setRecsContentSync(true)`.

## Decision log

| Id | Decision |
|---|---|
| D1 | No dedicated vector database. |
| D2 | If embeddings ever ship, a plain Postgres column with the arithmetic in our code; pgvector is a later trigger. Dormant. |
| D3 | Embedding model bake-off. Phase 3; not started. |
| D4 | An embedder would be its own package and glibc image. Phase 3; not started. |
| D5 | Neighbour lists are precomputed nightly; no vector search on the request path. |
| D6 | Co-occurrence counts support in distinct people (3 visitors / carts, 2 buyers), then LLR (τ = 10.83) and shrunk cosine (h = 5) over co-view, co-cart and co-buy; views reached through a rec click weigh 0.25. |
| D7 | Behaviour and content blend per product, `w_i = s_i / (s_i + 20)`; alternatives vs complements are told apart by content similarity, not the leaf category. |
| D8 | Guest personalization uses the browser's history, sent per request in a POST body; the server's pseudonymous history never personalizes; no new shopper cookie. |
| D9 | Personal sections are client islands over a same-size public fallback; one batched POST per page; no-flash skeleton for seeded visitors; swap only when full. |
| D10 | Signals come from existing tables plus the beacon's product id, price history, per-visit add counts and arms; `rec_events` holds clicks and adds (no visitor hash, 90 days); impressions aggregate in `rec_daily`. |
| D11 | `popularity` keeps its key and label and ranks by units sold per distinct buyer from real orders, engagement when sales are thin (`ranked_by`); lists read a nightly rank snapshot; `trending` is separate. |
| D12 | Deals for you is the personal mode of the existing deals band plus a 2×2 card; it re-ranks public discounts checked against the 30-day low; never a personal price. |
| D13 | Category cards are a `personalize` mode of `offer_grids` (keep shopping, picks with sub-category or product tiles, a deals card); price-band cards use a category threshold, never the shopper's price level. |
| D14 | No behavioural pooling across shops; only code, tuning values and aggregate reads are shared. |
| D15 | Decisions use incremental outcomes per eligible visitor against a 10% visitor holdout, pooled across shops with a sample-ratio check; attribution and CTR are diagnostics. |
| D16 | Superseded by D-Q4: no automatic sensitive-category list. |
| D17 | No LLM in the request path. |
| D18 | EASE, STAN, bandits, W10 and W11 wait behind harness gates (W10 / W11's gate is built). |
| D19 | No ClickHouse or Kafka; Postgres and Redis. |
| D20 | Merchants see descriptive numbers and the pooled platform gain; attributed orders "involved a recommendation", never "caused by"; no per-shop gain below the minimum sample. |
| D21 | Staff devices (marked at the Composer handoff) and staff orders are excluded from every signal and from Audience. |
| D22 | Recommendation jobs run on their own `recs-worker` (same image, concurrency 1), per shop under RLS, 03:30–06:30 Tehran through a dispatcher; derived tables are left out of `pg_dump`. |
| D23 | A price history table (`product_price_changes`) backs honest discounts and "cheaper than when you viewed it". |
| D24 | No embeddings before the harness shows content lists are the weak link. |
| D-Q3 | Personalization is on by default for every shop (random 20% of shops first, then all, with the 10% visitor holdout); owners can switch it off in shop settings. |
| D-Q4 | No automatic sensitive-category keyword list; exclusions are manual only. |
| D-Q5 | No platform shop privacy-page template; transparency is the Why sheet and the shopper controls. |
| D-Q6 | No EU-facing shops: consent mode (PR-15) is not built. |
| D-Q6b | No shop sells mainly to children: the children default-off switch (PR-8) is not built. |

### Delivery ids

The code cites these work items from the roadmap.

| Id | Item | Status |
|---|---|---|
| P1.3 | The product page: W1, W2, W3 through the product payload; `pdp_related.source`; `pdp_bought_together` | Built |
| P1.7 | Merchant controls: switch, exclusions, picks with the automatic switch, the explain view | Built (no sensitive flags or children switch: D-Q4, D-Q6b) |
| P2.1 | W7 price-band cards with the merchant override | Built |
| P2.2 | W16 trending, the `trending` sort and the `rank` setting | Built |
| P2.3 | W13 order confirmation; W14 empty states; `search_terms_daily` | Built |
| P2.4 | W19 shortcuts on category pages | Built |
| P2.5 | W10 and W11 behind the harness gate | Built |
| P2.6 | The randomized exploration slot | Not built |
| P2.7 | Pooled-analysis tooling (shop strata reports, delta method, CUPED, interleaving) | Not built beyond the pooled read |

## Not built and deferred

**Phase 3 (not approved).** Embeddings and the embedder image (D2–D4, D24); EASE / SANSA; pgvector; STAN session kNN for W9; a card-ordering bandit; Meilisearch hybrid semantic search and `/similar`; image similarity; offline LLM-themed cards (D17); W18 buy it again and price-drop alerts (PR-11); category-to-category complements; a "don't use this purchase" control.

**Decided out by the owner.** D-Q4 (sensitive-category list, PR-7), D-Q5 (privacy-page paragraph), D-Q6 (consent mode, PR-15), D-Q6b (children switch, PR-8).

**Deferred within Phases 0–2.**

- P2.6 the randomized exploration slot (one in 8) with propensity logging.
- P2.7 pooled-analysis tooling beyond the built inverse-variance read; P2.8 tuning on real shops.
- The Meilisearch search tie-break on `product_stats.popularity_rank` (nightly partial updates); it ships with a planned one-off reindex. Search still breaks ties by stock, review count, featured.
- The Meilisearch "more like this" baseline in the offline harness.
- Account-level shopper controls (pause history, an account preference, account-wide not interested): controls are device-only.
- The default template (`template_key: default`) keeps `related_product_ids`; only bazaar reads `recs`.
