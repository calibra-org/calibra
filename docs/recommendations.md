# Recommendations: "Deals for you", category cards and smart suggestions

Design document, 2026-12-01. **Status: proposed.** The decisions in §10 are ready for the owner's sign-off. Scope: `apps/api`, `apps/web` (bazaar template), `apps/admin`, `packages/composer`. No code has changed yet.

This document turns five research reports (industry practice, algorithms, infrastructure, UX and privacy, and a map of our own code) into one plan. The full bibliography is in [recommendations-sources.md](recommendations-sources.md).

**How to read the evidence.** A statement followed by a link is a fact from that source. A statement marked **[I]** is our own inference, estimate or design choice. Facts about our own code name the file. All numbers marked [I] are starting values that the evaluation harness (§7) will tune.

**Who reads what.** The owner: §1 and §10.1. Whoever builds it: §3 to §9.

---

## 1. Executive summary

### 1.1 What we will build

A recommendation engine that lives inside our existing API and storefront, with no new servers and no new databases. It powers:

- **On the home page:**
  - "Deals for you": the shop's real discounts, ordered by what this shopper looked at.
  - Personal category cards like the ones in the Amazon screenshot: "Sports picks for you", "Keep shopping for phones", "Clothing under 500,000 toman".
  - "Inspired by your recent views" and "Picked for you".
- **On product pages:** "Similar items", "Shoppers who viewed this also viewed", and "Goes well with this" (titled "Frequently bought together" only when orders prove it).
- **In the cart and after checkout:** a smarter "Complete your cart" (the existing rail) and "For your next order".
- **On empty pages** (empty cart, no search results, 404): useful suggestions instead of a dead end.
- **For merchants:**
  - Composer sections to place these widgets.
  - Per-product picks in the product editor.
  - Exclusions and "sensitive" categories.
  - An Analytics page showing clicks and revenue from recommendations.

### 1.2 Why this works for small Iranian shops

- **It is useful on day one.** A new shop with no visitors still gets:
  - similar items from its own catalog (category, brand, attributes, price and the words in product names; a language model reading the product text joins in Phase 2);
  - real best sellers;
  - the merchant's own picks.

  Commercial engines need about 1,000 interactions before their personalized models switch on ([AWS Personalize](https://docs.aws.amazon.com/personalize/latest/dg/ECOMMERCE-use-cases.html)). Most of our shops will sit below that for a long time, so the widgets that need no history are the product **[I]**.
- **It learns one product at a time.** "People who viewed A also viewed B" appears for that pair once the evidence passes a statistical test, even in a small shop. Products without enough evidence keep their catalog-based suggestions.
- **The personal widgets need only the shopper's last few clicks.** "Deals for you" and the category cards work from what this visitor viewed, carted or bought in this shop, combined with the shop's live discounts. That is a lookup, not a trained model.
- **It is honest by default.** A widget shows only items it is confident about. Otherwise it shows a clearly titled fallback ("Special offers", "Best sellers") or hides. "Deals for you" only reorders the shop's public, real discounts. Nobody gets a personal price.
- **It is private by default.**
  - A shop never sees another shop's shoppers.
  - We keep no profile of a guest. A guest's personal suggestions are computed on each request from the history their own browser already keeps. (The anonymous visit statistics our shop analytics already collect feed only shop-wide counts such as "also viewed".)
  - Every personal widget says why it is there, and shoppers can clear it or switch it off.
- **It is Iran-proof.** Nothing calls a foreign AI service. Phase 2 adds one model, which is open-licence. We download it once and keep it in our own object storage.

### 1.3 Do we need a vector database? (your hypothesis)

**Short answer: not as a separate system.** Your instinct about the technique is partly right. It is just not where most of the value comes from.

- **What the terms mean.**
  - A *vector*, or *embedding*, is a list of a few hundred numbers that a language model computes from a product's text or image. Products about similar things get similar numbers.
  - A *vector database* stores millions of these vectors and finds the nearest ones quickly.
  - Large platforms use them to search huge catalogs and to give brand-new products sensible neighbours (eBay, Zalando, Allegro, Shopify; see §2).
- **What Amazon actually does.** Amazon's "customers who viewed/bought" engine is not a vector database. Amazon's engineers describe a related-items table built offline. It is served "as a series of lookups": take the related items of what you viewed, combine them, "filter out items already seen or purchased", and show the rest ([Smith & Linden 2017](https://cdn.amazon.science/76/9e/7eac89c14a838746e91dde0a5e9f/two-decades-of-recommender-systems-at-amazon.pdf)).
- **What the cards in your screenshot are made of [I].** That kind of table, plus three simple ingredients:
  - which categories you engage with;
  - which price range you browse;
  - which items are on discount.
- **Why our size makes this easy [I].** Our shops have tens to a few thousand products. Comparing one product's vector with all of them by brute force takes milliseconds. We will also precompute every product's neighbour list overnight, so no vector search runs while a page loads.
- **The decision:**
  - We **will** use embeddings (Phase 2) for "similar items" and for new products with no history.
  - We **will** store them as an ordinary column in our existing Postgres: no new database, and not even a database extension at first. The arithmetic runs in our own code.
  - We will **not** run a separate vector database (Qdrant, Milvus, Pinecone…). We add the pgvector extension to Postgres only when a shop outgrows in-memory scoring (about 20,000 products), and consider a separate system only past about 100,000 products with heavy traffic **[I]**.

### 1.4 What ships first, and what it costs

| Phase | What shoppers and merchants get | Effort [I] |
|---|---|---|
| 0 | <ul><li>Real best sellers: today's "best sellers" are really "most reviewed"</li><li>**Deals for you v0**</li><li>**Personal category cards v0**, reusing our existing 2×2 offer cards</li><li>Click and impression counting with a 10% holdout</li></ul> | ≈ 9 days |
| 1 | <ul><li>Product page: "Similar", "Also viewed", "Goes with"</li><li>"Inspired by your recent views" and "{category} under {price}" cards</li><li>Suggestions in the cart, after checkout and on empty pages</li><li>Merchant controls and a Recommendations analytics page</li><li>"Why am I seeing this?" and shopper controls</li></ul> | ≈ 18 days |
| 2 | <ul><li>Persian text embeddings: better "Similar", and cold start for new products</li><li>The full visitor profile</li><li>"Picked for you" and "Popular in your categories"</li><li>Deals for you v1</li><li>Pooled A/B testing</li></ul> | ≈ 18 days |
| 3 | Only when the numbers justify it: <ul><li>Stronger models for big shops</li><li>A bandit that picks which card shows</li><li>Semantic search and image similarity</li><li>Card themes written offline by a self-hosted language model</li></ul> | pick and choose, 2 to 10 days each |

"Days" means one engineer working with coding agents. Phases 0 to 2 need no new servers and no change to the database engine or its image, only ordinary migrations. Phase 2 adds one npm package, one model file and a second build of our worker image; the package needs your approval (§10.1).

### 1.5 What we need from you

Six questions in §10.1. The two that block work are:

- approving the one Phase 2 dependency: an embedding runtime, which also needs its worker to run on a Debian-based image instead of our usual Alpine one (§6.3);
- whether running one experiment across many shops is acceptable. No data crosses shops; only the variant assignment and aggregate results are shared.

---

## 2. How the leaders do it (condensed)

### 2.1 Amazon

- **The core engine is item-to-item.** "Related" means people who buy one item "are unusually likely to buy the other". The related-items table is a batch build. Recommendations are "a series of lookups" over everything in the customer's current context and past interests: combine, filter out seen or bought items, show the rest. The design "updates immediately on new information about a person's interests" and "can be explained in an intuitive way" ([Smith & Linden 2017](https://cdn.amazon.science/76/9e/7eac89c14a838746e91dde0a5e9f/two-decades-of-recommender-systems-at-amazon.pdf); original: [Linden, Smith & York 2003](https://ieeexplore.ieee.org/document/1167344)).
  - The 2017 paper cites a Microsoft Research estimate that about 30% of Amazon.com page views came from recommendations.
- **Relatedness is measured against chance.** Raw co-purchase counts are biased, because heavy buyers appear among the buyers of almost everything. Amazon models each of a customer's purchases as a separate chance to buy Y, then compares the observed count N with the expected count E:
  - `N − E` favours bestsellers.
  - `(N − E)/E` favours obscure items.
  - A chi-square score, `(N − E)/√E`, "strikes such a balance".
  - The authors add: "there is no one score that works best in all settings" (same source).
- **Views and purchases mean different things.** Around a television, people view other televisions (substitutes) but buy a wall mount and a Blu-ray player (complements). Purchases close together in time are stronger evidence, and order matters: the camera comes before the memory card (same source).
- **Choosing cards for a page is a separate problem.**
  - Each page region holds competing widgets. Business rules decide which are eligible.
  - A Bayesian model with Thompson sampling ranks them, and a re-ranker adds diversity.
  - The learning loop went "from multiple days to a couple of hours" ([Kanase et al., ORSUM 2022](https://ceur-ws.org/Vol-3303/paper3.pdf)).
- **Deals are a whole family of personalized features.**
  - "Keep shopping for" shows "previously viewed items that include … offers, along with personalized deal recommendations inspired by their browsing history", organized into categories ([About Amazon](https://aboutamazon.com/news/retail/amazon-makes-shopping-prime-day-2024-deals-easier)).
  - The 2024 homepage groups products by interest and past searches ([About Amazon](https://www.aboutamazon.com/news/retail/amazon-homepage-redesign-features)).
  - Shoppers can view and correct the signals on an "About You" page ([About Amazon](https://www.aboutamazon.com/news/retail/amazon-about-you-personalization-preferences)).

### 2.2 Digikala (Iran)

- **In-house since 1398 (2019)**, after using external services. It runs three recommender types: personalized (from views, searches, carts and purchases), substitute (similar specifications, on the product page) and complementary (accessories after a purchase). Each signal type gets a fixed weight ([TechRasa, 1399](https://techrasa.com/fa/%D8%A7%D9%84%DA%AF%D9%88%D8%B1%DB%8C%D8%AA%D9%85%E2%80%8C%D9%87%D8%A7%DB%8C-%D9%87%D9%88%D8%B4%D9%85%D9%86%D8%AF-%D8%AF%DB%8C%D8%AC%DB%8C-%DA%A9%D8%A7%D9%84%D8%A7%D8%9B-%D8%A7%D8%B3%D8%AA%D8%B1%D8%A7/)).
- **A personalized, tab-based homepage** built from each user's searches, purchases and interests (1403 report, [Zoomit](https://www.zoomit.ir/tech-iran/447924-digikala-ai-smart-shopping-2024/)).
- **Labels Iranian shoppers already know:** «بر اساس بازدیدهای اخیر شما» ("based on your recent visits") and «دسته‌بندی‌های منتخب برای شما» ("selected categories for you"). The second is the Persian equivalent of Amazon's category cards ([Digikala Mag page chrome](https://www.digikala.com/mag/new-digikala-rewrite-project-launched/)).
- **«پیشنهاد شگفت‌انگیز» (Incredible Offers) is a scheduled, public deals band, not a personal one** ([Digikala Mag](https://www.digikala.com/mag/incredible-offers-introduction/)). To an Iranian shopper, "deal" means a public, timed discount **[I]**.
- **The "Dia" assistant (Aban 1405)** runs on several local models, with the stated aim of reducing dependence on external models ([Zoomit](https://www.zoomit.ir/report/471252-digikala-unveils-dia-ai-shopping-assistant/)). Iran's market leader is building in-house and self-hosting.

### 2.3 Shopify (the closest analogue: millions of small merchants)

- **"Related" products** are generated "based on sales data, product descriptions, and collection relationships".
  - The description-similarity strategy is "only available to merchants with an English storefront".
  - **Complementary products are manual only.**
  - Merchants can add up to 10 manual picks of each kind ([Shopify Help](https://help.shopify.com/en/manual/online-store/search-and-discovery/product-recommendations); [API](https://shopify.dev/docs/api/storefront/latest/queries/productRecommendations)).
- **Strategies differ by merchant segment.** Shopify gives each segment the strategy that does best offline, then adapts per merchant with multi-armed bandits, so new stores get "decent recommendations without waiting" ([Falk & Karako, RecSys 2022](https://api.crossref.org/works/10.1145%2F3523227.3547393); abstract only, a secondary source).
- **Their reference theme** loads recommendations only as the section nears the viewport and defaults to 4 items ([Dawn](https://github.com/Shopify/dawn)).
- **Lesson [I]:**
  - Text similarity needs a model that handles the shop's language; ours must handle Persian.
  - Complements are where merchant curation is worth the effort.
  - Strategy should depend on the shop's data tier.

### 2.4 Others worth copying from

- **Alibaba (EGES)** ([KDD 2018](https://arxiv.org/abs/1803.02349)):
  - Behaviour is cut into 1-hour sessions.
  - Noise is removed: clicks under 1 second and spam users.
  - Cold items get a representation from their attributes (shop, brand, category, price level).
  - A well-tuned item-CF baseline beat plain graph embeddings.
- **Allegro** runs one architecture for three widgets ([2025](https://arxiv.org/html/2508.03702v1)):
  - "Similar", trained on co-views.
  - "Complement", trained on co-purchases plus a category-to-category complement map.
  - "Inspire": the user's last 100 views over 7 days, **grouped by category**, with the newest view in each group used as a query. This is the closest documented algorithm to Amazon's category cards **[I]**.
- **Zalando** ranks candidates, then applies a **policy layer** for business rules: inject fresh items, down-rank recent re-purchases, and break up runs of the same brand ([2024](https://arxiv.org/html/2409.02856v2)).
- **Pinterest (PinnerSage).** One vector per user blurs several interests, so they cluster a user's actions and keep one representative per interest ([KDD 2020](https://arxiv.org/abs/2007.03634)).
- **Netflix.** Every row on the page is a theme with its own evidence (why it is shown). Row selection started as rule-based templates ([Netflix tech blog, mirror](https://gwern.net/doc/www/netflixtechblog.com/2f5717e8bbdc98d2caf5c7a972359fbb7e7c0b28.html)).
- **eBay** moved "items based on your recent views" from batch to near-real-time: click events → user embedding → nearest neighbours. Freshness went from 1–2 days to seconds ([eBay](https://innovation.ebayinc.com/stories/building-a-deep-learning-based-retrieval-system-for-personalized-recommendations/)). This works at eBay's scale; at ours, the freshness comes from scoring at request time (§6.6) **[I]**.

### 2.5 Vendors serving small merchants: data floors and fallbacks

| Vendor | Minimum data before learned models (as documented) | Fallback behaviour |
|---|---|---|
| [AWS Personalize](https://docs.aws.amazon.com/personalize/latest/dg/ECOMMERCE-use-cases.html) | 1,000 interactions, and 25 users with at least 2 each; 50,000 interactions from 1,000 users for quality | Auto-excludes purchased items |
| [Google Vertex AI Search for commerce](https://docs.cloud.google.com/retail/docs/create-models) | "Others you may like" / "Recommended for you": ≈ 10,000 events of each type in 90 days; "Similar items" needs **no** user events (100 SKUs) | Buy-it-again falls back to popular items |
| [Algolia Recommend](https://www.algolia.com/doc/guides/algolia-recommend/overview) | Frequently bought together: ≥ 1,000 multi-item conversions; related items: ≥ 10,000 clicks and conversions; trending: ≥ 250–500 conversions | A fallback search query when a model returns nothing |
| [Clerk.io](https://help.clerk.io/platform/recommendations/best-practices/) | n/a | Unknown product → visitor recommendations → best sellers |
| [Recombee](https://docs.recombee.com/recommendation_logics) | n/a | Ships a composite logic, `products-from-top-category-for-you`: Amazon's category card as a product |

**[I]** Copy their widget menu, data floors and fallback chains, not their services. They are US-hosted and unreachable from Iran.

### 2.6 What the screenshot is made of [I]

Amazon has not published how its 4-tile homepage cards are built. From the sources above, the most likely recipe is:

| Card in the screenshot | Ingredients | Our widget |
|---|---|---|
| "Deals for you" | Items on discount ∩ (items you viewed, their neighbours, your top categories), ranked by relevance × deal quality | W8 |
| "Score the top PCs & Accessories", "Gear up to get fit" | Your top categories by recent engagement (time-decayed), filled with that category's best products or sub-categories, with a themed headline | W6 (headline set by the merchant per category) |
| "Apparel under $25" | A top category × the price range you browse, snapped to a round number | W7 |
| Which cards appear, and in which order | A per-slot bandit, with eligibility set by business rules | Fixed by the Composer now, a bandit in Phase 3 |

### 2.7 Lessons that transfer

1. **The backbone is a related-items table plus lookups at request time** (Amazon). We precompute one per shop.
2. **Co-views give substitutes, co-purchases give complements** (Amazon; [McAuley et al. 2015](https://arxiv.org/abs/1506.08839); Allegro). Two different widgets, two different titles.
3. **Measure co-occurrence against chance and remove noise** (Amazon, Alibaba). §4.4 uses a test that stays reliable at tiny counts.
4. **Catalog content carries the cold start.** Google's "Similar items" needs no events. Alibaba uses attributes for cold items. Shopify's text strategy is English-only. We need a Persian-capable model (§6.3).
5. **Every vendor has data floors and explicit fallback chains.** Ours are in §3 and §4.1.
6. **Choosing items for a widget and choosing widgets for a page are separate problems** (Amazon, Netflix). The Composer fixes the slots, and the engine fills them.
7. **Business rules and diversity live outside the scorer** (Zalando's policy layer; Amazon filters seen and bought items). See §4.9.
8. **Simple, tuned methods are hard to beat** ([Dacrema et al. 2019](https://arxiv.org/abs/1907.06902); [Ludewig et al. 2021](https://arxiv.org/abs/1910.12781); Alibaba's item-CF baseline). Data quality, filters and evaluation come before model sophistication.
9. **Multi-tenant platforms pick a strategy per segment and adapt per merchant** (Shopify). We will not pool behaviour across shops (§6.11).
10. **Every widget states its reason** (Amazon, Netflix, Digikala's labels). Titles name the source.
11. **Measurement is built in** (Shopify's attribution parameters; Amazon's preference for down-session value over clicks). Impressions and clicks are logged from the first release.

**What we do not copy:** two-tower models, GNNs, generative recommenders ([HSTU](https://arxiv.org/abs/2402.17152), [Shopify's generative discovery](https://shopify.engineering/generative-discovery)), streaming stacks (Kafka/Flink) and hosted APIs. The reasons, and when we would revisit, are in §4.12.

---

## 3. Widget catalogue

### 3.1 Data tiers, in short

Each shop is placed in a tier every night (§4.1). The tier decides which algorithm a widget uses. Per-product and per-pair gates matter more than the tier.

| Tier | Shop's last 90 days [I] | Meaning |
|---|---|---|
| **T0 Cold** | < 1,000 product views, or < 30 sellable products | Catalog content, merchant picks and popularity. Personal widgets still work from the visitor's own history. |
| **T1 Warm** | 1,000–10,000 product views | Behavioural pairs wherever they pass the gate (§4.4) |
| **T2 Active** | 10,000–250,000 product views (about Google's floor for its learned models) | Phase 3 models (EASE, session kNN) become candidates |
| **T3 Large** | > 250,000 product views, or > 20,000 sellable products | Per-shop tuning; a vector index only if content lists outgrow the nightly budget |

### 3.2 Overview

"Public" widgets render inside the cached page shell. "Personal" widgets render as client islands with a public fallback (§6.8).

| ID | Widget | Pages | Kind | Phase | Surface |
|---|---|---|---|---|---|
| W1 | Similar items | Product | Public | 1 (2: embeddings) | `pdp_related` (`source: auto`) |
| W2 | Shoppers who viewed this also viewed | Product | Public | 1 | `pdp_related` (`source: also_viewed`) |
| W3 | Goes well with this / Frequently bought together | Product | Public | 1 | new `pdp_bought_together` |
| W4 | Recently viewed | Home, product, cart, empty states | Personal | exists | `recently_viewed`, `pdp_recently_viewed` |
| W5 | Keep shopping for {category} (card) | Home | Personal | 0 | `offer_grids` with `personalize` on |
| W6 | {category} picks for you (card) | Home | Personal | 0 | `offer_grids` with `personalize` on |
| W7 | {category} under {price} (card) | Home | Personal | 1 | `offer_grids` with `personalize` on |
| W8 | **Deals for you** | Home (cart later) | Personal | 0 (v1 in 2) | new `deals_for_you` |
| W9 | Inspired by your recent views / Because you viewed X | Home, product | Personal | 1 | new `for_you_rail` (`source: browsing`) |
| W10 | Popular in your categories | Home | Personal | 2 | `for_you_rail` (`source: trending_categories`) |
| W11 | Picked for you | Home | Personal | 2 | `for_you_rail` (`source: picked`) |
| W12 | Complete your cart (upgraded) | Cart | Personal (live page) | 1 | fixed cart UI |
| W13 | For your next order | Checkout success | Personal (live page) | 1 | fixed UI |
| W14 | Empty-state and no-results suggestions | Empty cart, search, 404, empty lists | Mixed | 1 | fixed UI |
| W15 | Best sellers, now from real sales | Home, category, search landing | Public | 0 | `best_sellers`, `cat_ranked`, `category_rail` |
| W16 | Trending this week | Home, category | Public | 0 | `best_sellers` (`rank: trending`), `category_rail` sort |
| W17 | New arrivals | Home, category | Public | exists | `newest_rail`, `cat_newest` |
| W18 | Buy it again | Account, home (members) | Personal | 3 | account page |

### 3.3 Widget specifications

For each widget below:

- **Fallback** is the chain the engine walks until it has enough sellable items (§4.9). A fallback always shows its *own* honest title, never the personal one.
- Titles are given in Persian and English. Existing strings are reused where they exist (`apps/web/messages/bazaar/*/home.json`).
- A product name inside a Persian sentence is wrapped in `<bdi>`.

**W1 Similar items**: «کالاهای مشابه» / "Similar items"
- **Placement:** the first rail in the product page's `rails` zone. On an out-of-stock product it should sit higher, which is a template change in Phase 1 **[I]**.
- **Signal:** the product itself; its co-views from T1 up.
- **Algorithm by tier:**
  - T0: merchant "similar picks" first, then content similarity (§4.5).
  - T1–T3: the per-product hybrid of gated co-view and content (§4.6).
  - Phase 3 may swap the co-view part for EASE where the harness shows a gain.
- **Fallback:** merchant picks → hybrid → content → same leaf category by popularity → parent category by popularity → hide (fewer than 4 items).
- **Cache:** public. Cached per shop + locale + product, tagged `t:{slug}:recs:{id}` plus the existing catalog tags.

**W2 Shoppers who viewed this also viewed**: «کسانی که این کالا را دیدند، این‌ها را هم دیدند» / "Shoppers who viewed this also viewed"
- **Placement:** product `rails`, below W1. Alternatively a shop can switch `pdp_related` to this source.
- **Signal:** co-views only.
- **Algorithm by tier:**
  - T0: hidden.
  - T1+: gated co-view lists, ranked by the shrunk cosine score (§4.4).
- **Fallback:** if the product has fewer than 4 gated neighbours, the slot shows W1's list under W1's title, then hides. Content-based data never appears under the "also viewed" title.
- **Cache:** public.

**W3 Goes well with this / Frequently bought together**: «مناسب برای استفاده با این کالا» / "Goes well with this". The title becomes «معمولاً با هم خریده می‌شوند» / "Frequently bought together" only when at least 2 of the items come from real co-purchases.
- **Placement:** product `rails`, after W1. The buy box is locked in the Composer, so a compact "goes with" row inside it would be a later template change.
- **Signal:** the merchant's cross-sells, co-purchases and co-carts.
- **Algorithm:**
  1. Merchant cross-sells, in their drag-and-drop order.
  2. Gated co-purchase pairs.
  3. Gated co-cart pairs.

  Complements exclude products in the anchor's own leaf category, because those are alternatives, unless the merchant picked them **[I]**.
- **Fallback:** hide. Baymard found that padding with weak suggestions makes users distrust all suggestions ([Baymard](https://baymard.com/blog/product-recommendations-cart)).
- **Cache:** public.

**W4 Recently viewed**: «بازدیدهای اخیر شما» / "Recently viewed" (existing).
- Already shipped: members' history is stored on the server and guests' history in the browser.
- Phase 1 adds "remove", "not interested" and the shopper's pause switch (§8.2).

**W5 Keep shopping for {category}**: «ادامهٔ خرید در {category}» / "Keep shopping for {category}"
- **Placement:** one of the personal offer cards on the home page.
- **Signal:** the visitor's views in the last 14 days.
- **Algorithm (§4.8, cards):** the visitor's top category with at least 2 viewed products that were not bought. Tiles are those products, newest first, topped up with their neighbours.
- **Fallback:** the slot takes the next card type.
- **Cache:** personal island.

**W6 {category} picks for you**: default «منتخب {category} برای شما» / "{category} picks for you", with the subtitle «بر اساس بازدیدهای شما» / "Based on your views".
- **Placement:** Amazon's quad cards. We reuse the existing 2×2 offer card (`OfferGrids` in `apps/web/src/templates/bazaar/home/sections.tsx`), which today shows the shop's first top-level categories in tree order (`planCategorySections` in `apps/web/src/templates/bazaar/lib/home.ts`).
- **Headline:** the merchant can set one per category in the category editor (e.g. «آماده برای ورزش» / "Gear up to get fit").
- **Signal:** category affinity lift (§4.7).
- **Algorithm:** §4.8, cards. It works in every tier, because it needs only the visitor's events and the shop's category shares. Phase 2 ranks the tiles using the visitor's interest vectors.
- **The card's link** goes to the category page. Today a category listing shows only products linked to that category directly, not its children's (`apps/web/AGENTS.md`, "Known API gaps"). Until that gap closes, a card may only use a category whose own listing holds at least 8 sellable products, so "See all" never lands on a near-empty page **[I]**.
- **Fallback:** today's offer cards, with their existing titles «برترین‌های {category}» / "Top in {category}" and «تخفیف‌های {category}» / "Deals in {category}".
- **Cache:** personal island; the fallback is in the shell.

**W7 {category} under {price}**: «{category} زیر {price}» / "{category} under {price}". The price is formatted by the shop's currency settings («تومان» / "Toman").
- **Placement:** a personal offer card.
- **Signal:** category affinity plus the price range the visitor browses in that category.
- **Algorithm:** the price-band rule in §4.8. Every tile really is priced at or below the threshold.
- **Fallback:** the slot becomes a W6 card.

**W8 Deals for you**: «تخفیف‌های مخصوص شما» / "Deals for you", with the subtitle «از میان کالاهایی که دیده‌اید و کالاهای مشابه» / "From items you viewed and similar ones".
- **Placement:** home, by default just below the first screen (§3.4). The cart page comes later.
- **Signal:** the visitor's history (seeds) × the shop's live public discounts (curated deals and active sale prices).
- **Algorithm (§4.8):**
  - Phase 0: direct hits + category affinity + deal quality.
  - Phase 1: adds neighbour relevance.
  - Phase 2: adds interest vectors, embedding-based diversity and an exploration slot.
- **Fallback:** the shop's live deals in the merchant's own order, under the existing title «پیشنهادهای ویژه» / "Special offers". Hide when the shop has no live discount.
- **Cache:** personal island; the fallback is in the shell (tag `deals`).

**W9 Inspired by your recent views**: «بر اساس بازدیدهای اخیر شما» / "Inspired by your recent views".
- **Single-seed variant:** «چون «{product}» را دیدید» / "Because you viewed “{product}”".
- **Placement:** home, and the bottom of the product page.
- **Signal:** the last 5 products viewed.
- **Algorithm by tier:**
  - T0: union of the seeds' content neighbours, weighted by recency (§4.8).
  - T1+: union of the seeds' hybrid neighbours.
  - Phase 3: session kNN (STAN) for T2 and up.
- **Fallback:** W16 (trending, under its own title) → hide.

**W10 Popular in your categories**: «پرطرفدارهای {category}» / "Popular in {category}"
- **Placement:** home.
- **Signal:** the visitor's top 2 categories × the shop's trending lists.
- **Algorithm:** the per-category lists for the visitor's top affinity categories, merged (§4.8).
  - T0: decayed popularity per category, because trending needs volume.
  - T1: the trend score with 3-day vs 28-day windows (§4.3).
  - T2+: 24-hour vs 7-day windows.
- **Fallback:** shop-wide W16.

**W11 Picked for you**: «پیشنهاد برای شما» / "Picked for you", with the subtitle «بر اساس بازدیدها و خریدهای شما در همین فروشگاه» / "Based on what you viewed and bought in this shop".
- **Placement:** home, lower down. The list is capped at 24 items, never an endless feed (§8.1).
- **Signal:** the full profile. It needs at least 3 weighted events.
- **Algorithm:** a calibrated merge of several sources (§4.8).
  - T0: popular products in the visitor's affinity categories, plus content neighbours of the seeds.
  - T1+: the same with hybrid neighbours.
  - T2+: EASE scores join the merge if the harness shows a gain (Phase 3).
  - Every tier gains the interest-vector source in Phase 2.
- **Fallback:** W15 → hide.

**W12 Complete your cart**: the existing title «سبدتان را کامل کنید» / "Complete your cart" (`apps/web/messages/bazaar/*/cart.json`) stays; it already reads as complements.
- **Placement:** below the checkout button, never inside checkout ([Baymard](https://baymard.com/blog/product-recommendations-cart); [Clerk](https://help.clerk.io/platform/recommendations/best-practices/)).
- **Signal:** the cart's lines.
- **Algorithm:** §4.8, cart. It upgrades today's "complete your cart", which merges the curated related lists of up to 3 cart products (`rankRelated` in `apps/web/src/lib/cart.ts`).
  - T0: merchant cross-sells only.
  - T1+: plus gated co-purchase and co-cart pairs.
- **Fallback:** hide. The existing "popular" rail stays, now fed by real best sellers.
- **Rendering:** on the server; the cart page is already live.

**W13 For your next order**: «برای سفارش بعدی» / "For your next order"
- **Placement:** the checkout success page, below the order summary ([Baymard](https://baymard.com/blog/order-confirmation-page)).
- **Algorithm:** complements of the purchased items (merchant picks → co-purchase → co-cart), excluding what was just bought.
- **Guests:** the success page cannot read a guest's order today (`apps/web/AGENTS.md`, "Known API gaps"), so guests get W9 from their browser history instead.
- **Fallback:** W15.

**W14 Empty states**
- **Empty cart:** «سبد خرید شما خالی است» / "Your cart is empty". Shows recently viewed → saved for later → best sellers.
- **No search results:** ours is already not a dead end (`apps/web/src/templates/bazaar/catalog/no-results.tsx`): it shows search tips, category chips and a «پرفروش‌ترین‌ها» / "Best sellers" rail. 68% of sites leave this page a dead end ([Baymard](https://baymard.com/blog/no-results-page)). We add:
  - the browser's recently viewed list (Phase 1);
  - real best sellers in the existing rail (Phase 0, through the sort fix);
  - the shop's most searched terms as suggestion chips, from `search_terms_daily` (Phase 2). Only terms with at least 5 searches in 30 days that return results, so one person's rare query is never shown to others **[I]**.
- **404:** «صفحه‌ای که دنبالش بودید پیدا نشد» / "We couldn’t find that page". Shows top categories + best sellers (public, cached).
- **Empty wishlist or empty history:** best sellers, then new arrivals.

**W15 Best sellers**: «پرفروش‌ترین کالاها» / "Best sellers" (existing).
- **Today's problem:** every "best seller" surface sorts by review count. In `applyStorefrontSort` (`apps/api/app/services/catalog/product_listing.ts`), the `popularity` sort is `ORDER BY products.review_count DESC`, yet the bazaar labels that sort «پرفروش‌ترین» / "Best selling" (`apps/web/messages/bazaar/*/catalog.json`), and about twenty call sites (home, mega menu, search, cart, product-page fallback, no-results) use it as "best sellers".
- **Phase 0:** `popularity` finally means what its label says: units actually sold (§4.3). This needs no tier: a shop either has orders or ranks by engagement.
- **Fallback:** when the shop has fewer than 10 orders in 90 days, the list ranks by engagement and the rail is titled «پربازدیدترین کالاها» / "Most viewed" (the API reports which basis it used); then new arrivals.

**W16 Trending this week**: «پرطرفدارهای این هفته» / "Trending this week"
- **Algorithm:** the trend score (§4.3), with 3-day vs 28-day windows in T0–T1 and 24-hour vs 7-day windows from T2.
- **Fallback:** W15 when no product has at least 3 recent weighted events.

**W17 New arrivals**: «تازه‌ترین کالاها» / "New arrivals" (existing). Unchanged.

**W18 Buy it again**: «خرید دوباره» / "Buy it again"
- **Phase 3.** Members only, for products in categories the merchant marks as consumable, timed by each category's usual repurchase interval.

### 3.4 Where widgets sit on a page (recommended defaults) [I]

- **Home:**
  1. Hero and shortcuts.
  2. The curated deals band (public).
  3. *End of the first screen.*
  4. **Deals for you** (W8).
  5. **Personal offer cards** (W5/W6/W7).
  6. The merchant's own sections.
  7. **Inspired by your recent views** (W9).
  8. Best sellers / trending (W15/W16).
  9. **Picked for you** (W11).
  10. Trust strip.

  Clerk puts visitor recommendations right below the hero ([Clerk](https://help.clerk.io/platform/recommendations/best-practices/)), and NN/g puts individual rows above generic promotions ([NN/g](https://www.nngroup.com/articles/recommendation-guidelines)). We start just below the first screen, so that swapping the fallback for personal content is never visible. Personal rows move up once the "no-flash" step ships in Phase 2 (§6.8).
- **Product page:**
  1. Buy box and details.
  2. Similar (W1).
  3. Goes with (W3).
  4. Also viewed (W2).
  5. More from this brand (existing).
  6. Because you viewed (W9).
  7. Recently viewed (W4).

  Clerk puts the best alternatives first and cross-sells after them (same source). Baymard asks for alternatives and accessories to be kept apart and labelled clearly ([Baymard](https://baymard.com/blog/product-page-suggestions)).
- **Cart:**
  1. Lines.
  2. Totals and checkout button.
  3. Complete your cart (W12).
  4. Recently viewed.
  5. Best sellers.

- **Checkout:** no recommendations at all.

---

## 4. Algorithms

### 4.1 Tiers, gates and minimum data

A nightly job computes each shop's counts and tier into `rec_shop_state` (§5.2). Gates work at four levels:

| Level | Gate [I] | Effect when the gate fails |
|---|---|---|
| Shop (tier) | §3.1 | Picks the default algorithm family per widget |
| Pair (i, j) | At least 2 distinct baskets (3 for carts), positive association, and a log-likelihood ratio of at least τ (§4.4) | The pair does not exist as a behavioural neighbour |
| Item i | At least 4 gated neighbours for a behavioural-only widget (W2) | W2 falls back to W1; hybrid widgets weight content more (§4.6) |
| Visitor | Widget-specific (table below) | The personal widget keeps its public fallback |

Minimum data per personal widget (seeds are the visitor's events, §4.7):

| Widget | Needs [I] |
|---|---|
| W5 Keep shopping for | At least 2 viewed products, not bought, in one card-level category within 14 days |
| W6 Category picks | Category weight W(c) ≥ 2 (two views, or one cart add), lift > 1, and at least 8 sellable products in the category |
| W7 Price band | At least 3 viewed products in the category, the visitor's price level ≤ 0.6, a price spread (p90/p10) ≥ 2.5, and at least 6 sellable products under the threshold |
| W8 Deals for you | At least 2 product views (or one cart, wishlist or alert) in 30 days, and at least 4 eligible discounted products after filters |
| W9 Inspired | At least 1 recent view whose neighbours yield at least 6 items |
| W10 Popular in yours | One eligible affinity category with at least 6 items in its trending or popular list |
| W11 Picked for you | At least 3 weighted events, and at least 8 items after filters |

The rule "at least 2 views before inferring an interest" follows NN/g: users don't want a curiosity click to haunt them, and deliberate actions should count for more ([NN/g](https://nngroup.com/articles/recommendation-expectations)).

### 4.2 Signals, weights and time decay

| Signal | Where it lives | Weight w [I] | Half-life H [I] | Used for |
|---|---|---|---|---|
| Product view | Members: `recently_viewed_products` (newest 50). Guests: the browser list (30 entries, each `{id, at}`). Everyone: `analytics_events` (+`product_id`, Phase 1) | 1 | 7 days | Profile, co-view, popularity |
| Repeat view (same product, another day) | Same | +0.5 | 7 days | Profile |
| Add to cart | `cart_items`; a guest's cart via the cart cookie | 3 | 14 days | Profile, co-cart, popularity |
| Wishlist add | `wishlist_items` | 3 | 30 days | Profile |
| "Notify me" (price drop / back in stock) | `product_alerts` | 3 | 30 days | Profile; Deals for you (a direct hit) |
| Purchase | `orders` + `order_line_items` | 5 | 60 days | Complements, affinity. **Excluded** from substitute widgets |
| Search query | Not stored today. Phase 1 keeps an aggregate only; guests' recent searches stay on the device | — | — | Query → category affinity (Phase 2) |
| "Not interested" | New: on the device for guests, in the account for members | Hard exclude | — | Filters |

Each event e contributes:

```
w_e = w(type_e) · 2^(−age_e / H(type_e))
```

Deliberate actions outweigh views. Nosto weights carts most in its personalized logic ([Nosto](https://help.nosto.com/en/articles/586470-recommendations-glossary)), and Digikala uses a fixed weight per signal type ([TechRasa](https://techrasa.com/fa/%D8%A7%D9%84%DA%AF%D9%88%D8%B1%DB%8C%D8%AA%D9%85%E2%80%8C%D9%87%D8%A7%DB%8C-%D9%87%D9%88%D8%B4%D9%85%D9%86%D8%AF-%D8%AF%DB%8C%D8%AC%DB%8C-%DA%A9%D8%A7%D9%84%D8%A7%D8%9B-%D8%A7%D8%B3%D8%AA%D8%B1%D8%A7/)).

### 4.3 Popularity, best sellers and trending

Time-aware popularity improves on all-time "most popular" by 70% or more on offline accuracy ([Ji et al., SIGIR 2020](https://arxiv.org/abs/2005.13829)). Adobe's "trending" compares a 24-hour window with a 72-hour one ([Adobe](https://experienceleague.adobe.com/en/docs/commerce-merchant-services/product-recommendations/getting-started/behavioral-data)).

```
pop(i)   = Σ_e w(type_e) · 2^(−age_e / 7 days)               views, cart adds, purchases; last 90 days
sold(i)  = Σ_orders min(qty, 3) · 2^(−age / 14 days)         orders in processing or completed; last 90 days
trend(i) = (c_s(i) + α) / (c_l(i) · T_s/T_l + α) · ln(1 + c_s(i))      require c_s(i) ≥ 3
           c_s, c_l = weighted events in the short and long windows
           T0–T1: 3 days vs 28 days;  T2+: 24 hours vs 7 days;  α = 3
rate(i)  = (k + m · p0) / (n + m)                            CTR or conversion with a Beta prior; m = 20, p0 = the widget's mean
```

- **Views before Phase 1.** Until `analytics_events` gets a `product_id` (P1.1), `pop(i)` reads views from the existing `analytics_daily` page rollup, joined to products by slug.
- **The `popularity` sort keeps its key and its shopper label, and finally means it** (decision D11). The bazaar already labels it «پرفروش‌ترین» / "Best selling". It now ranks by `sold(i)`, then `pop(i)`, then review count. When the shop had fewer than 10 orders in the last 90 days it ranks by `pop(i)` alone, and the API says so (`ranked_by: sales | engagement`), so a rail can title itself honestly (W15). Every surface and every stored Composer setting that says `popularity` improves with no data migration.
- **The default template's label changes too.** It calls the same sort «پربازدیدترین نظرها» / "Most reviewed" today (`apps/web/messages/{fa,en}.json`). It becomes «پرفروش‌ترین» / "Best selling", so both templates say what the sort does.
- **New sorts:** `trending` (by `trend(i)`, ties by `pop(i)`), and `most_reviewed`, which keeps the old order available.
- **Search ranking:** Meilisearch's tie-break moves from `review_count` to a nightly `popularity_rank` field, pushed as a partial update only for products whose rank changed.

### 4.4 Item-to-item co-occurrence

**Baskets** (§5.4 lists the noise filters applied first):

| Relation | Basket | Window [I] | Basket half-life [I] |
|---|---|---|---|
| `co_view` | One visit (30-minute session, already built by our ingest) with ≥ 2 distinct product views; the first 20 distinct products in time order | 90 days (the raw retention) | 30 days |
| `co_cart` | One cart with ≥ 2 distinct products, including abandoned carts | 180 days | 60 days |
| `co_buy` | One order (not cancelled, refunded or draft) with ≥ 2 distinct products, plus a customer's orders within 30 days merged into one basket | 365 days | 180 days |

**Counts** are decayed. With ω_b = 2^(−age_b / H), the decayed totals are:

- n_i = Σ ω_b over baskets containing i;
- n_ij = Σ ω_b over baskets containing both i and j;
- n = Σ ω_b over all baskets.

m_ij is the raw (undecayed) number of distinct baskets that contain both.

**Gate: Dunning's log-likelihood ratio (G²).** It keeps a pair only if the two items co-occur more often than chance would explain:

```
k11 = n_ij           k12 = n_i − n_ij
k21 = n_j − n_ij     k22 = n − n_i − n_j + n_ij
G²  = 2 · Σ_cells k · ln( k · n / (row_total · column_total) )          with 0 · ln 0 = 0

keep (i, j) when  m_ij ≥ m_min  and  n_ij > n_i · n_j / n  and  G² ≥ τ
m_min = 2 (co_view, co_buy), 3 (co_cart);   τ = 6.63 (p ≈ 0.01, one degree of freedom) to start
```

**Rank surviving neighbours by shrunk cosine**, and keep the top K = 30 per item per relation:

```
cf(i, j) = n_ij / sqrt(n_i · n_j) · n_ij / (n_ij + h)        h = 5 to start
```

**Why this combination:**

- **It is Amazon's principle in a form that works at small counts.** Amazon compares observed co-occurrence with what chance predicts. The G² form of that comparison was designed for small, rare counts, where chi-square approximations mislead ([Dunning 1993](https://aclanthology.org/J93-1003/)).
- **It is proven in practice.** It is how Apache Mahout picks co-occurrence "indicators" for recommendations ([Mahout docs, mirror](https://apache.googlesource.com/mahout/+/master/docs/latest/tutorials/map-reduce/recommender/intro-cooccurrence-spark.md)).
- **The second step orders by strength.** Shrunk cosine orders the significant pairs by effect size without letting one coincidence win **[I]**.
- **Alternatives are tested, not adopted.** Amazon's z-score `(N − E)/√E` with heavy-buyer correction runs as an alternative scorer in the harness (§7.1). It is adopted only if it wins.
- **A caveat we accept [I].** G² is computed on time-decayed counts, which are not whole numbers, so it is a well-behaved filter rather than a formal significance test. The raw-count minimum `m_ij` keeps it honest at the small end.

**How each relation is used:**

- `co_view` feeds W2 and the behavioural part of W1 and W9 (substitutes).
- `co_buy`, then `co_cart`, feed W3, W12 and W13 (complements).
- Time order (camera before memory card) is a Phase 3 refinement, evaluated in the harness before adoption **[I]**.

The arithmetic is cheap at our sizes **[I]**. A basket of at most 20 items gives at most 190 pairs. A shop with 20,000 multi-view visits aggregates at most ≈ 4M pair rows in a few seconds. Scoring and top-K selection are pure TypeScript functions over the aggregated counts, with unit tests.

### 4.5 Content similarity

**Phase 1: catalog fields and title words (no model).** For an anchor i and a candidate j under the same parent category (at most 500 candidates):

```
attr(i, j) = 0.30 · tree + 0.25 · title + 0.20 · terms + 0.15 · price + 0.10 · brand

tree  = depth(lowest common category) / max(depth_i, depth_j)          1 = same leaf category
title = TF-IDF cosine of the folded product-name words (fa and en),
        with the shop's own catalog as the vocabulary                  "گوشی سامسونگ ۲۵۶ گیگ" shares brand, type, size
terms = Σ idf(t) over shared attribute terms and tags
        / Σ idf(t) over all of either product's terms and tags         idf: rare terms count more
price = 2^(−|log2(p_i / p_j)|)                                         1 at equal price, 0.5 at double
brand = 1 if same brand, else 0
```

- **Our catalog already has what this needs:** category trees, brands, attribute terms, tags, names in both locales and the denormalized `current_price` on `products`.
- **Why the title term [I].** Small shops often have coarse trees (one spin shop files 500 products under 7 categories) and few attributes, while their product names carry the brand, the product type, the model and the size. Word overlap is cheap and catches most of that before any model exists.
- **Words are folded first** with `foldSearchText` (`apps/api/app/services/search/text.ts`): Arabic yeh and kaf, diacritics, tatweel, half-spaces and Persian digits, exactly as the Meilisearch documents are folded today.

**Phase 2: text embeddings.**

- `emb(i, j)` is the cosine similarity of two product vectors (§6.3).
- The content score becomes `0.5 · rank(emb) + 0.5 · rank(attr)` **[I]**, with the weights tuned in the harness.
- **The text we embed** is a fixed template: product name, category path, brand, key attributes and the first ~300 characters of the description.
  - It runs through the same folding as search first (`foldSearchText`, above). The city-name normaliser `iran_text_normalize.ts` is the wrong tool: it strips prefixes such as «شهر».
  - It is prefixed with `query: `, because the model card says to use that prefix "for symmetric tasks such as semantic similarity" ([multilingual-e5-base](https://huggingface.co/intfloat/multilingual-e5-base)).
- Content-based models can match ID-based ones even for products with plenty of history, when the encoders are strong ([Yuan et al., SIGIR 2023](https://arxiv.org/abs/2303.13835)). So content is more than a cold-start crutch.

### 4.6 Blending behaviour and content, product by product

```
similar(i) = merchant picks (their order), then candidates j ranked by
             w_i · rank_cf(i, j) + (1 − w_i) · rank_content(i, j)

w_i       = s_i / (s_i + k)      s_i = baskets containing i together with another product;  k = 20
rank_x(i, j) = 1 − (r − 1) / K   when j is at position r in i's list x, else 0
```

- **Each product moves from content to behaviour on its own schedule [I].**
  - A best seller in a small shop gets behavioural neighbours early.
  - A new product in a big shop starts content-only.
- This is the practical version of the "degrade gracefully to content" idea behind DropoutNet ([NeurIPS 2017](https://proceedings.neurips.cc/paper/2017/file/dbd22ba3bd0df8f385bdac3e9f8be207-Paper.pdf)), and of Shopify's mix of sales, descriptions and collections.

### 4.7 The visitor profile

**Seeds** (at most 50 events, weighted as in §4.2):

- **Guests:** the browser's recently-viewed list (up to 30 `{id, at}` entries, already kept by `apps/web/src/lib/recently-viewed.ts`) and the cart.
- **Members:**
  - `recently_viewed_products` (newest 50);
  - the cart;
  - wishlist items;
  - alerts;
  - purchases from the last 12 months.

**Category affinity, smoothed toward the shop.** A product counts toward its categories and all their ancestors. A product in several leaf categories splits its weight between them.

```
W(c)    = Σ_e w_e · [product_e ∈ c or a descendant of c]
W       = Σ_e w_e
a(c)    = (W(c) + α · p(c)) / (W + α)       α = 4;  p(c) = the shop's share of decayed views in c
lift(c) = a(c) / p(c)
card(c) = (lift(c) − 1) · W(c) / (W(c) + 2)       eligible only when W(c) ≥ 2 and c has ≥ 8 sellable products
```

- **Why smoothing [I].** Smoothing toward the shop's own mix (a Dirichlet prior) keeps one click from looking like a passion.
- **Why lift and not raw share.** Raw share would show every visitor the shop's biggest category.
- **Brands:** brand affinity `b(·)` is computed the same way.
- **Price level:** `q(c)` is the weighted median of the price percentiles (within c) of the products the visitor viewed in c.

**Interest vectors (Phase 2).**

```
u           = normalize( Σ_e w_e · e(product_e) )                     the visitor's overall vector
centroid_g  = normalize( Σ_{e in group g} w_e · e(product_e) )       g = the card-level category of the seed
```

We keep up to three centroids (the heaviest groups). One average vector blurs several interests: running shoes plus a phone case should not average to a gym bag. Pinterest replaced single-vector users with per-interest representatives for this reason ([PinnerSage](https://arxiv.org/abs/2007.03634)).

### 4.8 Scoring each personal widget

**Deals for you (W8).**

```
pool D       = sellable products with a live curated deal or an active sale price, discount ≥ 5%
               (at most 500, best deal quality first)
direct(d)    = 1 if d is among the seeds (viewed, carted, wishlisted, alerted), else 0
               (durable products bought in the last 60 days are excluded)
nbr(d)       = max over seeds s of (w_s / max_s w_s) · similar(s, d)        Phase 1+, from the neighbour lists
aff(d)       = clip( max over d's categories of a(c) / max_c a(c) · (1 + 0.2 · b(brand_d)), 0, 1 )
vec(d)       = max over centroids g of cos(centroid_g, e(d))                 Phase 2
quality(d)   = 0.5 · rank(discount %) + 0.3 · rank(pop) + 0.2 · ends_soon(d)
ends_soon(d) = 1 when the deal or sale ends within 24 hours, or < 20% of its quantity cap is left
               (only real deadlines and caps)

rel(d)   = max( direct(d), 0.5 · nbr(d) + 0.3 · aff(d) + 0.2 · vec(d) )    Phase 0: max(direct(d), aff(d))
score(d) = 0.65 · rel(d) + 0.35 · quality(d)
```

- **Re-rank** with §4.9. Show 4 to 12 items, at most 2 per leaf category.
- **No discounts** means the band hides, as the curated band does today. The discount data already exists: `deal_storefront_service.ts`, plus `LIVE_DEAL_SQL` and `ON_SALE_SQL` in `catalog_sql.ts`.
- **Direct hits come first [I].** An item the shopper looked at that is now discounted is the strongest deal there is. Amazon lists "previously viewed items that include … offers" first in "Keep shopping for".

**Category cards (W5, W6, W7).** A card has 4 tiles, the same 2×2 visual as today's offer cards.

1. **Pick categories.** Rank categories at card level (the first two levels of the tree) by `card(c)`. Skip a category when:
   - it is sensitive or excluded;
   - it is suppressed (the visitor bought a durable product there in the last 30 days);
   - an ancestor or descendant of it was already picked.
2. **Fill each of up to `max_grids` cards, in this order of preference [I]:**
   1. **Keep shopping (W5).** Only for the top category, and only if the visitor viewed at least 2 unbought products there in 14 days.
   2. **Price band (W7).** When the category is eligible (rule below).
   3. **Picks (W6).** The category's best 4 products by `0.6 · rank(pop) + 0.4 · user relevance`, on-sale first, as today's offer cards already do.
3. **Leftover slots** get today's offer cards for the shop's top categories.

**Price band (W7).**

```
eligible(c):  ≥ 3 viewed products in c,  q(c) ≤ 0.6,  and price p90 / p10 ≥ 2.5 among c's sellable products
T   = the price at percentile min(0.9, q(c) + 0.15) among c's sellable products
T*  = T rounded UP to two significant digits in the shop's display currency
      (the rule of niceRound in apps/web/src/templates/bazaar/lib/filter-model.ts, but rounding up;
      implemented once, in the API, because the storefront never computes money)
need ≥ 6 sellable products in c with current price ≤ T*; otherwise try one step up; otherwise drop the card
tiles = the best 4 under T* by 0.6 · user relevance + 0.4 · rank(pop)
```

- **Inflation-proof [I].** The threshold comes from the live price distribution, so it moves with inflation.
- **Honest.** "Under" is true for every tile.
- **Money stays in the API.** The API returns T* in minor units, and the storefront only formats it.

**Inspired by your recent views (W9).**

```
score(j) = Σ_{t = 1..5} ρ^(t − 1) · similar(s_t, j)        s_1 = the most recent view;  ρ = 0.7
```

- Seeds, cart items and bought substitutes are excluded. The widget needs at least 6 items.
- With one dominant seed, the title becomes "Because you viewed X".

**Popular in your categories (W10).** For the visitor's top two categories, take each category's trending list (its decayed popularity list in T0), then merge them alternately.

**Picked for you (W11).**

1. **Candidates** are the union of:
   - W9's candidates;
   - popular products in the visitor's affinity categories;
   - centroid neighbours (Phase 2);
   - new arrivals in the top categories (exploration);
   - for members, complements of recent purchases.
2. **Normalize and sum.** Each source is rank-normalized, then the sources are summed.
3. **Calibrate.** The final list's category mix should follow the profile's (70% shoes and 30% bags → about 70/30), so lesser interests aren't crowded out ([Steck, Calibrated Recommendations](https://doi.org/10.1145/3240323.3240372)).
4. **Cap** the list at 24 items.

**Cart cross-sell (W12).**

```
score(j) = Σ_{l in cart} complement(l, j) · (1 + 0.3 · [price_j ≤ 0.5 · the cart's highest line price])
complement lists: merchant cross-sells → gated co_buy → gated co_cart
excluded: items in the cart, and substitutes (the same leaf category as a line) unless curated
show at most 6; hide below 2
```

Cheaper add-ons get a bonus because Clerk recommends affordable cart add-ons ([Clerk](https://help.clerk.io/platform/recommendations/best-practices/)).

### 4.9 The re-ranking layer (every widget, always on)

1. **Hard filters.** These live outside the scorer, as at Amazon, AWS and Zalando. A product is removed if it is not:
   - published and visible;
   - sellable: `products.stock_status` is `instock` or `onbackorder`. That column is the one availability definition the database keeps (migration `1750032000000_derived_stock_status`, helpers in `apps/api/app/services/catalog/stock_availability.ts`); product-level questions never read `inventory_items.stock_status`;
   - priced above 0.

   It is also removed if it is:
   - excluded by the merchant;
   - in a sensitive category (personal widgets only);
   - marked "not interested";
   - already in the cart;
   - the anchor product or one of its variants;
   - a durable product bought in the last 60 days (substitute widgets only).
2. **Business rules.** Merchant picks come first. Merchant boosts (Phase 3) may fill at most 30% of a rail **[I]**.
3. **Diversity with Maximal Marginal Relevance** ([Carbonell & Goldstein 1998](https://www.cs.cmu.edu/~jgc/publication/MMR_DiversityBased_Reranking_SIGIR_1998.pdf)):

   ```
   next = argmax_j [ λ · score(j) − (1 − λ) · max_{k already chosen} sim_div(j, k) ]        λ = 0.7
   sim_div = 1 for the same leaf category, 0.5 for the same parent, 0.3 for the same brand (take the max);
             the embedding cosine from Phase 2
   ```

   Hard caps also apply **[I]**:
   - at most 50% of a rail from one category;
   - at most 2 items per brand in a rail of 8.

   Recommenders can narrow what people buy over time ([survey](https://arxiv.org/html/2407.01630v2)).
4. **Exploration.** One slot in 8 goes to a relevant but under-exposed item: a new arrival in an affinity category, or a gated neighbour with few impressions. It is logged as `explore`. Amazon's newly added items "often require an explore/exploit process" (Smith & Linden 2017). The log is also what makes unbiased evaluation possible later ([Li et al. 2011](https://arxiv.org/abs/1003.5956)).
5. **Page-level dedupe.** One request returns every personal widget on the page, so a product appears in at most one personal section.
6. **Minimum count.** Below its minimum, a widget uses its fallback. Never a half-empty rail.

```mermaid
flowchart TD
    A["Merchant picks"] --> B{"Behavioural list passes the gates?"}
    B -- yes --> C["Hybrid: behaviour + content"]
    B -- no --> D["Content: attributes, text from Phase 2"]
    C --> F["Re-rank: filters, rules, MMR, caps, exploration"]
    D --> F
    F --> E{"Enough sellable items?"}
    E -- yes --> G["Show under the widget's own title"]
    E -- no --> H["Fallback list, e.g. same category by popularity"]
    H --> I{"Enough items?"}
    I -- yes --> J["Show under the fallback's honest title"]
    I -- no --> K["Hide the section"]
```

### 4.10 Cold start

- **New shop:** content similarity, merchant picks, real best sellers and new arrivals from day one. The personal widgets (W5, W6, W8) still work, because they need only the visitor's own views and the shop's live catalog.
- **New product:**
  - Phase 1: until the next nightly run gives it attribute neighbours, its page falls back to popular products in its category.
  - Phase 2: the on-save job gives it content neighbours (attributes and embedding) within about a minute.
  - It appears in other products' lists at the next nightly run.
  - The exploration slot gives it impressions.
- **New visitor:** public sections only. After their first product view, the browser holds a seed and the personal islands come alive on the next page.

### 4.11 Later upgrades, behind evidence (Phase 3)

- **EASE** is a linear item-item model with a closed-form solution ([Steck 2019](https://arxiv.org/abs/1905.03375)). It beat deep models on most public datasets the paper tested:

  ```
  P = (XᵀX + λI)⁻¹          B = I − P · diag(1 / diag(P))          score(j) = Σ_{s in seeds} w_s · B[s, j]
  ```

  - **It serves like our neighbour lists [I].** B is an item-to-item weight matrix, so its top entries per row go into `product_neighbors` (kind `ease`) and are served exactly like co-occurrence lists.
  - **Cost [I].** It wants a real BLAS, so it runs in a small Python container (numpy/scipy). The inversion is about 2–5 s for 5,000 items and minutes for 20,000. Below ~3,000 items, a Cholesky inverse written in TypeScript (about N³ operations, under a minute) would avoid the container.
  - **Gate:** T2+ shops with at most 20,000 active items, and a harness gain of at least 5% NDCG@10 over the hybrid. SANSA ([RecSys 2023](https://github.com/glami/sansa)) is the route past 20,000 items.
- **Session kNN (STAN)** ([SIGIR 2019](https://doi.org/10.1145/3331184.3331322)) for the in-session "Inspired" rail at T2+. Simple session nearest-neighbour methods matched or beat the neural session models in most of the setups compared by [Ludewig et al. 2021](https://arxiv.org/abs/1910.12781) and [Latifi et al. 2021](https://arxiv.org/abs/2011.03424).
- **A card-ordering bandit.** Which personal card goes in which slot is decided by Thompson sampling, with Beta priors pooled per tier. This follows Amazon's widget groups, and Myntra's widget ranking with a diversity layer ([Myntra](https://arxiv.org/abs/2309.14046)). Thompson sampling is simple and works well in practice ([Chapelle & Li 2011](https://papers.nips.cc/paper/2011/hash/e53a0a2978c28872a4505bdb51db06dc-Abstract.html)).

### 4.12 What we explicitly do not do yet

| Technique | Why not now | When we would |
|---|---|---|
| A dedicated vector database (Qdrant, Milvus, Weaviate, Pinecone) | 10³–10⁴ vectors per shop; precomputed lists; another stateful service to run | A tenant above ~100k SKUs that needs live, filtered nearest-neighbour search Postgres can't serve |
| The pgvector extension, vector indexes | Lists are precomputed and a shop's vectors fit in memory; the extension changes our production database image (§6.2) | A shop above ~20,000 sellable products whose nightly content lists outgrow their budget, or SQL-side vector retrieval for semantic search (Phase 3) |
| Two-tower retrieval, GNNs (PinSage), deep sequential models (SASRec, BERT4Rec, GRU4Rec) | Built to retrieve among millions of items; simple tuned methods match them on modest data ([Dacrema et al. 2019](https://arxiv.org/abs/1907.06902); [Anelli et al. 2022](https://arxiv.org/abs/2203.01155)) | A T3 tenant where the harness shows more than 5% over EASE/STAN |
| Generative recommenders (HSTU, TIGER) | Designed for billions of events | Not foreseeable |
| A language model ranking items in the request path | Latency and cost; zero-shot LLM rankers trail trained recommenders ([Hou et al.](https://arxiv.org/abs/2305.08845); [Kang et al.](https://arxiv.org/abs/2305.06474)); no US APIs | Never in the request path. Offline, self-hosted use is in Phase 3 (§9) |
| Learning-to-rank on clicks, position-bias correction | Needs randomized exposure logs and volume ([Joachims et al.](https://arxiv.org/abs/1608.04468)) | T2+, after the exploration slot has produced logs |
| Pooling behaviour across shops | Shops don't share products, and may compete. RLS covers derived data too | Never for behaviour. Only models, tuning values and bandit priors are shared |
| Personalized prices | Unfair, and regulated in the EU | Never |
| Recommendation SMS or email from browsing | Iranian rules require prior consent for promotional SMS (CRA resolution 3-270, §8.3) | Only explicit opt-in alerts (`product_alerts`, which exists) |
| Kafka/Flink streaming, ClickHouse | Request-time scoring already sees the current visit; Postgres handles our volumes (§5.6) | Past ~50M events a day, or free-form event analytics for merchants |
| Meilisearch's built-in "personalization" | It re-ranks results with a Cohere model ([Meilisearch v1.25](https://www.meilisearch.com/docs/changelog/v1.25)), a US API | Never |

---

## 5. Data and events

### 5.1 Signal inventory: existing tables first

Most of what recommendations need is already stored. We add one column, two small tables for recommendation interactions, and aggregate search terms.

| Signal | Lives today in | Change |
|---|---|---|
| Product views (all visitors) | `analytics_events.path`, e.g. `/product/<slug>`; one row per pageview, kept 90 days | **Add `product_id`** (Phase 1), resolved at ingest; backfill from slugs |
| Product views (members) | `recently_viewed_products` (newest 50 per customer) | none |
| Product views (a guest's browser) | `localStorage["calibra.recently_viewed"]` (30 entries, `{id, at}`) | none; sent as seeds (§6.6) |
| Carts | `carts`, `cart_items` (current state; guests keyed by `cart_token`) | none. Co-cart uses current and abandoned carts; removed items are lost, which is acceptable **[I]** |
| Orders | `orders`, `order_line_items` | none |
| Wishlist, alerts | `wishlist_items`, `product_alerts` | none |
| Merchant picks | `product_upsells` (shown as "similar picks"), `product_cross_sells` (shown as "goes with") | Relabel in the admin; the PDP stops merging them into one list |
| Search queries | Not stored. Guests' last 8 searches stay on the device | `search_terms_daily`, aggregate only (Phase 1) |
| Recommendation impressions | — | Redis counters → `rec_daily` (Phase 0) |
| Recommendation clicks; cart adds from a recommendation | — | `rec_events` (Phase 0) |
| "Not interested", personalization off | — | On the device (guests); an account preference (members). Phase 1 |

### 5.2 New and changed schema (sketch)

Every new table follows the audience tables:

- `tenant_id` defaults from `app.current_tenant`;
- `ENABLE` + `FORCE ROW LEVEL SECURITY` with the tenant policy;
- explicit tenant predicates in every query (§6.11).

```sql
-- Phase 1: one column on the existing pageview table, resolved at ingest from /product/<slug>
ALTER TABLE analytics_events ADD COLUMN product_id bigint NULL;
CREATE INDEX ON analytics_events (tenant_id, session_id) WHERE product_id IS NOT NULL;

-- Phase 0: per-product counters and scores, rebuilt hourly for active shops
CREATE TABLE product_stats (
  tenant_id bigint NOT NULL, product_id bigint NOT NULL,
  pop real NOT NULL, sold real NOT NULL, trend real NOT NULL,
  views_7d int NOT NULL, views_30d int NOT NULL, units_30d int NOT NULL,
  price_pct real NULL,                      -- price percentile in the product's leaf category
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, product_id));
CREATE INDEX ON product_stats (tenant_id, pop DESC);   -- likewise sold, trend

-- Phase 1: precomputed neighbour lists (kind: similar | also_viewed | goes_with | content | ease)
CREATE TABLE product_neighbors (
  tenant_id bigint NOT NULL, product_id bigint NOT NULL, kind smallint NOT NULL,
  neighbor_ids bigint[] NOT NULL, scores real[] NOT NULL, sources smallint[] NOT NULL,
  support int NOT NULL,                     -- s_i, for the blend weight and the explain view
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, product_id, kind));

-- Phase 2: one vector per product, as a plain column (no extension, §6.2)
CREATE TABLE product_embeddings (
  tenant_id bigint NOT NULL, product_id bigint NOT NULL,
  model text NOT NULL, content_hash bytea NOT NULL,
  dims smallint NOT NULL,                   -- 768
  embedding bytea NOT NULL,                 -- dims × float16, little-endian: 1,536 bytes, stored inline
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, product_id, model));   -- two models side by side during a switch

-- Phase 0: recommendation interactions (clicks and cart adds; impressions are counted in Redis)
CREATE TABLE rec_events (
  tenant_id bigint NOT NULL, occurred_at timestamptz NOT NULL,
  kind smallint NOT NULL,                   -- click | add
  widget smallint NOT NULL, source smallint NOT NULL, variant smallint NOT NULL,
  position smallint NULL, product_id bigint NOT NULL, anchor_id bigint NULL,
  request_id uuid NULL, session_id bigint NULL,
  visitor_hash uuid NULL, customer_id bigint NULL);   -- same keyed hash as analytics_sessions
CREATE INDEX ON rec_events USING brin (occurred_at);
CREATE INDEX ON rec_events (tenant_id, session_id);

-- Phase 0: the reporting rollup (kept indefinitely); rec_product_daily keeps per-product rows
-- for the shop's 200 most-shown products a day plus every clicked one
CREATE TABLE rec_daily (
  tenant_id bigint NOT NULL, day date NOT NULL,
  widget smallint NOT NULL, source smallint NOT NULL, variant smallint NOT NULL,
  impressions int NOT NULL, viewable int NOT NULL, clicks int NOT NULL, adds int NOT NULL,
  orders_direct int NOT NULL, orders_assisted int NOT NULL,
  revenue_direct bigint NOT NULL, revenue_assisted bigint NOT NULL,   -- minor units
  PRIMARY KEY (tenant_id, day, widget, source, variant));

-- Phase 1: aggregate search terms (no visitor link)
CREATE TABLE search_terms_daily (
  tenant_id bigint NOT NULL, day date NOT NULL, term text NOT NULL,   -- folded, ≤ 64 chars
  searches int NOT NULL, zero_results int NOT NULL,
  PRIMARY KEY (tenant_id, day, term));

-- Phase 0/1: per-shop state and settings
CREATE TABLE rec_shop_state (tenant_id bigint PRIMARY KEY, tier smallint NOT NULL,
  counts jsonb NOT NULL, last_run_at timestamptz NULL, inputs_hash bytea NULL);
CREATE TABLE rec_settings (tenant_id bigint PRIMARY KEY, settings jsonb NOT NULL);   -- exclusions, sensitive, children, …
```

**What `rec_settings` and its neighbours hold [I]:**

- **Per-category overrides:** card headline (fa/en), card image, a price-band override and the sensitive flag. They live in a small `rec_category_settings (tenant_id, category_id, …)` table, so the core catalog tables stay untouched.
- **Per product:** an "also show automatic suggestions" switch, stored as a list of opted-out product ids in `rec_settings`.

### 5.3 Collection paths

```mermaid
flowchart LR
    PV["Page view: existing beacon"] --> V["Web /api/visit: drops bots, prefetch and automation, then signs"]
    RI["Recommendation impression or click: beacon kind r"] --> V
    V --> I["API POST /storefront/visits: sessionize, resolve product slug to product_id"]
    I --> AE[("analytics_events + product_id")]
    V --> RE["API POST /storefront/rec-events"]
    RE --> RC[("Redis: impression counters")]
    RE --> RV[("rec_events: clicks")]
    ADD["Add to cart from a recommendation: the action carries via"] --> RV
    RC --> ROLL["recs-rollup job, every 15 min"]
    RV --> ROLL
    ORD[("orders + analytics_sessions.order_id")] --> ROLL
    ROLL --> RD[("rec_daily")]
```

- **Product views reuse the signed Audience beacon untouched.**
  - The beacon already posts every pageview through the shop's own `/api/visit`, which drops prefetches, bots and automation, and signs the payload for the API (`apps/api/AGENTS.md`, "Audience analytics").
  - The API's ingest resolves `/product/<slug>` (either locale's slug) to a `product_id` with one indexed lookup in the same transaction.
  - Storing the id means a later slug change can't break history **[I]**.
- **Impressions and clicks** use a new beacon kind (`k: "r"`, as Web Vitals use `k: "v"`) on the same route, with the same signing, the same same-origin check and the same per-address budget.
  - Viewable impression: at least 50% of the section visible for 1 second.
  - Clicks go through `navigator.sendBeacon` and never through URL parameters. URL parameters would split product-page cache keys, and `normalizePath` strips them anyway.
- **Cart adds from a recommendation.**
  - When a shopper clicks a recommended tile, the client remembers `{product → widget, request_id}` in `sessionStorage`.
  - If that product is then added to the cart, the add-to-cart action carries it as `via`, and the API writes an `add` row.
- **Orders are attributed during the rollup.** Orders are already linked to the visit (`analytics_sessions.order_id`), so attribution needs no extra tracking (§7.2).

### 5.4 Bot and noise filtering

1. **At collection (existing).**
   - The storefront drops prefetch and prerender requests, declared bots, headless browsers and automation.
   - The API re-checks the user agent (`isBotUserAgent` in `visit_ingest.ts`).
   - Beacons need the signed visitor cookie and a same-origin request, and each address has a per-minute budget.
2. **In the nightly jobs [I].** Sessions are excluded when they:
   - are marked `synthetic` (dev backfill);
   - have more than 60 product views;
   - have more than 30 views that average under 2 seconds apart.

   Also:
   - Baskets are capped at 20 items.
   - A visitor hash with more than 50 sessions in a day contributes nothing.
   - Taobao removes sub-second clicks and spam users for the same reason ([EGES](https://arxiv.org/abs/1803.02349)).
3. **On recommendation events.**
   - At most 60 events per visitor per minute.
   - A click with no impression in the same session is kept but flagged.
4. **Crawlers** never request personal widgets (§6.8). They see stable, non-personal pages, which is also SEO-safe.

### 5.5 Retention

| Data | Kept | Note |
|---|---|---|
| `analytics_events` (+`product_id`) | 90 days (unchanged) | The co-view window |
| `rec_events` | 180 days, pruned daily (BRIN + DELETE, like the audience tables) | Attribution and evaluation |
| `rec_daily`, `rec_product_daily` | Indefinitely | Aggregates only |
| `search_terms_daily` | 13 months | Dropped at ingest: terms with 7 or more digits, an `@`, or more than 64 characters (phone numbers, emails, IDs) **[I]** |
| `product_stats`, `product_neighbors` | Rebuilt; deleted with the product | Derived |
| `product_embeddings` | While the product exists | Derived |
| `recently_viewed_products` | Newest 50 (unchanged) | Profile |
| Guest history | The browser (30 entries) | Profile; cleared by the shopper |
| Erasure | Deleting an account purges the customer's `rec_events`, recently viewed and preferences in one job. The existing `ON DELETE SET NULL` unlinks analytics | ECL Art. 59(e), §8.3 |

### 5.6 Volumes [I]

Assumptions: an average shop has 150 sessions a day (heavily skewed) and 2.5 product views per session. Clicks and adds come to about 0.1 per session.

| | 100 shops | 1,000 shops |
|---|---|---|
| Product-view rows a day (already written today; +8 bytes each) | 37,500 | 375,000 |
| `rec_events` rows a day | ~1,500 | ~15,000 |
| `product_neighbors` (≤ 3 lists per product, K = 30) | ≤ 450k rows, ~0.2 GB | ≤ 4.5M rows, ~2 GB |
| `product_embeddings` (768 × float16 ≈ 1.5 KB) | 150k, ~0.25 GB | 1.5M, ~2.4 GB |
| Redis (features, neighbour lists, counters; LRU) | < 200 MB | 1–2 GB |

Postgres and Redis absorb this on today's host (`deploy/RUNBOOK.md`: 4 vCPU / 8 GB / 80 GB SSD). PostHog moved to ClickHouse because of ad-hoc analytics over billions of events ([PostHog](https://posthog.com/blog/clickhouse-vs-postgres)). Our jobs are narrow per-shop scans.

---

## 6. Architecture

### 6.1 Overview

```mermaid
flowchart LR
    subgraph Browser
        SHELL["Cached shell: public sections and fallbacks"]
        ISL["Personal islands: one request per page"]
        LS[("Browser history: calibra.recently_viewed")]
    end
    subgraph Web["apps/web: Next BFF"]
        RECS["GET /api/recs (private, no-store)"]
        LOAD["Cached loaders tagged t:slug:recs"]
        VIS["POST /api/visit (beacons)"]
    end
    subgraph API["apps/api"]
        PERS["POST /storefront/recs/personal"]
        PUB["GET /storefront/recs/products/:id and product sorts"]
        ING["Visit and rec-event ingest"]
        JOBS["Jobs: recs-stats, recs-neighbors, recs-embed, recs-rollup"]
    end
    subgraph Data
        PG[("Postgres with RLS")]
        RD[("Redis: Bentocache, counters")]
    end
    LS --> ISL --> RECS --> PERS
    SHELL --> LOAD --> PUB
    VIS --> ING
    PERS --> RD
    PERS --> PG
    PUB --> PG
    ING --> PG
    ING --> RD
    JOBS --> PG
    JOBS -.->|revalidate recs tags| LOAD
```

Where the code goes **[I]**:

- **API:**
  - `apps/api/app/services/recs/*`: pure scoring (LLR, cosine, blend, affinity, MMR, price band) with tests next to it, and data access.
  - Data access goes through models, `currentTrx()` or `withTenantTransaction()`, never a bare `db` query on a tenant table: under the runtime role that returns zero rows in production even when tests pass (`apps/api/AGENTS.md`, "Multi-tenancy").
  - `apps/api/app/jobs/recs_*_job.ts`, registered in `apps/api/start/schedules.ts`.
  - Controllers under `storefront/` and `admin/`.
  - The OpenAPI spec in `docs/api/reference/openapi/**`, then `pnpm --filter @calibra/sdk codegen`.
- **Web:**
  - `apps/web/src/app/api/recs/route.ts`.
  - `apps/web/src/templates/bazaar/recs/*`: the island, the provider and the sections.
  - Renderers in `templates/bazaar/composer/{home,product}/`.
- **Composer:** the section definitions in `packages/composer/src/templates/bazaar/{home,product,listing}.ts`.
- **Admin:**
  - `apps/admin/src/views/analytics/recommendations/*`;
  - `apps/admin/src/views/marketing/recommendations/*`;
  - fields in the product and category editors.

### 6.2 Storage decision: a Postgres column, no vector database (and no extension yet)

| Option | Fits 10³–10⁴ vectors per shop | Operations cost | Isolation | Verdict |
|---|---|---|---|---|
| **A plain `bytea` column in Postgres, with the arithmetic in our TypeScript** | Yes. A 2,000-product shop's vectors are 3 MB and load in milliseconds; an exact scan of 20,000 vectors is about 15M multiply-adds | None: a migration like any other | RLS, like every other table | **Chosen (Phase 2)** |
| Postgres + pgvector | Yes. Its README says a table scan "may be faster" on small tables, and exact indexes "work well for conditions that match a low percentage of rows" ([pgvector](https://github.com/pgvector/pgvector)) | A custom Postgres image in spin, CI and production (below) | RLS | Phase 3, on a trigger |
| Meilisearch vectors (`userProvided`, `/similar`) | Yes; strong for filtered retrieval ([Meilisearch](https://www.meilisearch.com/docs/capabilities/personalization/getting_started/recommendations)) | We run v1.11; vector search went stable in v1.13, and the jump to today's v1.5x needs a dump-based first hop. Vectors get copied into every shop's index | One index per shop | Phase 3, together with semantic search |
| Redis 8 vector sets | Yes | Redis 7 → 8, RAM-bound; vector sets still in preview ([Redis](https://redis.io/docs/latest/develop/data-types/vector-sets/)) | Application-level | No. Redis holds small hot structures only |
| Qdrant / Weaviate / Milvus | Yes | A new stateful service, backups and a sync pipeline from Postgres | Application-level | No (§4.12) |

**Why a plain column is enough [I].**

- **Nothing ever asks the database for "the nearest vectors".** The worker computes neighbour lists and stores them as lists (§6.5). Per-visitor scoring dots at most a few hundred cached vectors in memory (§6.6).
- **Exact is affordable.** The worker loads a shop's vectors once, keeps them while it works, and scores a changed product against all of them. Exact search has perfect recall, and at our sizes an approximate index buys no speed.
- **The rows stay small.** A 768-dimension vector in float16 is 1,536 bytes, under Postgres's ~2 KB TOAST threshold, so it stays inline in the row; TOASTed vectors cost extra I/O ([PGConf EU 2025](https://www.postgresql.eu/events/pgconfeu2025/sessions/session/6982/slides/789/PGConf%20EU%202025Vector%20data%20in%20Postgres.pdf)). This is one more reason for a 768-dimension model.
- **Our runtime reads float16 natively.** `Float16Array` is on Node's global object since Node 24.0.0 ([Node.js release notes](https://nodejs.org/en/blog/release/v24.0.0)), and the API image runs Node 24.14 (`apps/api/Dockerfile`).
- **Nothing to approve and nothing to operate.** The production database image stays exactly as it is.

**When pgvector earns its place (Phase 3, on a trigger) [I].**

- **Triggers:**
  - a shop above ~20,000 sellable products, where the nightly all-pairs pass (N² × 768 multiply-adds) outgrows its budget;
  - semantic search that needs vector retrieval inside SQL.
- **Then:**
  - Convert the column to `halfvec(768)` in one migration job; the float16 values carry over unchanged.
  - Keep exact scans per shop, with an explicit `tenant_id` predicate. A shared vector index on a multi-tenant table walks other tenants' entries before RLS discards them ([pg_trickle](https://pgxn.org/dist/pg_trickle/0.36.0/blog/multi-tenant-vector-search-rls.html); [Render](https://render.com/articles/multi-tenant-rag-postgresql-pgvector)).
  - Give only a shop above ~50,000 products its own partial HNSW index (`WHERE tenant_id = …`, `hnsw.iterative_scan = relaxed_order`).
  - Pin pgvector 0.8.7 or later, the version its README installs today.

**The trap to avoid when that day comes.**

- All three environments run `postgres:17-alpine`, with no `vector` extension:
  - spin: `apps/api/docker-compose.yml`;
  - CI: `.github/workflows/check.yml`;
  - production: `deploy/compose.yaml`, which has a `POSTGRES_IMAGE` override.
- The official pgvector images are Debian-only ([pgvector](https://github.com/pgvector/pgvector)).
- **Never point production at a Debian image while keeping the existing data directory.**
  - Our databases use the libc locale provider with `en_US.utf8` (checked on the spin, 2026-12-01).
  - Alpine's musl libc supports only C/POSIX locales ([docker-library/postgres#1004](https://github.com/docker-library/postgres/issues/1004)), so on Alpine that collation effectively sorts by code point **[I]**. glibc would sort the same text by language rules.
  - Text indexes built under one sort order are inconsistent under the other until they are rebuilt ([PostgreSQL wiki](https://wiki.postgresql.org/wiki/Locale_data_changes)).
- **Instead [I]:**
  - Build `FROM postgres:17-alpine` and compile pgvector from source.
  - Push the image to our own registry, because Docker Hub answers 403 from Iran ([huecker](https://huecker.io/en/reasons.html)).
  - Switch all three environments together, and rehearse on a restored copy of production first.

### 6.3 Embeddings (Phase 2)

**Persian quality evidence** (FaMTEB: 63 Persian datasets, [EMNLP Findings 2025](https://arxiv.org/abs/2502.11571)):

| Model | Size | FaMTEB average | Retrieval | Licence | Verdict |
|---|---|---|---|---|---|
| jina-embeddings-v3 | 572M | 59.28 | 43.51 | CC BY-NC 4.0 ([card](https://huggingface.co/jinaai/jina-embeddings-v3)) | Excluded: non-commercial |
| BGE-M3 | 567M | 59.10 | 43.38 | MIT ([card](https://huggingface.co/BAAI/bge-m3)) | Challenger |
| multilingual-e5-large | 560M | 58.44 | 42.98 | MIT | Too heavy for the gain |
| **multilingual-e5-base** | 278M | 57.03 | 41.20 | MIT; 12 layers, 768 dimensions, 512 tokens ([card](https://huggingface.co/intfloat/multilingual-e5-base)) | **Default** |
| Tooka-SBERT-V2 | 123M (Small) / 353M (Large) | Not in the FaMTEB table | On PTEB, V2-Large trails mE5-base on retrieval (59.80 vs 63.90) ([paper](https://aclanthology.org/2025.findings-ijcnlp.147)) | Not stated on the V2 card | Watch list (licence first) |
| Hakim | — | Self-reported +8.5% ([paper](https://arxiv.org/abs/2505.08435)) | — | "The model weights are not publicly available"; the API "has since been discontinued" ([card](https://huggingface.co/MCINext/Hakim)) | Excluded |
| Qwen3-Embedding-0.6B and its Persian fine-tune Yalda | 0.6B | Not in the FaMTEB table (newer) | Yalda leads 0.6B-class models on 8 FaMTEB retrieval tasks ([Yalda](https://arxiv.org/html/2610.32933)) | Qwen3: Apache-2.0; Yalda's weights: unverified | Watch list |

**Decision (D3).** Start with **multilingual-e5-base**, int8 ONNX.

- **Why [I]:**
  - It is MIT-licensed.
  - At 768 dimensions the vector fits inline (§6.2).
  - It is about a third of BGE-M3's compute on our single 4-vCPU host.
  - Product titles are short and noisy, and behaviour dominates once a shop has data, so a 2-point benchmark gap matters less than licence safety and CPU.
- **Phase 2 bake-off before switching anything.**
  - Candidates: mE5-base against BGE-M3, plus any watch-list model whose licence is confirmed.
  - Test set: about 300 hand-checked Persian product pairs per vertical (fashion, electronics, cosmetics) from real shops.
  - Metric: the harness's next-view task.
  - Rule: switch only for a clear win.

**Runtime [I].**

- **Where it runs.** A dedicated queue worker (`node ace queue:work --queue=embeddings`) holding one ONNX Runtime session, via `@huggingface/transformers` (v4 runs in Node; [Hugging Face](https://huggingface.co/blog/transformersjs-v4)). That package needs your approval (Q1).
- **It needs a glibc image.**
  - Our API and worker images are `node:24.14.0-alpine` (`apps/api/Dockerfile`), which uses musl, not glibc.
  - ONNX Runtime's Node package ships prebuilt Linux binaries for x64 and arm64 only, and says to build from source anywhere else (its README, inside the [npm package](https://www.npmjs.com/package/onnxruntime-node)).
  - Those binaries are glibc builds. In 1.30.0 (the version `@huggingface/transformers` 4.3.2 pins) and in 1.31.1, `libonnxruntime.so.1` links `libc.so.6` and `ld-linux-x86-64.so.2` and requires `GLIBC_2.28`. We read the packages' ELF headers on 2026-12-01.
  - Users report transformers.js failing on Node Alpine images ([Hugging Face forum](https://discuss.huggingface.co/t/huggingface-transformers-library-wont-run-under-node-alpine/112570)).
- **So [I]:**
  - The embedding worker is a second build target of the API image, `embedder`, on `node:24.14.0-bookworm-slim`, set through a build argument like today's `NODE_IMAGE` so an in-country mirror can be used.
  - It needs its own install step, because pnpm installs prebuilt binaries per libc (sharp's among them) for the platform it runs on.
  - It runs only the `embeddings` queue, so every other process stays on Alpine.
  - **Fallback:** if a second image is unwelcome, ONNX Runtime's WebAssembly backend runs inside the Alpine worker, with no native code but more slowly. Benchmark before choosing it.
- **Threads.** ONNX Runtime defaults to one thread per physical core, so we set its thread count explicitly so the worker never starves the database ([ORT threading](https://onnxruntime.ai/docs/performance/tune-performance/threading.html)).
- **Jobs.** `embed_products(tenant, ids[])` runs in batches of 32 and is idempotent. A `content_hash` means only real text changes are re-embedded.
- **Switching models** is blue/green: embed every product under the new `model` value next to the old rows, flip the active model (one setting), then delete the old rows.

**Cost [I].**

- Intel and Hugging Face report int8 base-size embedding models at under 10 ms per document on a large server CPU ([Hugging Face](https://huggingface.co/blog/intel-fast-embedding)).
- On our host we estimate 50–150 short texts a second with 2 threads:
  - a 2,000-product shop: under a minute;
  - 150,000 products (100 shops): 20–50 minutes, once;
  - after that, only edited products.
- The model needs about 0.5–1 GB of RAM.
- These numbers must be benchmarked on Arvan hardware before we rely on them.

**Supply chain.**

- Hugging Face access from Iran is unreliable [I]. So we download the model once, in CI outside Iran, record its SHA-256, and upload it to our object storage (Arvan in production, MinIO in spin).
- The worker copies it from object storage at start-up, checks the SHA-256, and loads it from a local path with remote downloads disabled.
- Its licence and version are recorded in the repo.

**Images (Phase 3, fashion-heavy shops only).**

- Image vectors come from SigLIP 2 ([paper](https://arxiv.org/abs/2502.14786)) or an OpenCLIP image tower, after a licence check.
- They run in the Phase 3 Python container.
- jina-clip-v2 is excluded (CC BY-NC).

### 6.4 Jobs and schedules

All jobs follow the existing pattern:

- a `Job` class;
- a lock per shop through `@adonisjs/lock`;
- registration in `apps/api/start/schedules.ts` with a stable id, Tehran time;
- `forEachTenant` for per-shop work under RLS.

They run on their own `recs` queue, so imports and messages are never starved.

| Job | Schedule [I] | What it does | Budget [I] |
|---|---|---|---|
| `recs-stats` | Hourly, only for shops with events in the last hour | Rebuilds `product_stats` (pop, sold, trend, price percentiles) | ≤ 5 s per shop |
| `recs-neighbors` | Nightly, spread across 01:00–05:00 by `hash(tenant) % 240` minutes; skipped when inputs haven't changed (`inputs_hash`) | Tier and counts; co_view, co_cart, co_buy with LLR and cosine; attribute content lists; Phase 2 embedding lists; the blend → `product_neighbors`; cache tag busts | ≤ 60 s per shop (alert above 300 s); ~1–2 CPU-hours a night at 1,000 shops |
| `recs-embed` | On product save (queued, deduplicated), plus a nightly sweep | Embeds changed products; scores each one exactly against the shop's vectors in memory and refreshes its content list | ≤ 1 minute from save to fresh lists |
| `recs-rollup` | Every 15 minutes (like `audience-rollup`) | Flushes Redis impression counters; attributes clicks, adds and orders → `rec_daily`, `rec_product_daily`; busts the admin report cache | ≤ 20 s total |
| `recs-prune` | Daily, 04:30 | `rec_events` older than 180 days; dead `product_neighbors` rows | — |

**Cache invalidation after `recs-neighbors`.**

- The job compares the new lists with the old ones.
- Up to 200 changed products: it busts `t:{slug}:recs:{id}` for each.
- More than that: one coarse `t:{slug}:recs`.
- `recs` becomes a new kind in `StorefrontTagKind` (`apps/api/app/services/storefront_revalidate/tags.ts`) and in the storefront's known-tag guard (`isTenantTag`), so the existing tag format and webhook carry it.

**Popularity-sorted lists are not busted hourly.** Doing so would re-render every product page of an active shop every hour. They use an hourly time-based `cacheLife` instead **[I]**.

### 6.5 Precomputed tables and caches

| Key | Holds | Store | Lifetime [I] |
|---|---|---|---|
| `product_neighbors` | Lists per product and kind (K = 30) | Postgres | Until the next rebuild |
| `recs:nb:{tenant}:{pid}` | One product's lists | Bentocache L1 + Redis L2 (existing, `apps/api/config/cache.ts`) | 24 hours, busted by the job |
| `recs:features:{tenant}` | Compact catalog features for sellable products: categories with ancestors, brand, current price, price percentile, pop, discount %, deal end, cap left, created_at | Bentocache | 5 minutes; busted on catalog writes |
| `recs:deals:{tenant}` | The discount pool (D) with deal quality; Phase 2 adds its vectors (≤ 500 × 768) | Bentocache | Until the earliest deal or sale end, or 10 minutes |
| `recs:prior:{tenant}` | The shop's category shares p(c), price percentile cut-points per category | Bentocache | 1 hour |
| `recs:res:{tenant}:{hash}` | A personal response, keyed by widgets + seeds | Redis | 10 minutes |
| `recs:imp:{tenant}:{day}` | Impression counters (`HINCRBY`) | Redis | 3 days; flushed every 15 minutes |

For a T3 shop (more than 20,000 products), the features cache holds only categories and stats. Candidates are fetched by SQL instead **[I]**.

### 6.6 The real-time visitor profile

There is **no stored profile for guests**. The profile is computed per request from seeds (decision D8):

- **Guests.** The island sends the browser's existing list (`{id, at}` × up to 30), plus its on-device "not interested" ids. The BFF forwards the cart cookie, as every cart read already does, so the API reads the cart itself.
- **Members.** The BFF forwards the shopper's bearer token. The API reads `recently_viewed_products`, wishlist, alerts and the last year's order lines in one query.

The profile is real-time by construction **[I]**. The browser list and the members' table are written on every product view, so a product viewed one second ago is already a seed. This gives eBay-style freshness without a streaming stack.

**The scoring path** (target p95 ≤ 40 ms in the API):

1. Validate the seeds against the shop (RLS) and drop unknown ids.
2. Build the profile: weights, decay, category, brand and price affinity (§4.7). This is O(seeds × depth of the tree).
3. Read the features, prior and deal pool from cache. Read the neighbour lists of at most 10 seeds.
4. Score each requested widget (§4.8). That is at most a few thousand candidates in memory.
5. Re-rank (§4.9) with page-level dedupe.
6. Hydrate cards server-side with the existing `productCards(ids, locale)` (`apps/api/app/services/shopper_context.ts`), so the storefront needs no second request.
7. Return the items plus:
   - a `source` per widget (personal or fallback level);
   - reason codes (`viewed`, `similar_to:{id}`, `in_category:{id}`, `on_sale`, `trending`, `new`);
   - a `request_id`;
   - the experiment `variant`.

### 6.7 API endpoints

| Endpoint | Caller | Auth | Caching | Phase |
|---|---|---|---|---|
| `GET /api/v1/products?sort=popularity\|trending\|most_reviewed` (`popularity` answers `ranked_by`) | Web cached loaders, BFF | Public | Web shell (time-based for these sorts) | 0 |
| `POST /api/v1/storefront/recs/personal` | Web BFF only | Signed like the beacons (`StorefrontBeaconMiddleware`); bearer for members; Caddy returns 404 on the public API host, as for visits | None (private) | 0 |
| `POST /api/v1/storefront/rec-events` | Web BFF (`/api/visit`, `k: "r"`) | Signed beacon | — | 0 |
| `GET /api/v1/storefront/recs/products/:id?kinds=similar,also_viewed,goes_with&limit=` | Web cached loader | Public | Shell, tags `t:{slug}:recs:{id}` + catalog | 1 |
| Cart and order-confirmation suggestions | Embedded in the cart and order payloads, or `GET …/recs/cart` | Cart cookie / bearer | None | 1 |
| `GET /api/v1/admin/reports/recommendations` (+ `/widgets`, `/products`) | Admin | Owner | Admin cache tag, busted by `recs-rollup` | 0 (card), 1 (page) |
| `GET\|PATCH /api/v1/admin/recommendations/settings`, `…/categories/:id` | Admin | Owner | — | 1 |
| `GET /api/v1/admin/recommendations/explain/:productId` | Admin | Owner | — | 1 |
| `GET\|PATCH /api/v1/account/recommendation-preferences`, `POST\|DELETE …/hidden/:productId` | Web BFF | Member | — | 1 |

The admin `PATCH` endpoints follow the repo's settle-then-persist rule: a same-value write is a no-op (`AGENTS.md`).

House rules every new endpoint follows (`apps/api/AGENTS.md`):

- Each response shape is a named OpenAPI component, and each endpoint has a Japa functional test that calls `assertAgainstApiSpec()`.
- A cached endpoint gets the four cache tests: cold miss, warm hit, fresh data after a tag bust, and the spec check.
- The public product-recs read joins `LAZY_TENANT_PATHS`, with its hit/miss test, so a request served from cache runs no SQL.
- Its API cache tag is mapped to the web's new `recs` kind in `storefront_revalidate/tags.ts`. Without that mapping the storefront never hears about changes.
- Admin lists go through the TableView primitive.

### 6.8 Storefront integration and the caching rule

**The rule (exact).**

1. **A section is public** when its output depends only on:
   - the shop and locale;
   - the route's parameters;
   - the published design;
   - catalog and merchandising state;
   - shop-level aggregates.

   Public sections render in the cached shell through `'use cache: remote'` loaders, tagged `t:{slug}:recs[:{id}]` plus the catalog or deals tags.
2. **A section is personal** when any input comes from the shopper: cookies, session, customer, browser storage or cart.
   - Personal data never enters a cache scope or a shared cache key. The existing lint `calibra/no-request-api-in-cache` covers the server side.
   - The island fetches `GET /api/recs` (a route handler, as the house rule requires for client reads) with `PRIVATE_NO_STORE`.
3. **Every personal section has a public fallback** rendered in the shell at the same size, under the fallback's own title.
   - The island swaps in the personal variant only when the response meets the widget's minimum (§4.1). Otherwise the fallback simply stays.
   - There is no layout shift, and first-time visitors see a complete page.
4. **One request per page view.**
   - The page knows its personal sections from the published design, so it passes the list to one client provider.
   - The provider issues a single batched request, keyed in React Query by (page, widgets, seeds).
   - Timing: right after hydration when a personal section is above the fold; otherwise when the first one comes within 400 px of the viewport (Shopify's Dawn uses the same margin).
5. **Who doesn't request at all:**
   - a guest with no seeds;
   - a crawler;
   - a member who switched personalization off.

   First-time visitors therefore cost the server nothing.
6. **Live pages render personal widgets on the server**, with no island: the cart, the checkout success page and the account pages (`instant = false` already).
7. **Edit mode.** In the Composer's frame, a personal section renders a deterministic sample built from public data, as `homeRecent()` does today.

**Why islands and not server holes.**

- Guest history lives in the browser, so the server cannot see it without a new cookie.
- React 19.2 reveals a streamed Suspense boundary no sooner than about 300 ms after the shell paints (`apps/web/docs/performance.md` §9.4). A client fetch doesn't pay that.
- The recently-viewed rails already work this way.

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web BFF
    participant A as API
    participant C as Redis and Postgres
    B->>B: Paint the cached shell with public fallbacks in personal slots
    B->>B: Hydrate and read browser history (no seeds: stop)
    B->>W: GET /api/recs (page, widgets, seeds)
    W->>A: POST /storefront/recs/personal (signed, bearer if member)
    A->>C: Features, deal pool, neighbour lists (cached)
    A-->>W: Widgets with cards, reasons, request_id, variant
    W-->>B: 200, private, no-store
    B->>B: Swap fallback for personal content at the same size
    B->>W: sendBeacon impressions and clicks (kind r)
```

**Latency budgets [I].**

| Step | Budget |
|---|---|
| Cached shell | Unchanged (home TTFB ≈ 9 ms from cache, `performance.md`) |
| JavaScript added by the island | ≤ 6 KB gzip (the rail components are reused). Hydration INP is already the weak spot |
| BFF's own work in `/api/recs` | ≤ 10 ms |
| API personal endpoint | p95 ≤ 40 ms, p99 ≤ 100 ms (≤ 6 widgets, ≤ 30 seeds) |
| BFF → API timeout | 300 ms. On timeout the response is empty and the fallback stays |
| Public product-recs endpoint (cache miss) | p95 ≤ 50 ms |
| Layout shift from personal sections | 0 (same-size swap) |

**The "no-flash" step (Phase 2) [I].**

- **The problem.** Returning visitors would see a fallback replaced by personal content in the first screen.
- **The fix.** A tiny inline head script sets `data-recs="1"` on `<html>` when the browser list has at least 2 entries. CSS then shows a same-size skeleton instead of the fallback in above-the-fold personal slots, capped at 600 ms.
- **Prerequisite.** Our CSP sets only `frame-ancestors`, so an inline script is allowed today. `<html>` then needs `suppressHydrationWarning`, the same pattern theme scripts use.
- **Limit.** The script can only see the browser's list. A member whose history lives only on the server (a new device) still sees the swap.
- **Result.** Personal rows can move right under the hero (§3.4).

**Seed lists stay out of logs.** Caddy writes JSON access logs, query strings included. We add a log filter that deletes the seed parameter of `/api/recs` and, while we are at it, the `ids` parameter of the existing guest `/api/products?ids=` reads (§8.1).

### 6.9 Composer sections

| Section | Pages and zone | Settings (existing field kinds only) | Public fallback in the shell | Phase |
|---|---|---|---|---|
| **`deals_for_you`** (new) | home `main` | `title`, `subtitle`, `count` (range 4–12, default 8), `layout` (segmented: rail \| grid), `countdown` (toggle) | Live deals in the merchant's order, titled «پیشنهادهای ویژه» | 0 |
| `offer_grids` (+settings) | home `main` | Existing `max_grids` (1–4) + `personalize` (toggle, **default off**), `keep_shopping` (toggle, default on), `price_band` (toggle, default on) | Today's cards | 0 (price band: 1) |
| **`for_you_rail`** (new) | home `main`; product `rails` | `source` (select: browsing \| trending_categories \| picked), `title`, `count` (6–24, default 12), `fallback` (select: trending \| best_selling) | The chosen public rail under its own title | 1 (browsing), 2 (others) |
| `pdp_related` (+setting) | product `rails` | `source` (select: auto \| also_viewed) | Public | 1 |
| **`pdp_bought_together`** (new) | product `rails` | `title`, `count` (2–8, default 4) | Public; hides when empty | 1 |
| `best_sellers` (+setting) | home `main` | Existing `title` and `count` (3–9) + `rank` (select: best_selling \| trending, default best_selling), with a default title per rank | Public | 0 |
| `category_rail`, `cat_ranked` | home; listing `landing` | `popularity` now means best selling; the sort options gain `trending` | Public | 0 |

Composer rules that apply ([`packages/composer/AGENTS.md`](../packages/composer/AGENTS.md), [`apps/web/docs/composer.md`](../apps/web/docs/composer.md)):

- **Registration.** A new type needs a `SectionDefinition`, its key in the zone's `accepts`, and a renderer in `registry.ts`. `registry.test.ts` fails until all three exist.
- **The island gets plain props.** The server renderer reads the section's settings and passes plain values to the client island, because no `"use client"` module outside the editor may import `@calibra/composer` (lint `calibra/composer-client-import`).
- **Copy** goes into `messages/composer/{fa,en}/sections-*.json`.
- **Build.** Rebuild the package with `pnpm --filter @calibra/composer build`.
- **The default composition is unchanged.**
  - The new sections are not added to it, and `personalize` defaults to off, so the parity screenshot gate holds.
  - The best-seller data change (W15) does change rail contents. The parity baseline is recaptured deliberately in Phase 0.
- **Turning it on by default.** After the Phase 0 holdout shows a non-negative result, `deals_for_you` and `personalize` go into the default home in one deliberate parity update.

### 6.10 Admin: controls and analytics

**Controls** (owners only; toggles use `useSettleMutation`):

- **Marketing → Recommendations:**
  - A master switch for personal recommendations on this shop.
  - Exclusions: products, categories and tags that are never recommended (gift cards, samples, spare parts).
  - **Sensitive categories (Q4).** Shops don't share a category tree, so the platform's default list is a list of keywords (fa and en) matched against the shop's category names; matching categories are flagged automatically. The merchant can flag more, and can unflag an automatic match only after a confirmation that explains the effect. A dedicated baby-goods shop, for example, would otherwise lose personalization across its whole catalog (§8.1, PR-7).
  - "This shop sells mainly to children" → personalization off by default.
  - **Explain:** pick a product and see each of its neighbour lists with scores, support, gate status and source (picked, co-view, co-purchase, content). This is the tool for trust and debugging. There is no per-shopper explain view, by design.
- **Product editor:**
  - "Similar picks" (= upsells) and "Goes with" (= cross-sells), each up to 10 and ordered by drag and drop (the house rule).
  - An "Also show automatic suggestions" switch, as Shopify offers.
- **Category editor:** card headline (fa/en), card image, price-band override and the sensitive flag.

**Analytics → Recommendations** reuses the report chrome in `apps/admin/src/views/analytics/components/*`:

- **Stat cards:**
  - recommendation clicks;
  - viewable CTR;
  - attributed orders (direct and assisted, never summed);
  - attributed revenue as a share of shop revenue.
- **A daily series:** impressions, clicks and attributed revenue.
- **A table per widget:**
  - impressions, CTR and add-to-cart rate;
  - attributed orders and revenue;
  - **fallback share** ("60% of 'For you' showed best sellers: your shop needs more data");
  - holdout lift with a confidence interval, or "not enough data yet".
- **A "data maturity" card** showing the shop's tier and what unlocks next, e.g. "'Also viewed' turns on per product once it is viewed with another product in at least 2 separate visits".
- **Top lists:** the most recommended and the most clicked products.
- **A freshness chip** with the last rollup time.

### 6.11 Multi-tenant isolation and per-shop limits

**Isolation.**

- Every new table has `tenant_id` and FORCE RLS.
- Jobs run per shop under `forEachTenant`. Any fleet-level read (the platform console) uses `postgres_admin` and returns aggregates only.
- Every recommendation query also states `tenant_id = $1`. This is defence in depth, and it also helps the planner (§6.2).
- Cache keys and Redis counters include the tenant id, and web tags are per shop.
- **Shared across shops:** model weights (read-only), tuning values, and bandit priors per tier (aggregates).
- **Never shared:** products, visitors or behaviour (decision D14).

**Limits [I].**

| Limit | Value |
|---|---|
| Seeds per request | 30 (guests), 50 (members) |
| Personal widgets per request | 6 |
| Candidates scored per request | 3,000 |
| Stored neighbours per product and kind | 30 |
| In-memory all-pairs content scoring | ≤ 20,000 products; above that, only changed products are rescored nightly, and the shop is the pgvector trigger (§6.2) |
| Nightly job time per shop | 60 s soft, 300 s alert; one run per shop at a time |
| Rec-event beacons | 60 per visitor per minute, plus the existing per-address budget |
| Personal endpoint | Rate-limited per visitor and per address at the BFF |

---

## 7. Evaluation and experimentation

### 7.1 Offline harness (Phase 1, extended in Phase 2)

**The tool.** A command, `node ace recs:eval --tenant <slug> --strategy <name> --split <date> --horizon 14d`, writes JSON and a markdown table. It runs weekly on real shops and reports aggregates only.

**Split by time.** Train on data up to T, test on the next 7–14 days. Random splits and leave-one-out leak the future ([Ji et al., TOIS 2023](https://arxiv.org/abs/2010.11060)).

**Tasks:**

- **Next view.** For each test visit and each position t ≥ 2, query with the view at t−1 (or the last 3 views) and predict the view at t. This covers W1, W2 and W9.
- **Hidden basket item.** Hide one product of a test order and predict it from the others. This covers W3, W12 and W13.
- **Next 7 days.** Predict the products viewed in the next 7 days from the history before T. This covers W8 and W11.

**Metrics.** We rank the full catalog, because sampled metrics can disagree with exact ones ([Krichene & Rendle, KDD 2020](https://arxiv.org/abs/1912.02263)), and with 5,000 items full ranking is cheap.

- HR@10 and NDCG@10.
- Catalog coverage.
- The mean popularity percentile of what we recommend (popularity bias).
- Intra-list diversity.

Results are reported per shop and macro-averaged per tier.

**Baselines in every run:**

- decayed popularity;
- same category by popularity (today's fallback);
- attributes;
- co-view;
- the hybrid (sweep k);
- Amazon's z-score variant;
- from Phase 2, embeddings;
- from Phase 3, EASE.

**A planted-structure generator.** Spin data is synthetic and has no real co-view structure. So a dev command plants clusters of co-viewed products and complement pairs inside noise. CI tests then check that:

- the pipeline recovers at least 90% of the planted pairs in its top 10;
- it returns none of the control pairs.

This tests the pipeline, not the quality.

**Caution.** Offline wins can invert online. At swissinfo, "most popular" was best offline and worst online ([Garcin et al., RecSys 2014](https://infoscience.epfl.ch/record/210409)). The harness is a filter, not a verdict.

### 7.2 Online metrics and attribution

- **Per widget:**
  - viewable impressions;
  - CTR;
  - add-to-cart rate from the widget;
  - attributed orders and revenue;
  - fallback share;
  - the "not interested" rate.
- **Attribution: same visit only (D20).** Shown as two numbers, never summed:
  - **Direct:** the clicked product was in an order placed in the same visit.
  - **Assisted:** any order placed in the visit after a recommendation click.
  - Visits use our existing 30-minute session, and orders are already linked to it (`analytics_sessions.order_id`).
  - This matches Nosto's conservative same-session click-and-buy ([Nosto](https://help.nosto.com/en/articles/580609-conversion-attribution-and-definition)) and Dynamic Yield's direct/assisted split ([Dynamic Yield](https://support.dynamicyield.com/hc/en-us/articles/360007279418)).
  - We reject 30-day windows, which flatter the numbers.
- **Clicks alone are not the goal.** Amazon prefers down-session value to clicks, because click-optimizing promotes content that isn't relevant to the shopping mission ([Kanase et al.](https://ceur-ws.org/Vol-3303/paper3.pdf)). Add-to-cart and attributed orders are the primary metrics. CTR is a diagnostic.

### 7.3 Experiments with small per-shop traffic

**Per-shop A/B testing is statistically out of reach for small shops.** With n ≈ 16·σ²/δ² per arm (α = 0.05, power 0.8; [Kohavi et al. 2009](https://link.springer.com/article/10.1007/s10618-008-0114-1)):

| Metric (baseline) | Relative lift to detect | Sessions per arm | Days at 200 eligible sessions a day (one shop, 50/50) | Days pooled at 15,000 a day |
|---|---|---|---|---|
| Widget CTR (5%) | +20% | ~7,600 | ~76 | ~1 (run 14 anyway) |
| Widget CTR (5%) | +10% | ~30,400 | ~300 | ~4 |
| Visit conversion (2%) | +20% | ~19,600 | ~196 | ~3 |
| Visit conversion (2%) | +10% | ~78,400 | ~780 | ~11 |

The sample sizes are computed from the formula **[I]**. The pooled column assumes, for example, 300 opted-in shops with 50 eligible sessions each.

**What we do instead:**

1. **A per-widget holdout, from Phase 0.** 10% of *eligible* visitors (those whose browser sent seeds) get the fallback.
   - **Assignment:** `bucket = HMAC(APP_KEY, experiment_id + ":" + subject) mod 100`, where the subject is the customer id when signed in and the visitor hash otherwise. The visitor id is already signed and server-minted.
   - **Both arms log impressions**, so lift is measured between equals.
   - **The cost of safety.** A 90/10 split needs ≈ 2.8× the traffic of a 50/50 split for the same precision **[I]**. That is acceptable for an always-on safety measurement.
2. **Pooled experiments across shops for decisions (Phase 2).**
   - The same assignment, stratified by shop and tier.
   - The analysis includes a shop fixed effect.
   - Runs last at least 14 days, to cover weekly cycles.
   - CUPED variance reduction applies when a pre-period metric exists ([Deng et al. 2013](https://exp-platform.com/cuped/)).
   - **Results are pooled per tier. Merchants see their own numbers with intervals, but no per-shop "winner" calls.**
3. **Interleaving for changes that only reorder items within one rail (Phase 2).**
   - Team-draft interleaving merges two rankers into one list and credits each click to the ranker that contributed the item.
   - It is reported to need 10–100× fewer users ([Spotify](https://confidence.spotify.com/glossary/interleaving); [DoorDash survey](https://careersatdoordash.com/blog/doordash-experimentation-with-interleaving-designs/)).
   - It is not valid for whole-experience changes.
4. **Bandits for card choice (Phase 3).** See §4.11.

**Decision rule:** ship when the primary metric's 95% interval excludes zero and every guardrail holds. Use a fixed horizon with no peeking.

### 7.4 Guardrails

| Guardrail | Threshold [I] |
|---|---|
| Shop conversion and revenue per visitor (pooled) | No drop beyond noise in the treatment arm |
| Web Vitals on home and product pages, read from our own beacons (tagged with "personal sections present") | LCP p75 within +50 ms; CLS from personal sections = 0; INP no worse |
| Personal endpoint | p95 ≤ 40 ms, errors < 0.5% |
| Empty-section rate, fallback rate | Tracked per tier. A jump means data or filter bugs |
| "Not interested" rate | Alert on a jump. It signals creepiness or noise |
| Privacy | No personal data in any shared cache: a shell-probe assertion in CI |

---

## 8. Privacy, consent, transparency and shopper controls

### 8.1 Principles (requirements for the implementation)

Gartner found that 38% of customers would stop doing business with a brand whose personalization felt "creepy" ([Gartner 2019](https://www.gartner.com/en/newsroom/press-releases/2019-03-11-gartner-survey-shows-brands-risk-losing-38-percent-of)). Personalized ads also work better when data collection is overt, and backfire when it is covert ([Aguirre et al. 2015](https://researchportal.bath.ac.uk/en/publications/unraveling-the-personalization-paradox-the-effect-of-information-/)). Hence:

| # | Rule |
|---|---|
| PR-1 | **Shop-scoped only.** Every signal, profile and list belongs to one shop under RLS. No cross-shop profile, no shared identifier, no "network" signals. The "Why" sheet says so. |
| PR-2 | **Minimal data.** Product-level events only. No IP, raw user agent, location or free text in recommendation data. Search terms are aggregate only, with phone-number-like and email-like terms dropped at ingest. |
| PR-3 | **No guest profile.** A guest's personal widgets are computed per request from the list their own browser keeps, and the server stores nothing new about a guest. The existing visit analytics gain a product id on product pageviews (Phase 1), used only for shop-level aggregates such as "also viewed". |
| PR-4 | **Transparency.** Every personal widget names its source in its title or subtitle. Each has a "Why am I seeing these?" sheet, and the shop's privacy page gets a "Recommendations" paragraph. |
| PR-5 | **Controls.** Personalization on/off, pause history, clear all, remove one, and "not interested" (§8.2). |
| PR-6 | **Erasure.** Deleting an account purges the customer's recommendation events, history and preferences (§5.5). |
| PR-7 | **Sensitive categories are never personalized.** A platform keyword list (fa and en) flags categories about health and medicine, sexual wellness and intimate apparel, pregnancy and baby, religious items, weight loss and mental health; merchants add their own flags, and can unflag an automatic match only after a confirmation (§6.10). Flagged categories are never a signal and never appear in "Because you viewed", Deals for you or the cards. They stay allowed in public rails such as best sellers. Target's pregnancy predictions are the cautionary tale: they caused a backlash, and Target then disguised the inference rather than stop ([Duhigg 2012, via KDnuggets](https://www.kdnuggets.com/2012/02/how-companies-learn-your-secrets.html)). |
| PR-8 | **Children.** A shop marked as mainly for children has personalization off by default. This is the ICO Children's Code pattern ([Standard 12](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/12-profiling/)). |
| PR-9 | **Shared devices.** Personal results never sit in a shared cache. Titles never reveal anything embarrassing. The home's personal rows can be hidden. |
| PR-10 | **Honest deals, no personal prices.** "Deals for you" only re-ranks public discounts against a real regular price. |
| PR-11 | **Messaging.** Recommendations go by SMS or email only to explicit opt-ins (`product_alerts` already carries tokens). |
| PR-12 | **No compulsive patterns.** Rails end, there is no infinite feed and nothing autoplays, and countdowns show only real deadlines. The EU's Digital Fairness Act proposal targets addictive design ([Osborne Clarke](https://www.osborneclarke.com/insights/proposed-eu-digital-fairness-act-targets-addictive-design-dark-patterns-and-unfair)). |
| PR-13 | **GPC and DNT.** Already honoured with a session-only cookie. Those visitors' recommendation events stay session-scoped (no visitor hash), and on-device personalization still works because nothing is stored. |
| PR-14 | **Logs.** Seed lists never reach access logs (§6.8). |
| PR-15 | **Consent mode (future).** For a shop that serves EU residents, guest personalization stays off until opt-in, with equally prominent buttons. |

### 8.2 Shopper controls and microcopy

| Control | Guests | Members | fa | en |
|---|---|---|---|---|
| Why sheet (link on each personal section) | ✓ | ✓ | «چرا این‌ها را می‌بینم؟» | "Why am I seeing these?" |
| Why sheet body | ✓ | ✓ | «این پیشنهادها بر اساس کالاهایی است که در همین فروشگاه دیده‌اید یا به سبد افزوده‌اید. فعالیت شما با فروشگاه‌های دیگر به اشتراک گذاشته نمی‌شود.» | "These are based on items you viewed or added to your cart in this shop. Your activity isn’t shared with other shops." |
| Not interested (per card) | Device | Account | «به این علاقه ندارم» | "Not interested" |
| Confirmation toast | ✓ | ✓ | «دیگر از این کالا برای پیشنهادها استفاده نمی‌کنیم» | "We won’t use this item for recommendations anymore" |
| Personalization switch | Device | Account | «پیشنهادهای شخصی‌سازی‌شده» | "Personalized recommendations" |
| Switch hint | ✓ | ✓ | «اگر خاموش باشد، فقط پرفروش‌ها و کالاهای تازه را می‌بینید.» | "When off, you’ll see best sellers and new arrivals only." |
| Pause history | Device | Account | «ثبت بازدیدها را متوقف کن» | "Pause view history" |
| Clear all (exists) | ✓ | ✓ | «پاک کردن همه» | "Clear all" |

- **The confirmation toast** mirrors Netflix's "won't be used for recommendations" message, which tested well with NN/g. Feedback must apply immediately ([NN/g](https://www.nngroup.com/articles/recommendation-guidelines)).
- **Phase 3 adds "Don't use this purchase for recommendations"** for gifts, as Amazon offers ([Amazon help](https://digprjsurvey.amazon.com/csad/help/node/GWXKS5URFHJUVUDN)).

### 8.3 Iran: legal notes (research summary, not legal advice)

- **The Electronic Commerce Law (1382/2004), chapter 3** ([text](https://edalatsara.com/rules/قانون-تجارت-الکترونیکی/فصل-سوم---حمایت-از-«‌داده-پیام»‌های-شخصی-‌(حمایت-از-داده---Data-Protection)-‌); [DLA Piper](https://www.dlapiperdataprotection.com/index.html?c=IR&t=law)):
  - **Art. 58:** processing personal data that reveals ethnic origin, religious or ideological views, moral characteristics, or physical, mental or sexual condition requires **explicit** consent. We avoid the question by never personalizing sensitive categories (PR-7).
  - **Art. 59:**
    - stated purposes;
    - only the data necessary for them;
    - accuracy;
    - the person's access and correction;
    - complete erasure on request.

    These map to PR-2, PR-4, PR-5 and PR-6.
- **Consumer protection.** Inflating a base price and then announcing a discount is reported as a breach of Art. 7 of the Consumer Rights Protection Law, and online violations are actively monitored ([Aftab News](https://aftabnews.ir/fa/news/491608/فریب-مشتریان-با-حراج-جمعه-سیاه); [Mehr](https://www.mehrnews.com/news/6753085/چرا-تخفیف-در-ایران-معنای-واقعی-ندارد)). Hence PR-10: "Deals for you" shows only real discounts.
- **SMS.** CRA resolution 3-270 bans promotional SMS without the subscriber's prior permission ([Entekhab](https://www.entekhab.ir/fa/news/866838/ارسال-پیامک-تبلیغاتی-و-اطلاع-رسانی-بدون-اجازه-ممنوع-است)). Hence PR-11.
- **The comprehensive data-protection bill.**
  - The cabinet approved it on 23 Tir 1403 (July 2024), and it went back to commission by October 2024 ([Tabnak](https://www.tabnak.ir/fa/news/1266116/بازمانده-دولت-دوازدهم-مامور-اجرای-لایحه-رازآلود-در-دولت-چهاردهم)).
  - We found no evidence that it has been enacted. **Re-check rc.majlis.ir before launch.**
- **eNamad.** We found no privacy or personalization obligation in the eNamad requirements ([Zoomit guide](https://www.zoomit.ir/howto/178304-how-to-register-for-enamad/)). That is an absence of evidence, not proof.
- **Product implication [I].** The Iranian floor is thin, so we design to the stricter EU bar (§8.4). It future-proofs us, and visible controls set Calibra shops apart: Digikala's public privacy notice describes no recommendation controls ([Digikala Mag](https://www.digikala.com/mag/حریم-خصوصی/)).

### 8.4 GDPR and the EU as the reference bar

| EU rule | What it would require | Our design |
|---|---|---|
| Lawful basis: legitimate interest ([EDPB Guidelines 1/2024 v2](https://www.edpb.europa.eu/system/files/2026-11/edpb_guidelines_202401_legitimateinterest_v2_en.pdf)) | A balancing test and an easy objection | First-party, same-shop recommendations; the personalization switch; transparency |
| ePrivacy: trackers that pick products from browsing need prior consent ([CNIL](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ?lang=en)) | Consent for guest personalization | PR-15 consent mode, for EU-facing shops only |
| Art. 22, automated decisions ([WP251 commentary](https://www.twobirds.com/insights/2017/global/article-29-working-party-guidelines-on-automated-decision-making-and-profiling)) | Ordinary recommendations usually aren't "significant"; differential pricing can be | No personalized prices (PR-10) |
| DSA Art. 27: explain the recommender's main parameters ([Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/dsa-decoded-10-algorithmic-transparency-under-the-dsa-102mgg8)) | An explanation and the user's options | The "Why" sheet and the switch. A single-seller shop is probably not a "platform", but we copy the pattern |
| Omnibus Directive ([Baker McKenzie](https://connectontech.bakermckenzie.com/?p=951); [iubenda](https://www.iubenda.com/en/blog/obligations-when-announcing-a-price-reduction-understanding-the-omnibus-directive)) | Disclose personalized prices; show the prior price on reductions | No personalized prices; honest regular prices |
| Children (ICO Standard 12) | Profiling off by default | PR-8 |

### 8.5 Documents and policies to update (Phase 1)

- **`apps/api/AGENTS.md`, "Audience analytics → Privacy model".** It says members are linked "solely for the guest / member split". Storing a product id on product pageviews, using them for co-view aggregates, and using member history for personalization extend that purpose. The section must say so, and it must record PR-2, PR-3 and PR-13.
- **The shop's privacy page**, if Calibra provides a template (Q5): a Recommendations paragraph covering purposes, signals, retention, controls, and no sharing across shops.
- **The admin:** a short merchant-facing explanation next to the Recommendations settings.

---

## 9. Roadmap

```mermaid
flowchart LR
    P0["Phase 0: real popularity, Deals for you v0, personal offer cards v0, measurement"] --> P1["Phase 1: data foundation, neighbours, product, cart and empty-state widgets, controls, harness"]
    P1 --> P2["Phase 2: embeddings, full profile, for-you rails, Deals for you v1, pooled experiments"]
    P2 --> P3["Phase 3 on evidence: EASE, STAN, card bandit, semantic search, images, offline themes"]
    Q1{{"Owner approval: the embedding runtime"}} -.-> P2
```

Effort is in engineer-days with coding agents **[I]**. The estimates assume the existing patterns: jobs, beacons, Composer, report chrome.

### Phase 0: quick wins with existing data (≈ 9 days)

**Scope:**

| Item | Days |
|---|---|
| **P0.1** `product_stats` and the `recs-stats` job (views from the `analytics_daily` page rollup until P1.1); `popularity` becomes best selling and answers `ranked_by`, which fixes every existing call site at once (home, mega menu, search, cart, product-page fallback, no-results); new `trending` and `most_reviewed` sorts (API, SDK, Composer options); the `best_sellers` rank setting and its honest fallback title; the default template's sort label; the Meilisearch tie-break. **W15, W16** | 2 |
| **P0.2** The personal endpoint, `GET /api/recs`, the batched island provider, the fallback swap, edit-mode samples, holdout assignment | 2.5 |
| **P0.3** **Deals for you v0 (W8):** direct hits + category affinity + deal quality + caps; the `deals_for_you` section | 1.5 |
| **P0.4** **Personal offer cards v0 (W5, W6):** the `personalize` toggle on `offer_grids`, with the default titles; the merchant's own card headlines arrive with P1.6 | 1.5 |
| **P0.5** **Measurement v0:** beacon kind `r`, Redis counters, `rec_events`, `recs-rollup` → `rec_daily`, and a card on the admin Audience report | 1.5 |

- **Dependencies:** none outside the repo. Only existing tables are read: orders, carts, `recently_viewed_products`, deals and the browser list.
- **Success metrics:**
  - The best-seller rail's top 9 match the admin's top products by units for the same window, allowing for the decay and the 3-unit cap per order in `sold(i)` (§4.3).
  - Personal endpoint p95 ≤ 40 ms. No CLS from personal sections. Home LCP p75 within +50 ms.
  - After 2 weeks, a pooled read of Deals for you against its 10% holdout on CTR and add-to-cart: a direction, not yet significance.
- **Risks:**
  - The best-seller change trips the parity screenshot. Mitigation: recapture deliberately.
  - A visible fallback-to-personal swap. Mitigation: place personal sections below the first screen.
  - Redis counter loss. Accepted: the counters fail open, and the counts are diagnostics.

### Phase 1: data foundation and behavioural neighbours (≈ 18 days)

**Scope:**

| Item | Days |
|---|---|
| **P1.1** `analytics_events.product_id`, resolved at ingest; backfill; index | 1 |
| **P1.2** The `recs-neighbors` job: noise filters, baskets, LLR and cosine for co_view, co_cart and co_buy; content lists from catalog fields and title words (§4.5); the blend; tiers; tag busts; pure scoring with unit tests | 3.5 |
| **P1.3** Public product recs endpoint; **W1, W2** via `pdp_related.source`; **W3** `pdp_bought_together` | 2 |
| **P1.4** **W9** `for_you_rail` (browsing); **W7** price-band cards; the neighbour term in Deals for you | 1.5 |
| **P1.5** **W12** cart, **W13** order confirmation, **W14** empty states and no results | 2 |
| **P1.6** Merchant controls: exclusions, sensitive categories, the children switch, relabelled picks plus the automatic switch, category card overrides, the explain view | 2.5 |
| **P1.7** The Analytics → Recommendations page; direct and assisted attribution in the rollup | 1.5 |
| **P1.8** Shopper controls, the "Why" sheet, privacy doc updates (§8.5), `search_terms_daily`, the Caddy log filter | 1.5 |
| **P1.9** Offline harness v1 and the planted-structure generator, with CI tests | 2 |

- **Dependencies:** Phase 0's stats, endpoint and measurement.
- **Success metrics:**
  - At least 95% of product-page views show a "Similar" rail with 4 or more items.
  - The share of product views with a behavioural "also viewed", tracked per tier.
  - "Frequently bought together" is only ever titled so on co-purchase evidence (a test).
  - Hybrid ≥ attributes on harness NDCG@10 for T1+ shops.
  - Nightly runtime within budget.
  - The planted-pair recovery test passes in CI.
- **Risks:**
  - Sparse data produces false pairs. Mitigation: the LLR gate, minimum support, bot filters and planted tests.
  - Merchants are confused by generic results. Mitigation: the explain view and the data-maturity card.
  - The privacy purpose change. Mitigation: documented in §8.5.

### Phase 2: content intelligence and the full personal engine (≈ 18 days)

**Scope:**

| Item | Days |
|---|---|
| **P2.1** `product_embeddings` (a plain `bytea` column, §6.2), the float16 codec and the in-memory exact scorer, with tests | 0.5 |
| **P2.2** The embedding worker: the `embedder` image target on a glibc base (§6.3) and its compose service, the vendored model, ONNX Runtime int8, the `embeddings` queue, `content_hash`, backfill, incremental updates | 4 |
| **P2.3** The model bake-off on labelled Persian pairs. The owner spot-checks about 100 pairs | 1.5 |
| **P2.4** Embedding content lists and the blend update | 1.5 |
| **P2.5** Visitor profile v1: smoothed category and brand affinity, price level, interest centroids | 2 |
| **P2.6** **W10, W11**; **Deals for you v1** (vectors, embedding-based MMR, exploration slot) | 2.5 |
| **P2.7** The no-flash step, fetch on approach, the Web Vitals tag | 1 |
| **P2.8** Experiments: assignment service, pooled analysis with shop fixed effects, CUPED, interleaving | 3.5 |
| **P2.9** Tuning on real shops with the harness | 1.5 |

- **Dependencies:**
  - Phase 1's neighbours and harness.
  - **Owner approval of the embedding runtime dependency and its glibc worker image (Q1)**, and of capacity (Q2).
- **Success metrics:**
  - A pooled experiment of personal rails against their fallbacks: add-to-cart from widgets up, with a 95% interval excluding zero, and no guardrail regressions.
  - Embeddings beat the Phase 1 content lists on the labelled Persian pairs (every tier) and on harness NDCG@10 for T1 shops.
  - Backfill of all shops finishes within one night.
  - Personal endpoint p95 still ≤ 40 ms.
- **Risks:**
  - The model under-performs on short Persian titles. Mitigation: the bake-off decides, and the blend keeps attributes.
  - CPU contention on the single host. Mitigation: night schedule, capped threads, or a second small box (Q2).
  - The second worker image drifts from the main one. Mitigation: one Dockerfile with two targets, built by the same images workflow; the WebAssembly backend as the fallback (§6.3).

### Phase 3: on evidence only (pick and choose)

| Item | Effort [I] | Gate |
|---|---|---|
| EASE in a small Python container (+ SANSA past 20,000 items) | 5–7 days | T2+ shops exist, and the harness shows +5% NDCG@10 |
| pgvector compiled into our Alpine Postgres image (spin, CI, production), the column converted to `halfvec`, a partial HNSW index per very large shop | 2–3 days | A shop above ~20,000 sellable products outgrows the nightly budget, or semantic search needs vectors in SQL (§6.2) |
| STAN session kNN for the in-session rail | 3 days | ≥ 5,000 multi-view visits in 90 days on some shops |
| Card-ordering bandit (Thompson sampling, pooled priors) | 4 days | Phase 2 experiments running; at least 3 card types live |
| Meilisearch upgrade + hybrid Persian semantic search + `/similar` for big shops | 7–10 days | Search quality is a priority; the upgrade path is rehearsed |
| Image similarity (SigLIP 2 / OpenCLIP, licence-checked) | 5 days | Fashion-heavy shops ask for it |
| Offline themed cards and attribute extraction with a self-hosted open-weight model (Instacart's offline pattern) | 5–7 days | A reliable self-hosted model on our hardware or rented GPU |
| Buy it again (W18) and "price dropped on what you viewed" alerts | 2–4 days | Consumable categories marked; alert opt-ins |

---

## 10. Open questions and decision log

### 10.1 Open questions for the owner

| # | Question | Why it matters | Our recommendation |
|---|---|---|---|
| Q1 | Approve the one Phase 2 dependency, **`@huggingface/transformers`** in `apps/api` (Apache-2.0; it brings ONNX Runtime, MIT), run by a second, Debian-based build target of the worker image? | `AGENTS.md` requires your confirmation for every dependency. ONNX Runtime's native binaries need glibc, and our images are Alpine (§6.3) | Yes. It is self-hosted with a vendored model, and the WebAssembly backend is the fallback if a second image is unwelcome. No database change is needed: vectors are a plain column (§6.2) |
| Q2 | Run the embedding worker on the production host (≈ 1 GB RAM, 2 threads, at night), or on a second small box? | The host is 4 vCPU / 8 GB and also runs Postgres, Redis, Meilisearch, the API and the storefront | The same host at night for up to ~200 shops; a second box after that |
| Q3 | Is it acceptable to run one experiment across many shops (visitor-level assignment, results pooled per tier)? Should the merchant terms mention it? | Per-shop tests can't reach significance (§7.3). No data crosses shops; only assignment and aggregates are shared | Yes, with a line in the merchant terms |
| Q4 | Ship a **platform keyword list that flags sensitive categories automatically**, which merchants can extend, and may override only through a confirmation? | Law (ECL Art. 58) and trust (PR-7). Shops share no category tree, so a default list can only match category names. A hard lock would switch personalization off across a whole specialist shop (a baby-goods store) | Yes, with the confirmed override |
| Q5 | Does Calibra provide, or want to provide, a shop privacy-page template we can extend with a Recommendations paragraph? | Transparency (PR-4) and ECL Art. 59(a) | Yes, generated from the enabled widgets |
| Q6 | Does any current or near-term shop sell to EU residents, or mainly to children? | Decides whether consent mode (PR-15) and the children default (PR-8) ship in Phase 1 or wait | Ship the children switch in Phase 1; consent mode only when an EU-facing shop appears |

### 10.2 Decision log

| ID | Decision | Status | Rationale | Revisit when |
|---|---|---|---|---|
| D1 | No dedicated vector database | Decided | 10³–10⁴ vectors per shop; precomputed lists; a new stateful service is not justified | A shop needs live filtered ANN beyond Postgres |
| D2 | Embeddings are a plain `bytea` column in Postgres (768 × float16, inline), with the arithmetic in TypeScript; no extension and no ANN index. pgvector, compiled into our Alpine image, is a Phase 3 trigger; Meilisearch vectors come with Phase 3 search | Decided | Nothing queries vectors in SQL; native RLS; no image change, no sync pipeline; avoids collation drift | A shop above ~20,000 sellable products, or semantic search in SQL |
| D3 | Default model multilingual-e5-base (MIT, 768 dimensions); BGE-M3 is the challenger; Hakim (closed weights) and jina (non-commercial) are excluded | Needs Q1 | Licence safety, CPU, inline storage; FaMTEB evidence | The bake-off, or a licence-cleared Persian model |
| D4 | Embeddings run in a Node queue worker built as a glibc (`bookworm-slim`) target of the API image, with the model vendored to our object storage and no network at runtime | Needs Q1 | One language and no new service; ONNX Runtime needs glibc; Iran supply-chain risk | EASE/images bring the Python container (Phase 3) |
| D5 | Neighbour lists are precomputed nightly; no vector search on the request path | Decided | Amazon's model; predictable latency | Never for small shops |
| D6 | Co-occurrence: LLR gate plus shrunk cosine, over co_view, co_cart and co_buy | Decided (tunable) | Robust at small counts; separates substitutes from complements | The harness favours another scorer |
| D7 | Behaviour and content are blended per product, `w_i = s_i/(s_i + k)` | Decided | Each product earns behavioural weight on its own schedule | — |
| D8 | Guest personalization uses browser history sent per request; no server-side guest profile and no new cookie | Decided | Privacy, zero state, reuses the existing list | A product need for cross-device guest history |
| D9 | Personal sections are client islands with a same-size public fallback; one batched request per page | Decided | Cached shells, the ~300 ms hole reveal cost, browser-only history | — |
| D10 | Signals come from existing tables plus `analytics_events.product_id`; a new `rec_events` holds only clicks and adds; impressions are aggregated | Decided | Reuse before adding; small volumes | Event analytics for merchants |
| D11 | `popularity` keeps its key and its «پرفروش‌ترین» / "Best selling" label and finally ranks by units sold (engagement when sales are thin, reported as `ranked_by`); new `trending` and `most_reviewed` | Decided | Today's "best sellers" are "most reviewed"; fixing the sort in place updates about twenty call sites and every stored Composer setting | — |
| D12 | Deals for you is a new section that re-ranks public, honest discounts only; never personal prices | Decided | Iranian consumer law; trust | — |
| D13 | Category cards are a `personalize` mode of the existing `offer_grids`, with keep-shopping and price-band variants | Decided | Reuses the 2×2 card visual and keeps the default composition intact | — |
| D14 | No behavioural pooling across shops; only models, tuning values and priors are shared | Decided | RLS, competition, no shared products | Never for behaviour |
| D15 | A per-widget holdout now; pooled experiments for decisions; no per-shop significance calls | Needs Q3 | Statistics (§7.3) | — |
| D16 | Sensitive categories are never used as signals or shown in personal widgets; a platform keyword list flags them automatically, merchants extend it and override only with a confirmation | Needs Q4 | ECL Art. 58; trust; shops share no category tree | — |
| D17 | No LLM in the request path; offline, self-hosted only, in Phase 3 | Decided | Latency, cost, sanctions, no evidence of lift at our scale | — |
| D18 | EASE, STAN and bandits deferred to Phase 3 behind harness gates | Decided | Gains are small on sparse data; extra operations | T2+ shops and harness wins |
| D19 | No ClickHouse or Kafka; Postgres and Redis | Decided | Volumes in §5.6 | ~50M events a day |
| D20 | Merchants see same-visit attribution, direct and assisted, never summed | Decided | Conservative and comparable | — |

---

## Appendix A. Glossary (for the owner)

- **Embedding (vector):** a list of numbers computed by a model from a product's text or image. Similar products get similar numbers.
- **Vector database:** a service that stores millions of embeddings and finds the nearest ones fast. We don't need one (§1.3).
- **Co-occurrence:** two products appearing in the same visit, cart or order. The basis of "also viewed" and "bought together".
- **Log-likelihood ratio (LLR):** a statistical test of whether two products appear together more often than chance would explain. It stays reliable with small numbers.
- **Cold start:** a new shop, product or visitor with no history yet.
- **Seeds:** the products a visitor recently viewed, carted or bought. The personal widgets start from them.
- **Fallback:** what a widget shows, under its own honest title, when it doesn't have enough confident items.
- **Holdout:** a small random share of visitors who see the fallback, so the gain from personalization can be measured.
- **MMR (Maximal Marginal Relevance):** a way to choose a list that is relevant and also varied.
- **Tier (T0–T3):** how much data a shop has. It decides which methods are worth using.
