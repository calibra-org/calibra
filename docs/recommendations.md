# Recommendations: "Deals for you", category cards and smart suggestions

Design document, 2026-12-01, **revision 2**. **Status: proposed.** This revision answers two reviews of revision 1: one on statistics and machine learning, one on systems and operations. Appendix B lists every finding, whether we accepted it, and where the document changed. The decisions in §10 are ready for the owner's sign-off. Scope: `apps/api`, `apps/web` (bazaar template), `apps/admin`, `packages/composer`. No code has changed yet.

This document combines five research reports (industry practice, algorithms, infrastructure, UX and privacy, and a map of our own code) and the two reviews into one plan. The full bibliography is in [recommendations-sources.md](recommendations-sources.md).

**How to read the evidence.** A statement followed by a link is a fact from that source. A statement marked **[I]** is our own inference, estimate or design choice. Facts about our own code name the file. All numbers marked [I] are starting values that the evaluation harness (§7) will tune.

**Who reads what.** The owner: §1 and §10.1. Whoever builds it: §3 to §9. Reviewers: Appendix B.

---

## 1. Executive summary

### 1.1 In brief

1. **We do not need a vector database.** Amazon's "customers also viewed" and "Deals for you" come from a related-items table built offline and read with simple lookups, not from vector search. Our shops are small enough that we precompute everything in Postgres (§1.3).
2. **Phase 0 (≈ 18–21 working days, about 4 weeks)** ships **"Deals for you"** in the home page's existing deals band, **real best sellers**, and the groundwork that keeps the results honest:
   - the owner's own visits and test orders don't count;
   - every discount is checked against the product's lowest price in the previous 30 days;
   - a 10% holdout measures the real gain.
3. **Phase 1 (≈ 28–32 days, about 6 weeks)** adds:
   - Amazon-style personal category cards, including a 2×2 "Deals for you" card;
   - "Similar", "Shoppers also viewed" and "Goes well with" on product pages;
   - "Related to items you viewed" on the home page;
   - a smarter "Complete your cart";
   - controls for merchants and shoppers.
4. **Later, and only when the data supports it:**
   - Phase 2: price-band cards, trending items, suggestions on empty pages, and personal filter shortcuts on category pages.
   - Phase 3: language-model embeddings, stronger models and semantic search.
5. **Two answers from you unblock Phase 0:** Q3 (personalization on by default, measured with a holdout) and Q4 (an automatic list of sensitive categories). Both are in §10.1.

### 1.2 What ships, in order

| Phase | Shoppers see | Merchants get | Effort [I] |
|---|---|---|---|
| 0 | <ul><li>**Deals for you**: the deals band reorders the shop's real discounts around what this shopper viewed. Items that got cheaper since the shopper's visit come first.</li><li>Best sellers that really are best sellers. Today the rail ranks by review count.</li></ul> | <ul><li>A personal-mode switch on the deals band</li><li>A recommendations card in Analytics: impressions and clicks for the shop, plus the gain measured across all shops against the holdout</li><li>Owner visits and test orders excluded from all statistics, including Audience</li></ul> | ≈ 18–21 days |
| 1 | <ul><li>Personal category cards (Amazon's 2×2 cards): "Keep shopping for", "{category} picks for you" with sub-category or product tiles, and a "Deals for you" card</li><li>On product pages: "Similar items", "Shoppers who viewed this also viewed" and "Goes well with this"</li><li>"Related to items you viewed" on the home page</li><li>Complements in the cart</li><li>"Why am I seeing these?", "Not interested", and an off switch</li></ul> | <ul><li>Exclusions and sensitive categories</li><li>Per-product picks</li><li>Card headlines per category</li><li>An "explain" view per product</li><li>The Recommendations analytics page</li></ul> | ≈ 28–32 days |
| 2 | Only where the data supports them: <ul><li>"{category} under {price}" cards</li><li>"Trending this week"</li><li>Suggestions on empty pages and after checkout</li><li>Personal filter shortcuts on category pages</li><li>"Popular in your categories" and "Picked for you"</li></ul> | <ul><li>Price-band thresholds per category</li><li>The shop's most-searched terms</li></ul> | ≈ 15–20 days |
| 3 | On evidence only: <ul><li>Language-model embeddings</li><li>Stronger models for big shops</li><li>A bandit that picks the cards</li><li>Semantic search and image similarity</li></ul> | — | 2–10 days per item |

"Days" means one engineer working with coding agents, under the repo's house rules (OpenAPI component, Japa spec tests, cache tests, SDK codegen and Composer parity for every new surface).

Phases 0 to 2 add no new server, no new database, no database extension and no new dependency. They add one container: a recommendations worker built from the existing API image (§6.4).

### 1.3 Do we need a vector database? (your hypothesis)

**Short answer: no.** Your instinct about the technique is partly right. Most of the value just comes from elsewhere.

- **What the terms mean.**
  - A *vector*, or *embedding*, is a list of a few hundred numbers that a language model computes from a product's text or image. Products about similar things get similar numbers.
  - A *vector database* stores millions of these vectors and finds the nearest ones quickly.
  - Large platforms use them to search huge catalogs and to give brand-new products sensible neighbours (eBay, Zalando, Allegro, Shopify; see §2).
- **What Amazon actually does.**
  - Amazon's "customers who viewed/bought" engine is not a vector database. Amazon's engineers describe a related-items table built offline.
  - It is served "as a series of lookups": take the related items of what you viewed, combine them, "filter out items already seen or purchased", and show the rest ([Smith & Linden 2017](https://cdn.amazon.science/76/9e/7eac89c14a838746e91dde0a5e9f/two-decades-of-recommender-systems-at-amazon.pdf)).
- **What the cards in your screenshot are made of [I].** That kind of table, plus three simple ingredients:
  - which categories you engage with;
  - which items are on discount;
  - which sub-categories and price ranges a category offers.
- **Why our size makes this easy [I].** Our shops have tens to a few thousand products. Comparing one product with all the others takes milliseconds. Every product's neighbour list is computed overnight, so nothing searches vectors while a page loads.
- **The decision:**
  - Phases 0 to 2 use **no embeddings**. "Similar items" comes from each product's category, brand, attributes, price and the words in its name, plus what shoppers co-view and co-buy (§4.4, §4.5).
  - **Phase 3 adds embeddings only if the evaluation harness shows that content-based lists are the weak link** (§6.3). Even then, the vectors are an ordinary column in our existing Postgres.
  - We will **not** run a separate vector database (Qdrant, Milvus, Pinecone…). We would add the pgvector extension only for a shop above about 20,000 products, and consider a separate system only past about 100,000 products with heavy traffic **[I]**.

### 1.4 Why this design fits small Iranian shops

- **It is useful on day one.** A new shop with no visitors still gets three things: similar items from its own catalog, real best sellers, and the merchant's own picks.
  - Commercial engines need about 1,000 interactions before their personalized models switch on ([AWS Personalize](https://docs.aws.amazon.com/personalize/latest/dg/ECOMMERCE-use-cases.html)). Most of our shops will sit below that for a long time. So widgets that need no history are the core of the product **[I]**.
- **The personal widgets need only the shopper's own last few clicks.** "Deals for you" and the category cards are lookups over what this visitor viewed, carted or bought in this shop. No trained model is involved.
- **It learns one product at a time, and only from real evidence.** "People who viewed A also viewed B" appears for a pair only when at least three different visitors viewed both, and only after a statistical test (§4.4). One curious visitor, or the owner testing the shop, cannot create a relationship.
- **It is honest by default.**
  - A widget uses its personal title only when it has real evidence. Otherwise it shows the section's normal content under the normal title.
  - "Deals for you" only reorders the shop's public discounts. Nobody gets a personal price.
  - A discount counts only if the price is below the product's lowest price in the previous 30 days (§4.8).
- **It is measured honestly.** Most clicks on recommendations would have happened anyway. At Amazon, "at least 75%" of that traffic would likely have occurred without recommendations ([Sharma, Hofman & Watts, EC 2015](https://arxiv.org/abs/1510.05569)). So we judge each widget by the outcome of shoppers who see it against a 10% holdout who don't, not by its clicks (§7).
- **It is private by default.**
  - A shop never sees another shop's shoppers.
  - A guest's personal suggestions are computed on each request from the list their own browser already keeps.
  - Our visit analytics do keep a pseudonymous, 90-day record of the pages each visitor opened. It feeds only shop-wide counts such as "also viewed", and it is never used to personalize what one shopper sees (PR-3).
  - Every personal widget says why it is there, and shoppers can clear it or switch it off.
- **It is Iran-proof and light.** Nothing calls a foreign service, and the nightly work runs in one extra container on the existing host, outside the backup window.

### 1.5 What we need from you

Six questions are in §10.1. These decide what ships, and when:

- **Q3 blocks the Phase 0 rollout.** May personal mode be on by default with a 10% holdout? It would reach a random fifth of shops first, then the rest. Merchants can switch it off, and the merchant terms would mention it.
- **Q4 blocks Phase 0.** May we ship a platform list of keywords that flags sensitive categories automatically (health, intimate apparel, pregnancy and others), so those categories are never personalized?
- **Q3–Q6 are answered (2026-12-01):** personalization on by default with a per-shop settings control (D-Q3); no sensitive-category keyword list for now (D-Q4); no shop privacy-page template (D-Q5); no EU customers and no children-focused shops (D-Q6, D-Q6b). Only Q1–Q2 remain, and only if Phase 3's embedding gate opens.
- **Q1 and Q2 wait for Phase 3:** the embedding runtime and where it runs. You decide only if the evidence asks for it.

---

## 2. How the leaders do it (condensed)

### 2.1 Amazon

- **The core engine is item-to-item.** "Related" means people who buy one item "are unusually likely to buy the other". The related-items table is a batch build. Recommendations are "a series of lookups" over everything in the customer's current context and past interests: combine, filter out seen or bought items, show the rest. The design "updates immediately on new information about a person's interests" and "can be explained in an intuitive way" ([Smith & Linden 2017](https://cdn.amazon.science/76/9e/7eac89c14a838746e91dde0a5e9f/two-decades-of-recommender-systems-at-amazon.pdf); original: [Linden, Smith & York 2003](https://ieeexplore.ieee.org/document/1167344)).
  - The 2017 paper cites a Microsoft Research estimate that about 30% of Amazon.com page views came from recommendations.
  - **That share is not the gain.** The same line of research estimated, from Amazon logs, that "at least 75% of this activity would likely occur in the absence of recommendations" ([Sharma, Hofman & Watts, EC 2015](https://arxiv.org/abs/1510.05569)). A follow-up put the share that would have happened anyway at 50–80% depending on the category ([split-door criterion](https://arxiv.org/abs/1611.09414)). Our success measure is built around this (§7.2).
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
- **«پیشنهاد شگفت‌انگیز» (Incredible Offers) is a scheduled, public deals band, not a personal one** ([Digikala Mag](https://www.digikala.com/mag/incredible-offers-introduction/)). To an Iranian shopper, "deal" means a public, timed discount **[I]**. A personal deals title must therefore never suggest a personal price (§3.4, W8).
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
| "Deals for you" | Items on discount ∩ (items you viewed, their neighbours, your top categories), ranked by relevance × deal quality | W8: the deals band's personal mode (Phase 0) and a 2×2 card (Phase 1) |
| "Score the top PCs & Accessories", "Gear up to get fit" | Your top categories by recent engagement, filled with that category's sub-categories (the tiles are links into the catalog: in effect, filters) or its best products, under a themed headline | W6, with sub-category or product tiles; the merchant sets the headline per category |
| "Apparel under $25" | A top category × a price threshold, snapped to a round number. It may well be generic merchandising rather than a threshold taken from your own price level | W7 (Phase 2), with the threshold taken from the category, never from the shopper |
| Which cards appear, and in which order | A per-slot bandit, with eligibility set by business rules | Fixed by the Composer now, a bandit in Phase 3 |

### 2.7 Lessons that transfer

1. **The backbone is a related-items table plus lookups at request time** (Amazon). We precompute one per shop.
2. **Co-views give substitutes, co-purchases give complements** (Amazon; [McAuley et al. 2015](https://arxiv.org/abs/1506.08839); Allegro). Two different widgets, two different titles.
3. **Measure co-occurrence against chance and remove noise** (Amazon, Alibaba). §4.4 uses a test that stays reliable at tiny counts, and counts support in distinct visitors.
4. **Catalog content carries the cold start.** Google's "Similar items" needs no events. Alibaba uses attributes for cold items. Shopify's text strategy is English-only. We start with Persian-aware word matching on our own catalog (§4.5).
5. **Every vendor has data floors and explicit fallback chains.** Ours are in §3 and §4.1.
6. **Choosing items for a widget and choosing widgets for a page are separate problems** (Amazon, Netflix). The Composer fixes the slots, and the engine fills them.
7. **Business rules and diversity live outside the scorer** (Zalando's policy layer; Amazon filters seen and bought items). See §4.9.
8. **Simple, tuned methods are hard to beat** ([Dacrema et al. 2019](https://arxiv.org/abs/1907.06902); [Ludewig et al. 2021](https://arxiv.org/abs/1910.12781); Alibaba's item-CF baseline). Data quality, filters and evaluation come before model sophistication.
9. **Multi-tenant platforms pick a strategy per segment and adapt per merchant** (Shopify). We will not pool behaviour across shops (§6.11).
10. **Every widget states its reason** (Amazon, Netflix, Digikala's labels). Titles name the source.
11. **Measure what recommendations cause, not what they touch.** Most recommendation clicks would happen anyway (§2.1), and Amazon prefers down-session value to clicks. Our decision metric is the outcome of eligible shoppers against a holdout. Clicks and attributed orders are diagnostics (§7.2).

**What we do not copy:** two-tower models, GNNs, generative recommenders ([HSTU](https://arxiv.org/abs/2402.17152), [Shopify's generative discovery](https://shopify.engineering/generative-discovery)), streaming stacks (Kafka/Flink) and hosted APIs. The reasons, and when we would revisit, are in §4.12.

---

## 3. Widget catalogue

### 3.1 The owner's ask, covered

Every part of the request maps to a widget with a defined algorithm, data source, phase and fallback.

| You asked for | Widgets | Algorithm | Data it reads | Phase | When it lacks data |
|---|---|---|---|---|---|
| "Deals for you" | W8: the deals band's personal mode, and a 2×2 card | Items that got cheaper since the shopper viewed them come first. Then deals in the shopper's categories and neighbour items, ranked by honest deal quality. The personal title needs at least 4 relevant items (§4.8) | The browser's history list or the member's history, cart, wishlist, alerts; live deals and sale prices; price history | 0 (band), 1 (card) | The band's normal content and title; hidden when the shop has no discount |
| Suggestions from what they looked at | W5 Keep shopping for; W9 Related to items you viewed; W4 Recently viewed (exists); W11 Picked for you | Seeds → neighbour lists → recency-weighted merge (§4.8) | Seeds; nightly neighbour lists | 1 (W5, W9), 2 (W11, on evidence) | Next card type; best sellers under their own title; hide |
| Relationships between products | W1 Similar; W2 Also viewed; W3 Goes well with / Frequently bought together; W12 Complete your cart; W13 For your next order | Co-occurrence with a distinct-visitor gate and a significance test, blended with catalog similarity; substitutes and complements kept apart (§4.4–§4.6) | Product views (`analytics_events.product_id`), carts, orders, catalog fields, merchant picks | 1 (W13: 2) | Same category by popularity; hide |
| Filters and affinities based on that | W6 picks with sub-category tiles; W19 shortcuts on category pages; W7 {category} under {price}; W10 Popular in your categories | Smoothed category and brand affinity behind a raw-evidence gate (§4.7). Thresholds come from the category, never from the shopper | Seeds, recent searches, the category tree, product counts and popularity | 1 (W6), 2 (W7, W19, W10) | Today's offer cards; the normal chip bar |
| (needed for all of the above) honest popularity | W15 Best sellers; W16 Trending | Units sold per distinct buyer; distinct-visitor trends (§4.3) | Orders, product views | 0 (W16: 2) | "Most viewed" under its own title |

### 3.2 Data tiers, in short

Each shop is placed in a tier every night (§4.1). The tier decides which algorithm a widget uses. Per-product and per-pair gates matter more than the tier.

| Tier | Shop's last 90 days [I] | Meaning |
|---|---|---|
| **T0 Cold** | < 1,000 product views, or < 30 sellable products | Catalog content, merchant picks and popularity. Personal widgets still work from the visitor's own history. |
| **T1 Warm** | 1,000–10,000 product views | Behavioural pairs wherever they pass the gate (§4.4) |
| **T2 Active** | 10,000–250,000 product views (about Google's floor for its learned models) | Phase 3 models (EASE, session kNN) become candidates |
| **T3 Large** | > 250,000 product views, or > 20,000 sellable products | Per-shop tuning; a vector index only if content lists outgrow the nightly budget |

### 3.3 Overview

"Public" widgets render inside the cached page shell. "Personal" widgets render as client islands over a public fallback (§6.8). Phases 0 and 1 ship nine widgets: W8 and W15, then W1, W2, W3, W5, W6, W9 and W12.

| ID | Widget | Pages | Kind | Phase | Surface |
|---|---|---|---|---|---|
| W1 | Similar items | Product | Public | 1 (embeddings: 3, on evidence) | `pdp_related` (`source: auto`), ids in the product payload |
| W2 | Shoppers who viewed this also viewed | Product | Public | 1 | `pdp_related` (`source: also_viewed`) |
| W3 | Goes well with this / Frequently bought together | Product | Public | 1 | new `pdp_bought_together` |
| W4 | Recently viewed | Home, product, cart, empty states | Personal | exists; joins the batched request in 0 | `recently_viewed`, `pdp_recently_viewed` |
| W5 | Keep shopping for {category} (card) | Home | Personal | 1 | `offer_grids` with `personalize` on |
| W6 | {category} picks for you (card) | Home | Personal | 1 | `offer_grids` with `personalize` on |
| W7 | {category} under {price} (card) | Home | Personal | 2 | `offer_grids` with `price_band` on |
| W8 | **Deals for you** | Home | Personal | 0 (band), 1 (card) | `deals_rail` with `personalize` on; the deals card in `offer_grids` |
| W9 | Related to items you viewed | Home (product page later) | Personal | 1 | new `for_you_rail` (`source: browsing`) |
| W10 | Popular in your categories | Home | Personal | 2, on evidence | `for_you_rail` (`source: trending_categories`) |
| W11 | Picked for you | Home | Personal | 2, on evidence | `for_you_rail` (`source: picked`) |
| W12 | Complete your cart (upgraded) | Cart | Personal (live page) | 1 | fixed cart UI |
| W13 | For your next order | Checkout success | Personal (live page) | 2 | fixed UI |
| W14 | Empty-state and no-results suggestions | Empty cart, search, 404, empty lists | Mixed | 2 (best sellers improve in 0) | fixed UI |
| W15 | Best sellers, now from real sales | Home, category, search landing | Public | 0 | `best_sellers`, `cat_ranked`, `category_rail` |
| W16 | Trending this week | Home, category | Public | 2 | `best_sellers` (`rank: trending`), `category_rail` sort |
| W17 | New arrivals | Home, category | Public | exists | `newest_rail`, `cat_newest` |
| W18 | Buy it again | Account, home (members) | Personal | 3 | account page |
| W19 | Your shortcuts in this category | Category listing | Personal | 2 | the listing's chip bar (fixed UI) |

### 3.4 Widget specifications

For each widget below:

- **Fallback** is the chain the engine walks until it has enough sellable items (§4.9). A fallback always shows its *own* honest title, never the personal one.
- Titles are given in Persian and English. Existing strings are reused where they exist (`apps/web/messages/bazaar/*/home.json`).
- A product name inside a Persian sentence is wrapped in `<bdi>`.

**W1 Similar items**: «کالاهای مشابه» / "Similar items"
- **Placement:** the first rail in the product page's `rails` zone. On an out-of-stock product it should sit higher, which is a template change in Phase 1 **[I]**.
- **Data:** the product's content list (§4.5) and, from T1 up, its co-views. The ids arrive in the product detail payload, as `related_product_ids` does today (§6.7).
- **Algorithm by tier:**
  - T0: merchant "similar picks" first, then the content list (§4.5).
  - T1–T3: the per-product hybrid of gated co-view and content (§4.6).
  - Phase 3 may add EASE or embeddings where the harness shows a gain.
- **Fallback:** merchant picks → hybrid → content → same leaf category by popularity → parent category by popularity → hide (fewer than 4 items).
- **Cache:** public, inside the cached product detail, tagged `t:{slug}:product:{id}` and `t:{slug}:recs:{id}`.

**W2 Shoppers who viewed this also viewed**: «کسانی که این کالا را دیدند، این‌ها را هم دیدند» / "Shoppers who viewed this also viewed"
- **Placement:** product `rails`, below W1 and W3. Alternatively a shop can switch `pdp_related` to this source.
- **Data:** gated co-view lists only.
- **Algorithm by tier:**
  - T0: hidden.
  - T1+: gated co-view lists, ranked by the shrunk cosine score (§4.4).
- **Fallback:** with fewer than 4 gated neighbours, the section hides when W1 is on the same page (the usual case), and otherwise shows W1's list under W1's title. Content-based data never appears under the "also viewed" title.
- **Cache:** public.

**W3 Goes well with this / Frequently bought together**: «مناسب برای استفاده با این کالا» / "Goes well with this". The title becomes «معمولاً با هم خریده می‌شوند» / "Frequently bought together" only when at least 2 of the items come from co-purchases with at least 2 distinct buyers each.
- **Placement:** product `rails`, after W1. The buy box is locked in the Composer, so a compact "goes with" row inside it would be a later template change.
- **Data:** the merchant's cross-sells, co-purchases and co-carts.
- **Algorithm:**
  1. Merchant cross-sells, in their drag-and-drop order.
  2. Gated co-purchase pairs.
  3. Gated co-cart pairs.

  A candidate that looks like an alternative to the anchor (high content similarity, §4.5) is dropped unless the merchant picked it. The same-leaf-category rule is only a tie-break: coarse category trees file a phone and its case under one leaf.
- **Fallback:** hide. Baymard found that padding with weak suggestions makes users distrust all suggestions ([Baymard](https://baymard.com/blog/product-recommendations-cart)).
- **Cache:** public.

**W4 Recently viewed**: «بازدیدهای اخیر شما» / "Recently viewed" (existing).
- Already shipped: members' history is stored on the server and guests' history in the browser.
- **Phase 0:** on a page with personal sections, its cards come back in the same batched request (§6.8). That replaces its separate `?ids=` lookup and puts it inside the page-level dedupe: other personal widgets skip what W4 shows, except W8's price-drop hits.
- Phase 1 adds "remove", "not interested" and the shopper's pause switch (§8.2).

**W5 Keep shopping for {category}**: «ادامهٔ خرید در {category}» / "Keep shopping for {category}"
- **Placement:** the first personal offer card on the home page.
- **Data:** the visitor's views in the last 14 days, and their purchases. Members' purchases come from their orders; a guest's come from a list their browser keeps on the device (§4.9).
- **Algorithm (§4.8, cards):** the visitor's top category with at least 2 distinct viewed products that were not bought. Tiles are those products, newest first, topped up with their neighbours.
- **Fallback:** the slot takes the next card type.
- **Cache:** personal island.

**W6 {category} picks for you**: default «منتخب {category} برای شما» / "{category} picks for you", with the subtitle «بر اساس بازدیدهای شما» / "Based on your views".
- **Placement:** Amazon's quad cards. We reuse the existing 2×2 offer card (`OfferGrids` in `apps/web/src/templates/bazaar/home/sections.tsx`), which today shows the shop's first top-level categories in tree order (`planCategorySections` in `apps/web/src/templates/bazaar/lib/home.ts`).
- **Headline:** the merchant can set one per category in the category editor (e.g. «آماده برای ورزش» / "Gear up to get fit").
- **Data:** category affinity (§4.7) from the visitor's views, carts, wishlist, alerts and recent searches; the shop's category tree, product counts and popularity.
- **Algorithm (§4.8, cards).** Categories are ranked by smoothed affinity behind a raw-evidence gate. Each card's tiles are one of two kinds:
  - **Sub-category tiles**, like Amazon's "Score the top PCs & Accessories". They are used when the category has at least 4 child categories, each with its own listing of 8 or more sellable products, so all 4 tiles are real sub-categories.
    - The tiles are the 4 children the visitor engaged with most, then the shop's most popular.
    - Each tile shows a product photo chosen as the category tiles already choose one (`pickCategoryImage`), and links to the child category.
    - These tiles work as filters into the catalog, built from what the shopper looked at.
  - **Product tiles** otherwise: the category's best 4 products by `0.6 · rank(pop) + 0.4 · user relevance`, on-sale first, as today's offer cards already do.
- **The card's link** goes to the category page. Today a category listing shows only products linked to that category directly, not its children's (`apps/web/AGENTS.md`, "Known API gaps"). Until that gap closes, a card or tile may only use a category whose own listing holds at least 8 sellable products. "See all" then never lands on a near-empty page **[I]**.
- **Fallback:** today's offer cards, with their existing titles «برترین‌های {category}» / "Top in {category}" and «تخفیف‌های {category}» / "Deals in {category}".
- **Cache:** personal island; the fallback is in the shell.

**W7 {category} under {price}** (Phase 2): «{category} زیر {price}» / "{category} under {price}". The price is formatted by the shop's currency settings («تومان» / "Toman").
- **Placement:** a personal offer card.
- **Data:**
  - Category affinity decides which category gets the card.
  - The category's own price distribution sets the threshold.
- **Algorithm (§4.8):**
  - Personalization picks the category, nothing else.
  - The threshold is the merchant's value for that category. Otherwise it is the category's median price, rounded up.
  - The visitor's own price level is never used. "Clothing under 500,000 toman, because you browse cheap items" reads as a judgment, and it would make price level a profiling signal.
  - Every tile really is priced at or below the threshold.
- **Fallback:** the slot becomes a W6 card.

**W8 Deals for you**: «تخفیف‌هایی که شاید بپسندید» / "Deals you might like", with the subtitle «بر اساس بازدیدهای شما در همین فروشگاه» / "Based on your views in this shop". Items that got cheaper since the shopper viewed them carry the badge «ارزان‌تر از زمان بازدید شما» / "Cheaper than when you viewed it".
- **Why not «تخفیف‌های مخصوص شما».** It reads as "discounts exclusively for you", a promise of a personal price that we never give (PR-10, D12). A test keeps such phrases out of every personal widget (§8.2).
- **Placement:**
  - **Phase 0: the personal mode of the existing deals band** (`deals_rail`, which sits near the top of the default home composition in `packages/composer/src/templates/bazaar/home.ts`). A separate section would show the same deals twice to every new visitor, every holdout visitor and every visitor below the data threshold.
  - **Phase 1:** also a 2×2 "Deals for you" card among the personal offer cards (Amazon's exact card). The card appears only when the deals band on that page is not already personal for this visitor, so a page has at most one personal deals surface.
- **Data:**
  - The visitor's seeds: views with their timestamps, cart, wishlist and alerts.
  - The shop's live public discounts: curated deals and sale prices (`deal_storefront_service.ts`; `LIVE_DEAL_SQL` and `ON_SALE_SQL` in `catalog_sql.ts`).
  - Price history (§5.2), for the price-drop and 30-day checks.
- **Pool:**
  - The band re-ranks its own pool. That is the merchant's curated deals when the band is curated, and otherwise the shop's on-sale products, the same choice `GET /storefront/deals` already makes. A merchant's campaign is never diluted.
  - The 2×2 card may draw from all live discounts.
- **Algorithm (§4.8):**
  - Phase 0, in this order:
    1. Price-drop hits.
    2. Deals in categories where the shopper shows real evidence of interest.
    3. The rest of the pool, by honest deal quality.
  - Phase 1 adds neighbour relevance.
  - Phase 2 adds a randomized exploration slot.
- **Fallback:** the band's normal content under its normal title, exactly as today: the merchant's order, titled «پیشنهادهای ویژه» / "Special offers". The band hides when the shop has no live discount, as it does today. The personal title appears only when at least 4 items have real relevance (§4.8).
- **Cache:** the band's shell content stays public (tag `deals`). The personal order arrives through the island.

**W9 Related to items you viewed**: «مرتبط با بازدیدهای شما» / "Related to items you viewed".
- **Single-seed variant:** «چون «{product}» را دیدید» / "Because you viewed “{product}”".
- The title is deliberately unlike W4's «بازدیدهای اخیر شما», which often sits on the same page.
- **Placement:** home only at first. It joins the product page once the extra request it costs there has been measured (§6.8).
- **Data:** the last 5 products viewed, and their neighbour lists.
- **Algorithm by tier:**
  - T0: union of the seeds' content neighbours, weighted by recency (§4.8).
  - T1+: union of the seeds' hybrid neighbours.
  - Phase 3: session kNN (STAN) for T2 and up.
- **Fallback:** real best sellers under their own title → hide.

**W10 Popular in your categories** (Phase 2, on evidence): «پرطرفدارهای {category}» / "Popular in {category}"
- **Signal:** the visitor's top 2 categories × the shop's trending lists.
- **Algorithm:** the per-category lists for the visitor's top affinity categories, merged (§4.8). T0 uses decayed popularity per category; T1+ the trend score (§4.3).
- **Gate:** ships only if the harness shows a gain over W6 and W9 on the next-7-days task (§7.1).
- **Fallback:** shop-wide W16, then W15.

**W11 Picked for you** (Phase 2, on evidence): «پیشنهاد برای شما» / "Picked for you", with the subtitle «بر اساس بازدیدها و خریدهای شما در همین فروشگاه» / "Based on what you viewed and bought in this shop".
- **Placement:** home, lower down. The list is capped at 24 items, never an endless feed (§8.1).
- **Signal:** the full profile. It needs at least 3 distinct products with real evidence.
- **Algorithm:** a calibrated merge of several sources (§4.8).
- **Gate and fallback:** the same harness gate as W10; W15 → hide.

**W12 Complete your cart**: the existing title «سبدتان را کامل کنید» / "Complete your cart" (`apps/web/messages/bazaar/*/cart.json`) stays; it already reads as complements.
- **Placement:** below the checkout button, never inside checkout ([Baymard](https://baymard.com/blog/product-recommendations-cart); [Clerk](https://help.clerk.io/platform/recommendations/best-practices/)).
- **Data:** the cart's lines, merchant cross-sells, co-purchases and co-carts.
- **Algorithm:** §4.8, cart. It upgrades today's "complete your cart", which merges the curated related lists of up to 3 cart products (`rankRelated` in `apps/web/src/lib/cart.ts`).
  - T0: merchant cross-sells only.
  - T1+: plus gated co-purchase and co-cart pairs.
- **Rendering:** on the server; the cart page is already live.
  - Its images load lazily and at low priority.
  - Today the cart's mobile LCP element is a suggestion-rail image, and it has regressed to 2,496 ms (`apps/web/docs/performance.md` §11.3). The first cart line must become the LCP element.
- **Fallback:** hide. The existing "popular" rail stays, now fed by real best sellers.

**W13 For your next order** (Phase 2): «برای سفارش بعدی» / "For your next order"
- **Placement:** the checkout success page, below the order summary ([Baymard](https://baymard.com/blog/order-confirmation-page)).
- **Algorithm:** complements of the purchased items (merchant picks → co-purchase → co-cart), excluding what was just bought.
- **Guests:** the success page cannot read a guest's order today (`apps/web/AGENTS.md`, "Known API gaps"), so guests get W9 from their browser history instead.
- **Fallback:** W15.

**W14 Empty states** (Phase 2; the best-seller rails improve in Phase 0)
- **Empty cart:** «سبد خرید شما خالی است» / "Your cart is empty". Shows recently viewed → saved for later → best sellers.
- **No search results:** ours is already not a dead end (`apps/web/src/templates/bazaar/catalog/no-results.tsx`): it shows search tips, category chips and a «پرفروش‌ترین‌ها» / "Best sellers" rail. 68% of sites leave this page a dead end ([Baymard](https://baymard.com/blog/no-results-page)). We add:
  - the browser's recently viewed list;
  - real best sellers in the existing rail (already in Phase 0, through the sort fix);
  - the shop's most searched terms as suggestion chips, from `search_terms_daily`. Only terms with at least 5 searches in 30 days that return results are shown, so one person's rare query is never shown to others **[I]**.
- **404:** «صفحه‌ای که دنبالش بودید پیدا نشد» / "We couldn’t find that page". Shows top categories + best sellers (public, cached).
- **Empty wishlist or empty history:** best sellers, then new arrivals.

**W15 Best sellers**: «پرفروش‌ترین کالاها» / "Best sellers" (existing).
- **Today's problem:**
  - Every "best seller" surface sorts by review count. In `applyStorefrontSort` (`apps/api/app/services/catalog/product_listing.ts`), the `popularity` sort is `ORDER BY products.review_count DESC`.
  - Yet the bazaar labels that sort «پرفروش‌ترین» / "Best selling" (`apps/web/messages/bazaar/*/catalog.json`).
  - About twenty call sites use it as "best sellers": home, mega menu, search, cart, the product-page fallback, no-results.
- **Phase 0:** `popularity` finally means units sold, counted per distinct buyer and from real orders only (§4.3).
- **Honest title.** The rail says "Best sellers" only when the shop had at least 20 qualifying orders in 90 days and at least 4 listed items have 2 or more distinct buyers.
  - Otherwise it ranks by engagement and is titled «پربازدیدترین کالاها» / "Most viewed". The API reports which basis it used.
  - Below that, new arrivals.

**W16 Trending this week** (Phase 2): «پرطرفدارهای این هفته» / "Trending this week"
- **Algorithm:** the trend score (§4.3). An item needs at least 3 distinct visitors in the short window, so one shopper's cart cannot make it "trending".
- **Fallback:** W15.

**W17 New arrivals**: «تازه‌ترین کالاها» / "New arrivals" (existing). Unchanged.

**W18 Buy it again** (Phase 3): «خرید دوباره» / "Buy it again". Members only, for products in categories the merchant marks as consumable, timed by each category's usual repurchase interval.

**W19 Your shortcuts in this category** (Phase 2): the label «بر اساس بازدیدهای شما» / "Based on your views", followed by chips.
- **Placement:** the start of a category listing's chip bar, as a client island. Tapping a chip applies an existing filter (a child category or a brand), so no new filter logic is needed.
- **Data:** the visitor's affinity for this category's children and brands (§4.7).
- **Algorithm:**
  - Up to 2 child categories and 2 brands where the visitor viewed at least 2 distinct products, ranked by affinity.
  - A chip appears only when its filtered listing holds at least 4 sellable products.
  - Price chips are never personalized.
- **Fallback:** none. The normal chip bar stays.
- **Why:** this is the "filters based on what they looked at" from the request, on the page where filters live. On the home page, W6's sub-category tiles do the same job.

### 3.5 Where widgets sit on a page (recommended defaults) [I]

- **Home**, in the existing order of the default composition:
  1. Hero, promo strip and shortcuts.
  2. The deals band: **Deals for you** (W8) for eligible visitors, the merchant's band for everyone else.
  3. Promo tiles.
  4. **Personal offer cards** (W5, W6 and the deals card; W7 in Phase 2), in today's `offer_grids` slot.
  5. The merchant's own sections, best sellers (W15) and category rails.
  6. **Related to items you viewed** (W9). It is a new section, not in the default composition until its holdout read is positive (§6.9).
  7. New arrivals, recently viewed (W4) and the trust strip.

  Clerk puts visitor recommendations right below the hero ([Clerk](https://help.clerk.io/platform/recommendations/best-practices/)), and NN/g puts individual rows above generic promotions ([NN/g](https://www.nngroup.com/articles/recommendation-guidelines)). The deals band already sits that high, which is why the "no-flash" step ships in Phase 0 (§6.8): a returning visitor sees a same-size placeholder there, not the merchant's band swapped for a personal one.
- **Product page:**
  1. Buy box and details.
  2. Similar (W1).
  3. Goes with (W3).
  4. Also viewed (W2).
  5. More from this brand (existing).
  6. Recently viewed (W4).

  Clerk puts the best alternatives first and cross-sells after them (same source). Baymard asks for alternatives and accessories to be kept apart and labelled clearly ([Baymard](https://baymard.com/blog/product-page-suggestions)).
- **Cart:**
  1. Lines.
  2. Totals and checkout button.
  3. Complete your cart (W12).
  4. Recently viewed.
  5. Best sellers.
- **Category listing (Phase 2):** W19's chips at the start of the chip bar.
- **Checkout:** no recommendations at all.

---

## 4. Algorithms

### 4.1 Tiers, gates and minimum data

A nightly job computes each shop's counts and tier into `rec_shop_state` (§5.2). Gates work at four levels:

| Level | Gate [I] | Effect when the gate fails |
|---|---|---|
| Shop (tier) | §3.2 | Picks the default algorithm family per widget |
| Pair (i, j) | At least 3 distinct visitors who viewed or carted both (2 distinct buyers for co-purchases), a positive association, and a log-likelihood ratio of at least τ = 10.83 (§4.4) | The pair does not exist as a behavioural neighbour. An item seen by fewer than 3 distinct visitors therefore has no behavioural neighbours at all |
| Item list | At least 4 gated neighbours for a behavioural-only widget (W2) | W2 hides, or shows W1's list under W1's title (§3.4) |
| Visitor | Widget-specific (table below) | The personal widget keeps its public fallback |

**Every threshold counts raw, distinct things:** distinct products, visitors or buyers. Decayed weights only rank. Two views from a week ago weigh 1.0 together, and they must still pass a "two products" rule.

Minimum data per personal widget (seeds are the visitor's events, §4.7):

| Widget | Needs [I] |
|---|---|
| W8 Deals for you | At least 2 distinct products viewed, or one cart, wishlist or alert, in 30 days. **And** at least 4 items in the pool with real relevance (§4.8) |
| W5 Keep shopping for | At least 2 distinct viewed products, not bought, in one card-level category within 14 days |
| W6 Category picks | Real evidence in the category: at least 2 distinct products viewed, or one cart, wishlist or alert, within 30 days. At least 8 sellable products in the category's own listing |
| W7 Price band (Phase 2) | W6's evidence, a price spread (p90/p10) ≥ 2.5 in the category, and at least 6 sellable products at or under the threshold |
| W9 Related to your views | At least 1 recent view whose neighbours yield at least 6 items |
| W10 Popular in yours (Phase 2) | One category with real evidence and at least 6 items in its trending or popular list |
| W11 Picked for you (Phase 2) | At least 3 distinct products with real evidence, and at least 8 items after filters |
| W19 Shortcuts (Phase 2) | At least 2 distinct products viewed in a child category or brand of the listing's category |

From Phase 1, a recent search counts as one viewed product in a category when at least half of its top 20 results sit in that category (§4.7).

The rule "at least 2 products before inferring an interest" follows NN/g: users don't want a curiosity click to haunt them, and deliberate actions should count for more ([NN/g](https://nngroup.com/articles/recommendation-expectations)).

### 4.2 Signals, weights and time decay

| Signal | Where it lives | Weight w [I] | Half-life H [I] | Used for |
|---|---|---|---|---|
| Product view | <ul><li>Members: `recently_viewed_products`, newest 50, one row per product with `viewed_at`</li><li>Guests: the browser list, 30 entries, one per product, each `{id, at}`</li><li>Everyone: `analytics_events.product_id`, from Phase 0</li></ul> | 1 | 7 days | Profile, co-view, popularity |
| Add to cart | `cart_items`. The island sends the cart's product ids from its own cache | 3 | 14 days | Profile, co-cart, popularity |
| Wishlist add | `wishlist_items` | 3 | 30 days | Profile |
| "Notify me" (price drop / back in stock) | `product_alerts` | 3 | 30 days | Profile; a W8 seed |
| Purchase | <ul><li>`orders` + `order_line_items`: statuses `on_hold`, `processing` and `completed`, never staff orders (§4.3)</li><li>For guests, a list of their own purchases on the device</li></ul> | 5 | 60 days | Complements, affinity. **Excluded** from W8 and from substitute widgets for 60 days |
| Recent search (Phase 1) | On the device (`raayti:recent-searches`, the last 8), sent as seeds | 1 per mapped category | 7 days | Category affinity only |
| View reached through a recommendation click | `analytics_events` joined to a click in `rec_events`: same session, same product, within 10 minutes | × 0.25 | — | Co-view baskets; never a harness target (§4.4, §7.1) |
| Staff device, staff order | Flagged at collection (§5.4) | Excluded | — | — |
| "Not interested" | New: on the device for guests, in the account for members | Hard exclude | — | Filters |

Revision 1 had a "repeat view" weight. It is gone: both history lists keep one entry per product (`pushRecent` in `apps/web/src/lib/recently-viewed.ts`; the unique `(customer_id, product_id)` key on `recently_viewed_products`), so a repeat view is never visible.

Each event e contributes:

```
w_e = w(type_e) · 2^(−age_e / H(type_e))
```

Deliberate actions outweigh views. Nosto weights carts most in its personalized logic ([Nosto](https://help.nosto.com/en/articles/586470-recommendations-glossary)), and Digikala uses a fixed weight per signal type ([TechRasa](https://techrasa.com/fa/%D8%A7%D9%84%DA%AF%D9%88%D8%B1%DB%8C%D8%AA%D9%85%E2%80%8C%D9%87%D8%A7%DB%8C-%D9%87%D9%88%D8%B4%D9%85%D9%86%D8%AF-%D8%AF%DB%8C%D8%AC%DB%8C-%DA%A9%D8%A7%D9%84%D8%A7%D8%9B-%D8%A7%D8%B3%D8%AA%D8%B1%D8%A7/)).

### 4.3 Popularity, best sellers and trending

Time-aware popularity beat all-time "most popular" by 70% or more on offline accuracy, measured on the MovieLens dataset ([Ji et al., SIGIR 2020](https://arxiv.org/abs/2005.13829)). We expect the direction, not the size, to carry over to shops **[I]**. Adobe's "trending" compares a 24-hour window with a 72-hour one ([Adobe](https://experienceleague.adobe.com/en/docs/commerce-merchant-services/product-recommendations/getting-started/behavioral-data)).

```
pop(i)    = Σ_e w(type_e) · 2^(−age_e / 7 days)           views, cart adds, purchases; last 90 days; staff traffic excluded
sold(i)   = Σ_orders min(qty, 3) · 2^(−age / 30 days)     last 90 days; statuses on_hold, processing, completed; no staff orders;
            0 unless buyers(i) ≥ 2                          (an item one person bought ranks by pop instead)
buyers(i) = distinct buyers in 90 days                    the customer id, else the order's normalized phone number
trend(i)  = (c_s(i) + α) / (c_l(i) · T_s/T_l + α) · ln(1 + c_s(i))      require ≥ 3 distinct visitors in the short window
            c_s, c_l = weighted events in the short and long windows
            T0–T1: 3 days vs 28 days;  T2+: 24 hours vs 7 days;  α = 3
rate(i)   = (k + m · p0) / (n + m)                        CTR or conversion with a Beta prior; m = 20, p0 = the widget's mean
```

- **Which orders count.**
  - Cash-on-delivery and bank-transfer orders move to `on_hold` at checkout (`apps/api/app/controllers/checkout/submit_controller.ts`). Online payments stay `pending` until the payment provider confirms them, and many never do.
  - So `on_hold`, `processing` and `completed` count. `pending`, `draft`, `cancelled`, `refunded` and `failed` do not.
  - Orders placed from a staff device never count (§5.4).
- **Views come from product ids, from Phase 0** (§5.3). Revision 1 planned to join the `analytics_daily` page rollup to products by slug. That loses every product without a slug and every all-digit slug, because both reach the ingest as `/product/<digits>` and `normalizePath` turns digits into `:id` (`apps/api/app/services/audience/visit_ingest.ts`).
- **The `popularity` sort keeps its key and its shopper label, and finally means it** (decision D11).
  - The bazaar already labels it «پرفروش‌ترین» / "Best selling".
  - It now reads `product_stats.popularity_rank`: the nightly order of `sold(i)`, then `pop(i)`, then review count.
  - When the shop is below the "Best sellers" bar (W15), the rank uses `pop(i)` alone. The API says which basis it used (`ranked_by: sales | engagement`), so a rail can title itself honestly.
  - Every surface and every stored Composer setting that says `popularity` improves with no data migration.
- **Ranks change once a night, never in between.**
  - Infinite scroll continues a cached, server-rendered first page through `/api/products` (`useInfiniteProducts`). If ranks moved between page 1 and page 2, items would repeat or vanish.
  - So `popularity_rank` is frozen once a night, and the same value goes to Meilisearch, so search and listing orders agree.
  - The listing query already ends with `id` as the final tie-break (`apps/api/app/controllers/catalog/products_controller.ts`).
  - Best sellers move slowly, so nightly is fresh enough for rails too. They need no special cache life: the catalog cache profile already revalidates every 300 s (`apps/web/next.config.ts`).
  - Only the trend score (Phase 2) is refreshed hourly, for T2+ shops. That is why `trending` is offered on rails, never as a sort on paginated listings.
- **The default template's label changes too.** It calls the same sort «پربازدیدترین نظرها» / "Most reviewed" today (`apps/web/messages/{fa,en}.json`). It becomes «پرفروش‌ترین» / "Best selling", so both templates say what the sort does.
- **New rail order:**
  - `trending` (Phase 2, rails only), ordered by `trend(i)` with ties broken by `pop(i)`.
  - Revision 1's `most_reviewed` is dropped: once both templates say "Best selling", nothing uses it. It is one line to add if a merchant asks.
- **Search ranking.**
  - Meilisearch's tie-break moves from `review_count` to `popularity_rank`, pushed as a partial update only for products whose rank changed.
  - Changing `rankingRules` (`apps/api/app/services/search/meili_engine.ts`) re-indexes every shop's index once, so it ships as a planned one-off, rehearsed on a copy.
  - **Status: deferred (not built yet).** Phase 0 shipped `popularity_rank` for listings and rails only. The nightly run does not push ranks to Meilisearch, and the ranking rules still break ties by `review_count` ("most reviewed"), so a search with no `sort` can order equal-relevance items differently from the best-seller listing. It ships together with the planned one-off reindex: a `popularity_rank` document field, the rule change, then partial updates from `computeShopStats` for the ids whose rank moved.

### 4.4 Item-to-item co-occurrence

**Baskets.** Staff sessions and staff orders are removed first, together with the other noise filters in §5.4.

| Relation | Basket | Window [I] | Basket half-life [I] |
|---|---|---|---|
| `co_view` | One visit (the 30-minute session our ingest already builds) with ≥ 2 distinct product views: the first 20 distinct products, in time order. A view reached through a recommendation click weighs 0.25 | 90 days (the raw retention) | 30 days |
| `co_cart` | One cart with ≥ 2 distinct products, including abandoned carts | 180 days | 60 days |
| `co_buy` | One order (`on_hold`, `processing` or `completed`; not a staff order) with ≥ 2 distinct products. A buyer's orders within 30 days merge into one basket | 365 days | 180 days |

**Counts.** With ω_b = 2^(−age_b / H), the decayed totals are:

- n_i = Σ ω_b over baskets containing i;
- n_ij = Σ ω_b over baskets containing both i and j;
- n = Σ ω_b over all baskets.

**Support** is counted in people, not baskets:

- v_ij is the number of distinct visitors (`co_view`), distinct cart owners (`co_cart`) or distinct buyers (`co_buy`) behind the baskets that contain both items.

**Gate: distinct support, then Dunning's log-likelihood ratio (G²).**

```
k11 = n_ij           k12 = n_i − n_ij
k21 = n_j − n_ij     k22 = n − n_i − n_j + n_ij
G²  = 2 · Σ_cells k · ln( k · n / (row_total · column_total) )          with 0 · ln 0 = 0

keep (i, j) when  v_ij ≥ v_min  and  n_ij > n_i · n_j / n  and  G² ≥ τ
v_min = 3 distinct visitors (co_view) or cart owners (co_cart), 2 distinct buyers (co_buy)
τ     = 10.83 (p ≈ 0.001, one degree of freedom)
```

Because v_ij can never exceed either item's own count of visitors, an item seen by fewer than 3 distinct visitors cannot have behavioural neighbours.

**Why the support rule does the work at small counts [computed].**

- Revision 1 counted support in baskets, with τ = 6.63. Take one visitor who opens the same two rare products in two separate visits, in a shop with 2,000 visits (n_i = n_j = n_ij = 2). That gives G² = 31.6, almost five times the old threshold.
- In a shop with 300 visits, n_i = n_j = 3 with two shared visits gives G² = 16.4.
- So at the small end the test filters nothing; only the support rule can. Counting distinct visitors means one person, including the owner testing the shop, can never create a pair.
- The higher τ removes weak pairs among mid-popular items. With n = 2,000, n_i = n_j = 30 and n_ij = 3, G² = 6.7: that pair passed before and now fails.
- A shop tests thousands of candidate pairs, so a few false pairs per thousand tested remain. The planted-structure tests (§7.1) measure the false-pair rate on control pairs. If it exceeds 1%, τ rises with the number of pairs tested **[I]**.

**Rank surviving neighbours by shrunk cosine**, and keep the top K = 30 per item per relation:

```
cf(i, j) = n_ij / sqrt(n_i · n_j) · n_ij / (n_ij + h)        h = 5 to start
```

**Why this combination:**

- **It is Amazon's principle in a form that works at small counts.** Amazon compares observed co-occurrence with what chance predicts. The G² form of that comparison was designed for small, rare counts, where chi-square approximations mislead ([Dunning 1993](https://aclanthology.org/J93-1003/)).
- **It is proven in practice.** It is how Apache Mahout picks co-occurrence "indicators" for recommendations ([Mahout docs, mirror](https://apache.googlesource.com/mahout/+/master/docs/latest/tutorials/map-reduce/recommender/intro-cooccurrence-spark.md)).
- **The second step orders by strength.** Shrunk cosine orders the significant pairs by effect size without letting one coincidence win **[I]**.
- **Alternatives are tested, not adopted.** Amazon's z-score `(N − E)/√E` with heavy-buyer correction runs as an alternative scorer in the harness (§7.1). It is adopted only if it wins.
- **A caveat we accept [I].** G² is computed on time-decayed counts, which are not whole numbers. So it is a well-behaved filter, not a formal significance test. The distinct-people minimum keeps it honest at the small end.

**Damping the feedback loop.**

- Once W2 is live, clicks on it create new co-views that strengthen W2. An offline test on those logs then rewards whatever the live recommender showed. Simulations show such confounded data homogenizes behaviour without increasing utility ([Chaney, Stewart & Engelhardt, RecSys 2018](https://arxiv.org/abs/1710.11214)).
- So a product view reached through a recommendation click counts 0.25 in co-view baskets, and it is never a prediction target in the harness (§7.1). "Reached through a click" means a click in `rec_events` for the same session and product, within 10 minutes.

**How each relation is used:**

- `co_view` feeds W2 and the behavioural part of W1 and W9 (substitutes).
- `co_buy`, then `co_cart`, feed W3, W12 and W13 (complements). §4.5 keeps alternatives out of them.
- Time order (camera before memory card) is a Phase 3 refinement, evaluated in the harness before adoption **[I]**.

**The arithmetic is cheap at our sizes [I].** A basket of at most 20 items gives at most 190 pairs. A shop with 20,000 multi-view visits aggregates at most ≈ 4M pair rows in a few seconds. Scoring and top-K selection are pure TypeScript functions over the aggregated counts, with unit tests.

### 4.5 Content similarity

**Catalog fields and title words (no model), from Phase 1.** For an anchor i and a candidate j under the same parent category (at most 500 candidates):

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
- **Why the title term [I].** Small shops often have coarse trees and few attributes. One spin shop files 500 products under 7 categories. Their product names, though, carry the brand, the product type, the model and the size. Word overlap is cheap and catches most of that before any model exists.
- **Words are folded first** with `foldSearchText` (`apps/api/app/services/search/text.ts`): Arabic yeh and kaf, diacritics, tatweel, half-spaces and Persian digits, exactly as the Meilisearch documents are folded today. The city-name normaliser `iran_text_normalize.ts` is the wrong tool: it strips prefixes such as «شهر».

**Substitute or complement?** A category tree cannot tell; similarity and behaviour together can:

```
alternative(i, j) = attr(i, j) ≥ 0.6,  or  the same leaf category and title ≥ 0.5
```

- W1 and W2 rank alternatives. W3, W12 and W13 drop any alternative the merchant did not pick.
- This follows the observation that co-viewed, similar products behave as substitutes, while co-purchased, dissimilar ones behave as complements ([McAuley, Pandey & Leskovec, KDD 2015](https://arxiv.org/abs/1506.08839)).
- The same-leaf rule is only a tie-break, because coarse trees put a phone and its case in one leaf **[I]**.

**A second opinion at no cost: Meilisearch "more like this" [I].**

- Query the shop's own index (already Persian-folded) with the anchor's folded name, and keep the hits from the anchor's parent category.
- The harness compares this list with `attr` (§7.1), and the better one becomes the content list.
- It needs no new infrastructure.

**Embeddings: Phase 3, only behind the harness gate in §6.3.** Content-based models can match ID-based ones even for products with plenty of history, when the encoders are strong ([Yuan et al., SIGIR 2023](https://arxiv.org/abs/2303.13835)). That is a reason to test them later, not to run them before the cheap version has been measured.

### 4.6 Blending behaviour and content, product by product

```
similar(i) = merchant picks (their order), then candidates j ranked by
             w_i · rank_cf(i, j) + (1 − w_i) · rank_content(i, j)

w_i          = s_i / (s_i + k)      s_i = distinct visitors who viewed i together with another product;  k = 20
rank_x(i, j) = 1 − (r − 1) / K      when j is at position r in i's list x, else 0
```

- **Each product moves from content to behaviour on its own schedule [I].**
  - A best seller in a small shop gets behavioural neighbours early.
  - A new product in a big shop starts content-only.
- This is the practical version of the "degrade gracefully to content" idea behind DropoutNet ([NeurIPS 2017](https://proceedings.neurips.cc/paper/2017/file/dbd22ba3bd0df8f385bdac3e9f8be207-Paper.pdf)), and of Shopify's mix of sales, descriptions and collections.

### 4.7 The visitor profile

**Seeds** (at most 50 events, weighted as in §4.2):

- **Guests** (all from the device):
  - the recently-viewed list (up to 30 `{id, at}` entries, already kept by `apps/web/src/lib/recently-viewed.ts`);
  - the product ids in the cart;
  - a list of their own purchases from the last 60 days, used only to exclude. The checkout flow saves the cart's product ids at submit and keeps them once the success page loads, because the success page cannot read a guest's order (`apps/web/AGENTS.md`, "Known API gaps");
  - from Phase 1, the last 8 searches.
- **Members:**
  - `recently_viewed_products` (newest 50);
  - the cart;
  - wishlist items;
  - alerts;
  - purchases from the last 12 months;
  - from Phase 1, the device's recent searches.

**Category affinity, smoothed toward a prior that favours neither empty nor niche categories.** A product counts toward its categories and all their ancestors. A product in several leaf categories splits its weight between them.

```
W(c)   = Σ_e w_e · [product_e ∈ c or a descendant of c]            decayed weight: used for ranking
D(c)   = distinct products viewed in c  +  2 · [any cart, wishlist or alert in c]     raw evidence: used for gates
W      = Σ_e w_e
p(c)   = max( 0.5 · view_share(c) + 0.5 · product_share(c),  0.2 / K )      K = card-level categories with ≥ 8 sellable products
         in T0 shops (< 1,000 views in 90 days) view_share is dropped:  p(c) = max( product_share(c), 0.2 / K )
a(c)   = (W(c) + α · p(c)) / (W + α)                                α = 4
eligible(c): D(c) ≥ 2, at least 8 sellable products in c's own listing, not sensitive or excluded
rank:  eligible categories by a(c); ties broken by lift(c) = a(c) / p(c)
```

**Why these choices.**

- **Revision 1 ranked categories by lift, `a(c)/p(c)`, and that favours niche categories [computed].**
  - Take the same behaviour, 2 views with α = 4. A category holding 1% of the shop's views scored 16.5; one holding 50% scored 0.17. That is about a hundred times in favour of the niche category.
  - So a visitor who looked at 2 phones and 2 cables got the cables card. It is Amazon's warning again: `(N − E)/E` "favours obscure items".
  - Ranking by `a(c)` puts the shopper's biggest real interest first.
- **The raw evidence gate keeps a curiosity click from becoming a card.** Smoothing alone gives every category some affinity, even one the visitor never touched.
- **Lift is not a gate.** A rule such as "lift ≥ 1.2" would hide a real interest in the shop's dominant category, for example a visitor who viewed 2 phones in a phone shop.
- **The prior always exists and is never zero.** `view_share` is undefined in a shop with no views (lift was a division by zero there), but `product_share` always exists. The floor `0.2 / K` stops a tiny category's prior from collapsing to zero.
- **Smoothing** toward the shop's own mix (a Dirichlet prior) keeps one click from looking like a passion.

**Brands.** Brand affinity `b(·)` is computed the same way, with each brand's share of products as its prior.

**Recent searches (Phase 1).**

- The island sends the device's last 8 searches with the other seeds.
- For each one, the API reads the ids of its top 20 results (the shop's search already returns ids) and maps them to categories in Postgres. A category holding at least half of them counts as one viewed product (`D(c) += 1`).
- Our Meilisearch index exposes no category facet (`filterableAttributes` holds only `generation`, `apps/api/app/services/search/meili_engine.ts`), hence the Postgres mapping.
- Queries with 7 or more digits, or an `@`, are dropped first (§5.5). Nothing about a query is stored.
- Amazon's homepage groups products by past searches (§2.1). Searches are cheap, private and high-intent **[I]**.

**The visitor's price level is not computed.** No widget uses it (W7 takes its threshold from the category, §3.4).

**Interest vectors (Phase 3, only with embeddings).** These would be one centroid per card-level category group, at most three per visitor. One average vector blurs several interests: running shoes plus a phone case should not average to a gym bag. Pinterest replaced single-vector users with per-interest representatives for this reason ([PinnerSage](https://arxiv.org/abs/2007.03634)).

### 4.8 Scoring each personal widget

**Deals for you (W8).**

```
pool P       = the band's pool: the curated deals when the band is curated, else the shop's on-sale products
               (the 2×2 card: every live discount); sellable; honest discount ≥ 5%; at most 500, best quality first
ref(d)       = d's lowest effective price in the 30 days before its current discount began        (price history, §5.2)
disc(d)      = 1 − price(d) / ref(d)        the honest discount; d leaves P when its regular price rose in that window
seen_at(d)   = this visitor's last view of d (the browser entry's at; the member's viewed_at)
drop(d)      = d is a seed, and its discount began or deepened after seen_at(d)      → badge "Cheaper than when you viewed it"
seen_deal(d) = d is a seed, it was already discounted at seen_at(d), and it is not cheaper since
aff(d)       = a(c*) / max_c a(c)  when d's best category c* has D(c*) ≥ 2 (§4.7), else 0
nbr(d)       = max over seeds s of ρ^(r_s − 1) · similar(s, d)     Phase 1+; gated lists only; r_s = recency rank; ρ = 0.7
q(d)         = 0.35 · rank(disc) + 0.35 · rank(pop) + 0.30 · ends_soon(d)
ends_soon(d) = 1 when the deal or sale ends within 24 hours, or < 20% of its quantity cap is left (real deadlines and caps only)

rel(d)   = 1                                  if drop(d)
         = 0.5 + 0.5 · max(nbr(d), aff(d))    if seen_deal(d)    at most 2 per list; none when W4 shows d on the same page
         = 0.6 · nbr(d) + 0.4 · aff(d)        otherwise          0 without category evidence or a neighbour link
score(d) = 0.7 · rel(d) + 0.3 · q(d)          for rel(d) > 0
```

1. **Relevant items** (`rel > 0`) go first, by score, through the re-ranker (§4.9).
2. **The rest of the pool fills the list** up to the band's `count`. Curated deals keep the merchant's order; other items go by `q(d)`. The personal list then has the same size as the fallback (§6.8).
3. **The personal title needs at least 4 relevant items.** Below that, the band keeps its normal content and title.
4. **Excluded:**
   - anything bought in the last 60 days (members' orders; for guests, the device's list), because a discount on something just bought at full price causes regret;
   - sensitive and excluded categories;
   - items already in the cart.

- **Price-drop hits come first [I].** An item the shopper looked at that has since become cheaper is new, personal information. Amazon lists "previously viewed items that include … offers" first in "Keep shopping for". An item that was already discounted when they saw it is not news: the product page showed them that discount. So it counts at most twice, and not at all when W4 shows it on the same page.
- **The discount's weight is capped and honest.** In revision 1 the discount rank was half of the deal quality, so an inflated "regular" price won. That is exactly the practice Iranian consumer law forbids (§8.3). The weight is now 35%, and only the discount against the 30-day reference counts.
- **Small pools.** A pool with fewer than 4 relevant items never gets the personal title. With 4 or more, moving them to the front of a phone-width rail is the whole benefit, even when the pool is small.
- **When a discount began.** This is the first available of:
  1. the deal's `starts_at`;
  2. the product's `sale_starts_at`;
  3. the price-history row where the effective price fell.

  A discount already running when the history was seeded has no known start, so it never counts as a drop.
- **Phase 0** has no neighbour lists yet, so `nbr = 0`.

**Category cards (W5, W6, the deals card; W7 from Phase 2).** A card has 4 tiles, the same 2×2 visual as today's offer cards.

1. **Pick categories.** Rank eligible card-level categories (the first two levels of the tree) by `a(c)` (§4.7). Skip a category when:
   - it is sensitive or excluded;
   - the visitor bought something there in the last 30 days;
   - an ancestor or descendant of it was already picked.
2. **Fill each of up to `max_grids` cards, in this order of preference [I]:**
   1. **Keep shopping (W5).** Only for the top category, and only if the visitor viewed at least 2 distinct products there in 14 days that they did not buy.
   2. **Deals card (W8, Phase 1).** At most one card per page. It appears when:
      - the page's deals band is not personal for this visitor;
      - at least 4 relevant deals exist.

      Its tiles are W8's top 4 across all live discounts.
   3. **Price band (W7, Phase 2).** When the category is eligible (rule below).
   4. **Picks (W6).** Sub-category tiles when the category has at least 4 qualifying children, else product tiles (§3.4).
      - Children are ranked by the visitor's `a(child)` where `D(child) ≥ 1`, then by the child's share of the shop's popularity.
      - Products are ranked by `0.6 · rank(pop) + 0.4 · user relevance`, where user relevance is `nbr(p)` as defined for W8: 0 for a product with no neighbour link to the seeds.
3. **Leftover slots** get today's offer cards for the shop's top categories.

**Price band (W7, Phase 2).**

```
eligible(c): W6's evidence in c,  price p90 / p10 ≥ 2.5 among c's sellable products,  price bands not switched off by the merchant
T   = the merchant's threshold for c, else the median current price of c's sellable products
T*  = T rounded UP to two significant digits in the shop's display currency
      (the rule of niceRound in apps/web/src/templates/bazaar/lib/filter-model.ts, but rounding up;
      implemented once, in the API, because the storefront never computes money)
need ≥ 6 sellable products in c at or under T*; otherwise drop the card
tiles = the best 4 under T* by 0.6 · rank(pop) + 0.4 · user relevance        user relevance as for W6: nbr(p), else 0
```

- **The visitor's own price level is never an input.** Personalization only chooses which category gets the card.
- **Inflation-proof [I].** The threshold comes from the live price distribution, so it moves with inflation.
- **Honest.** "Under" is true for every tile.
- **Money stays in the API.** The API returns T* in minor units, and the storefront only formats it.

**Related to items you viewed (W9).**

```
score(j) = Σ_{t = 1..5} ρ^(t − 1) · similar(s_t, j)        s_1 = the most recent view;  ρ = 0.7
```

- Excluded: seeds, cart items, items bought in the last 60 days, and items W4 shows on the same page. The widget needs at least 6 items.
- With one dominant seed, the title becomes "Because you viewed X".

**Popular in your categories (W10, Phase 2).** For the visitor's top two categories, take each category's trending list (its decayed popularity list in T0), then merge them alternately.

**Picked for you (W11, Phase 2).**

1. **Candidates** are the union of:
   - W9's candidates;
   - popular products in the visitor's affinity categories;
   - new arrivals in the top categories;
   - for members, complements of recent purchases.
2. **Normalize and sum.** Each source is rank-normalized, then the sources are summed.
3. **Calibrate.** The final list's category mix should follow the profile's (70% shoes and 30% bags → about 70/30), so lesser interests aren't crowded out ([Steck, Calibrated Recommendations](https://doi.org/10.1145/3240323.3240372)).
4. **Cap** the list at 24 items.

**Cart cross-sell (W12).**

```
score(j) = Σ_{l in cart} complement(l, j) · (1 + 0.3 · [price_j ≤ 0.5 · the cart's highest line price])
complement lists: merchant cross-sells → gated co_buy → gated co_cart
excluded: items in the cart, and alternatives to a line (§4.5) unless curated
show at most 6; hide below 2
```

Cheaper add-ons get a bonus because Clerk recommends affordable cart add-ons ([Clerk](https://help.clerk.io/platform/recommendations/best-practices/)).

**Shortcuts in this category (W19, Phase 2).**

- Candidates are the listing category's child categories and brands where `D ≥ 2`, ranked by `a(·)` or `b(·)`.
- It keeps up to 2 of each.
- A chip appears only when its filtered listing holds at least 4 sellable products.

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
   - bought by this shopper in the last 60 days (W8 and the substitute widgets).
2. **Business rules.** Merchant picks come first. Merchant boosts (Phase 3) may fill at most 30% of a rail **[I]**.
3. **Diversity with Maximal Marginal Relevance** ([Carbonell & Goldstein 1998](https://www.cs.cmu.edu/~jgc/publication/MMR_DiversityBased_Reranking_SIGIR_1998.pdf)):

   ```
   next = argmax_j [ λ · score(j) − (1 − λ) · max_{k already chosen} sim_div(j, k) ]        λ = 0.7
   sim_div = 1 for the same leaf category, 0.5 for the same parent, 0.3 for the same brand,
             0.3 for a price within ±20% (take the max)
   ```

   **Hard caps apply only when the candidates span at least 3 categories [I]:**
   - at most 50% of a rail from one category;
   - at most 2 items per leaf category in W8.

   A shop whose candidates sit in one or two categories gets no category caps; that is common among small Instagram-born shops **[I]**. MMR then spreads its lists over brands and price bands. The brand cap (at most 2 per brand in a rail of 8) applies when the candidates span at least 3 brands. Recommenders can narrow what people buy over time ([survey](https://arxiv.org/html/2407.01630v2)).
4. **Exploration (Phase 2).**
   - One slot in 8 goes to an item drawn **uniformly at random** from an eligible set E of relevant but under-exposed items: new arrivals in an affinity category, or gated neighbours with few impressions.
   - For a 10% sample of requests we log the slot's position, the item and its propensity `1/|E|`.
   - Replay and inverse-propensity estimators need randomized logging with known probabilities ([Li et al. 2011](https://arxiv.org/abs/1003.5956)). A deterministic "least shown" pick, as in revision 1, would not provide that.
   - Amazon notes that newly added items "often require an explore/exploit process" (Smith & Linden 2017).
5. **Page-level dedupe.**
   - One request returns every personal widget on the page, Recently viewed (W4) included, so a product appears in at most one personal section.
   - W4 always keeps its full list. The other widgets skip what W4 shows, except W8's price-drop hits.
6. **Minimum count and fill.**
   - Below its minimum, a widget uses its fallback. It never shows a half-empty rail.
   - The island swaps in a personal list only when that list fills the fallback's count (§6.8).

```mermaid
flowchart TD
    A["Merchant picks"] --> B{"Behavioural list passes the gates?"}
    B -- yes --> C["Hybrid: behaviour + content"]
    B -- no --> D["Content: attributes and title words"]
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

- **New shop:**
  - From day one it has content similarity, merchant picks, popularity (ranked by engagement and honestly titled) and new arrivals.
  - The personal widgets still work, because they need only the visitor's own views and the shop's live catalog. That is W8 from Phase 0, and W5 and W6 from Phase 1.
  - With no views yet, W6 uses the catalog's product shares as its prior.
- **New product:**
  - A queued on-save job on the recommendations worker gives it a content list within about a minute (Phase 1).
  - It joins other products' lists at the next nightly run.
  - The exploration slot (Phase 2) gives it impressions.
- **New visitor:** public sections only. After their first product view, the browser holds a seed and the personal islands come alive on the next page.

### 4.11 Later upgrades, behind evidence (Phase 3)

- **Embeddings** for content lists and cold products, behind the gate in §6.3.
- **EASE** is a linear item-item model with a closed-form solution ([Steck 2019](https://arxiv.org/abs/1905.03375)). It beat deep models on most public datasets the paper tested:

  ```
  P = (XᵀX + λI)⁻¹          B = I − P · diag(1 / diag(P))          score(j) = Σ_{s in seeds} w_s · B[s, j]
  ```

  - **It serves like our neighbour lists [I].** B is an item-to-item weight matrix, so its top entries per row go into the `similar` list as another source, and they are served exactly like co-occurrence lists.
  - **Cost [I].** It wants a real BLAS, so it runs in the Phase 3 `recs-ml` container (numpy/scipy). The inversion takes about 2–5 s for 5,000 items and minutes for 20,000. Below about 3,000 items, a Cholesky inverse written in TypeScript (about N³ operations, under a minute) would avoid the container.
  - **Gate:** T2+ shops with at most 20,000 active items, and a harness gain of at least 5% NDCG@10 over the hybrid. SANSA ([RecSys 2023](https://github.com/glami/sansa)) is the route past 20,000 items.
- **Session kNN (STAN)** ([SIGIR 2019](https://doi.org/10.1145/3331184.3331322)) for W9 at T2+. Simple session nearest-neighbour methods matched or beat the neural session models in most of the setups compared by [Ludewig et al. 2021](https://arxiv.org/abs/1910.12781) and [Latifi et al. 2021](https://arxiv.org/abs/2011.03424).
- **A card-ordering bandit.** Thompson sampling decides which personal card goes in which slot, with Beta priors pooled per tier. This follows Amazon's widget groups, and Myntra's widget ranking with a diversity layer ([Myntra](https://arxiv.org/abs/2309.14046)). Thompson sampling is simple and works well in practice ([Chapelle & Li 2011](https://papers.nips.cc/paper/2011/hash/e53a0a2978c28872a4505bdb51db06dc-Abstract.html)).
- **Category-to-category complements**, built from the same order baskets. They would give products with no purchase history a "goes with" list, as Allegro's complement map does. They are tested in the harness first, because padding W3 with weak items backfires (§3.4).

### 4.12 What we explicitly do not do yet

| Technique | Why not now | When we would |
|---|---|---|
| A dedicated vector database (Qdrant, Milvus, Weaviate, Pinecone) | 10³–10⁴ products per shop; precomputed lists; another stateful service to run | A tenant above ~100k SKUs that needs live, filtered nearest-neighbour search Postgres can't serve |
| Language-model embeddings | Word and attribute lists may be enough for catalogs this size. They would cost a new image, a ~280 MB model and 0.5–1 GB of RAM on the shared host | The harness gate in §6.3 |
| The pgvector extension, vector indexes | Lists are precomputed, and a shop's vectors would fit in memory. The extension changes our production database image (§6.2) | A shop above ~20,000 sellable products whose nightly content lists outgrow their budget, or SQL-side vector retrieval for semantic search (Phase 3) |
| Two-tower retrieval, GNNs (PinSage), deep sequential models (SASRec, BERT4Rec, GRU4Rec) | Built to retrieve among millions of items; simple tuned methods match them on modest data ([Dacrema et al. 2019](https://arxiv.org/abs/1907.06902); [Anelli et al. 2022](https://arxiv.org/abs/2203.01155)) | A T3 tenant where the harness shows more than 5% over EASE/STAN |
| Generative recommenders (HSTU, TIGER) | Designed for billions of events | Not foreseeable |
| A language model ranking items in the request path | Latency and cost; zero-shot LLM rankers trail trained recommenders ([Hou et al.](https://arxiv.org/abs/2305.08845); [Kang et al.](https://arxiv.org/abs/2305.06474)); no US APIs | Never in the request path. Offline, self-hosted use is in Phase 3 (§9) |
| Learning-to-rank on clicks, position-bias correction | Needs randomized exposure logs and volume ([Joachims et al.](https://arxiv.org/abs/1608.04468)) | T2+, after the randomized exploration slot has produced logs |
| CUPED variance reduction | Most eligible visitors are new or nearly new, so a pre-period metric may explain little | When the measured correlation between the pre-period and the outcome is worth it (§7.3) |
| A lift number per shop, or a per-shop "winner" | Almost every shop's interval would be wide enough to read noise as harm (§7.3) | Only above a minimum sample |
| Pooling behaviour across shops | Shops don't share products, and may compete. RLS covers derived data too | Never for behaviour. Only models, tuning values and bandit priors are shared |
| Personalized prices | Unfair, and regulated in the EU | Never |
| Recommendation SMS or email from browsing | Iranian rules require prior consent for promotional SMS (CRA resolution 3-270, §8.3) | Only explicit opt-in alerts (`product_alerts`, which exists) |
| Kafka/Flink streaming, ClickHouse | Request-time scoring already sees the current visit; Postgres handles our volumes (§5.6) | Past ~50M events a day, or free-form event analytics for merchants |
| Meilisearch's built-in "personalization" | It re-ranks results with a Cohere model ([Meilisearch v1.25](https://www.meilisearch.com/docs/changelog/v1.25)), a US API | Never |

---

## 5. Data and events

### 5.1 Signal inventory: existing tables first

Most of what recommendations need is already stored. Phase 0 adds:

- three columns on existing analytics tables;
- one column on `orders`;
- a price history table;
- two small tables for recommendation interactions.

| Signal | Lives today in | Change |
|---|---|---|
| Product views (all visitors) | `analytics_events.path`, normalized: `/product/<slug>`, with all-digit segments turned into `:id`; one row per pageview, kept 90 days | **Add `product_id`** (Phase 0). <ul><li>The product page's beacon carries the id the page already knows.</li><li>The ingest checks it against the shop.</li><li>Beacons without it are resolved from the raw path before normalization.</li><li>A backfill covers slugs that aren't all digits.</li></ul> |
| Product views (members) | `recently_viewed_products` (newest 50 per customer, one row per product) | none |
| Product views (a guest's browser) | `localStorage["raayti.recently_viewed"]` (30 entries, `{id, at}`) | none; sent as seeds in a POST body (§6.6) |
| Carts | `carts`, `cart_items` (current state; guests keyed by `cart_token`) | none. Co-cart uses current and abandoned carts; removed items are lost, which is acceptable **[I]** |
| Orders | `orders`, `order_line_items` | **Add `placed_by_staff`** (Phase 0, §5.4) |
| Prices | `products` (regular price, sale price, sale window), `deals` | **New `product_price_changes`** (Phase 0): one row per change of a product's regular or effective price. Nothing records price history today |
| Wishlist, alerts | `wishlist_items`, `product_alerts` | none |
| Merchant picks | `product_upsells` (shown as "similar picks"), `product_cross_sells` (shown as "goes with") | Relabel in the admin; the PDP stops merging them into one list |
| Search queries | Not stored. Each device keeps its last 8 searches (`raayti:recent-searches`) | Sent as seeds from Phase 1, never stored; aggregate `search_terms_daily` in Phase 2 |
| Recommendation impressions | — | Counted per widget into `rec_daily`, from the page-hide beacon (Phase 0) |
| Recommendation clicks, and cart adds from a recommendation | — | `rec_events` (Phase 0) |
| Add-to-cart count per visit | — | `analytics_sessions.cart_adds` (Phase 0), from the page-hide beacon |
| Experiment arm per visit | — | `analytics_sessions.rec_variant`, `rec_eligible` (Phase 0) |
| Staff device | — | A signed first-party cookie set by the Composer handoff (Phase 0, §5.4) |
| "Not interested", personalization off | — | On the device (guests); an account preference (members). Phase 1 |

### 5.2 New and changed schema (sketch)

Every new table follows the audience tables:

- `tenant_id` defaults from `app.current_tenant`;
- `ENABLE` + `FORCE ROW LEVEL SECURITY` with the tenant policy;
- explicit tenant predicates in every query (§6.11).

```sql
-- Phase 0: the product id on product pageviews (from the beacon, checked against the shop at ingest)
ALTER TABLE analytics_events ADD COLUMN product_id bigint NULL;
CREATE INDEX ON analytics_events (tenant_id, session_id) WHERE product_id IS NOT NULL;

-- Phase 0: per-visit outcome and experiment arm (from the page-hide beacon)
ALTER TABLE analytics_sessions
  ADD COLUMN cart_adds smallint NOT NULL DEFAULT 0,
  ADD COLUMN rec_variant smallint NULL,         -- treatment | holdout; the first value of the visit wins
  ADD COLUMN rec_eligible boolean NULL;         -- the personal endpoint would have personalized this visit

-- Phase 0: orders placed from a staff device (the owner testing the shop)
ALTER TABLE orders ADD COLUMN placed_by_staff boolean NOT NULL DEFAULT false;

-- Phase 0: price history, one row per change of a product's regular or effective price
CREATE TABLE product_price_changes (
  tenant_id bigint NOT NULL, product_id bigint NOT NULL, changed_at timestamptz NOT NULL,
  regular_price bigint NOT NULL, effective_price bigint NOT NULL,    -- minor units
  cause smallint NOT NULL,                  -- seed | edit | sale_window | deal | import
  PRIMARY KEY (tenant_id, product_id, changed_at));

-- Phase 0: per-product counters and scores (nightly; in Phase 2 the trend score also hourly for T2+ shops)
CREATE TABLE product_stats (
  tenant_id bigint NOT NULL, product_id bigint NOT NULL,
  pop real NOT NULL, sold real NOT NULL, trend real NOT NULL,
  buyers_90d int NOT NULL, visitors_7d int NOT NULL, views_30d int NOT NULL, units_30d int NOT NULL,
  popularity_rank int NOT NULL,             -- frozen nightly: paginated sorts and Meilisearch read this
  ref_price bigint NULL,                    -- the 30-day reference price behind the current discount (W8)
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, product_id));
CREATE INDEX ON product_stats (tenant_id, popularity_rank);

-- Phase 1: precomputed neighbour lists; at most 3 per product (kind: similar | also_viewed | goes_with)
CREATE TABLE product_neighbors (
  tenant_id bigint NOT NULL, product_id bigint NOT NULL, kind smallint NOT NULL,
  neighbor_ids bigint[] NOT NULL, scores real[] NOT NULL,
  sources smallint[] NOT NULL,              -- per neighbour: picked | co_view | co_cart | co_buy | content
  support int NOT NULL,                     -- s_i in distinct visitors, for the blend weight and the explain view
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, product_id, kind));

-- Phase 0: recommendation clicks and cart adds. No visitor hash: the session is enough for same-visit attribution
CREATE TABLE rec_events (
  tenant_id bigint NOT NULL, occurred_at timestamptz NOT NULL,
  kind smallint NOT NULL,                   -- click | add | explore_impression (Phase 2, a 10% sample)
  widget smallint NOT NULL, source smallint NOT NULL, variant smallint NOT NULL,
  position smallint NULL, product_id bigint NOT NULL, anchor_id bigint NULL,
  propensity real NULL,                     -- the exploration slot only: 1 / |E|
  request_id uuid NULL, session_id bigint NULL,
  customer_id bigint NULL);                 -- members only, for erasure
CREATE INDEX ON rec_events USING brin (occurred_at);
CREATE INDEX ON rec_events (tenant_id, session_id);

-- Phase 0: the reporting rollup (kept indefinitely); impressions are upserted here at ingest
CREATE TABLE rec_daily (
  tenant_id bigint NOT NULL, day date NOT NULL,
  widget smallint NOT NULL, source smallint NOT NULL, variant smallint NOT NULL,
  impressions int NOT NULL, viewable int NOT NULL, clicks int NOT NULL, adds int NOT NULL,
  orders_direct int NOT NULL, orders_assisted int NOT NULL,
  revenue_direct bigint NOT NULL, revenue_assisted bigint NOT NULL,   -- minor units
  PRIMARY KEY (tenant_id, day, widget, source, variant));

-- Phase 2: aggregate search terms (no visitor link)
CREATE TABLE search_terms_daily (
  tenant_id bigint NOT NULL, day date NOT NULL, term text NOT NULL,   -- folded, ≤ 64 chars
  searches int NOT NULL, zero_results int NOT NULL,
  PRIMARY KEY (tenant_id, day, term));

-- Phase 0/1: per-shop state and settings
CREATE TABLE rec_shop_state (tenant_id bigint PRIMARY KEY, tier smallint NOT NULL,
  counts jsonb NOT NULL, last_run_at timestamptz NULL, inputs_hash bytea NULL);
CREATE TABLE rec_settings (tenant_id bigint PRIMARY KEY, settings jsonb NOT NULL);   -- exclusions, children, …
```

**What `rec_settings` and its neighbours hold [I]:**

- **Per category:** the sensitive flag (Phase 0, set automatically from the keyword list, §8.1), then the card headline (fa/en), card image and price-band threshold (Phase 1–2). They live in a small `rec_category_settings (tenant_id, category_id, …)` table, so the core catalog tables stay untouched.
- **Per product:** an "also show automatic suggestions" switch, stored as a list of opted-out product ids in `rec_settings`.

**Who writes the price history.** Three writers record a row whenever a product's regular or effective price really changes:

- the product save path (admin edits and imports);
- the `listing-prices` job, which already re-stamps `products.current_price` when a sale window or a deal opens or closes on its own (`apps/api/app/jobs/listing_prices_job.ts`);
- deal writes.

**Starting the history [I].**

- A one-off pass at deploy writes one row per product (`cause: seed`) with its current regular and effective prices.
- For a discount that began before that row, the reference price is the seed row's regular price. Taking the seed row's effective price would make every running sale look like no discount at all and empty "Deals for you" for a month.
- The "raised regular price" rule can only see raises recorded since the seed. It is fully in force 30 days after deploy.

### 5.3 Collection paths

```mermaid
flowchart LR
    PV["Pageview beacon: path, plus the product id on product pages"] --> V["Web /api/visit: drops bots, prefetch, automation and staff devices, then signs"]
    PH["Page-hide beacon (already sent for Web Vitals): + rec impressions, add-to-cart count, experiment arm"] --> V
    CL["Recommendation click: sendBeacon at click time"] --> V
    V --> I["API POST /storefront/visits and /vitals: sessionize, check the product id"]
    I --> AE[("analytics_events + product_id")]
    I --> AS[("analytics_sessions + cart_adds, rec_variant, rec_eligible")]
    V --> RE["API POST /storefront/rec-events"]
    RE --> RD[("rec_daily: impressions")]
    RE --> RV[("rec_events: clicks, adds")]
    ADD["Add to cart from a recommendation: the action carries via"] --> RV
    RV --> ROLL["recs-rollup job, every 15 min, per shop"]
    ORD[("orders + analytics_sessions.order_id")] --> ROLL
    ROLL --> RD
```

- **Product views reuse the signed Audience beacon, with one more field.**
  - The beacon already posts every pageview through the shop's own `/api/visit`. That route drops prefetches, bots and automation, and signs the payload for the API (`apps/api/AGENTS.md`, "Audience analytics").
  - Product pages add the product id they already know (`pid`). The ingest checks that the id belongs to the shop, with one indexed lookup in the same transaction.
  - A beacon without `pid` is resolved from the raw `/product/<segment>` path **before** `normalizePath` turns an all-digit segment into `:id` and cuts the path at 255 characters. `productHref` sends a product without a slug to `/product/<id>` (`apps/web/src/templates/bazaar/lib/product.ts`), and imported all-digit slugs look the same. A test covers `/product/123`.
  - Storing the id means a later slug change can't break history.
- **Recommendations add no beacons of their own except clicks.**
  - One `IntersectionObserver` per page records viewable impressions: at least 50% of the section visible for 1 second.
  - The impression counts, the visit's add-to-cart count and the experiment arm travel in the page-hide beacon that Web Vitals already send (`k: "v"`, extended).
  - `/api/visit` allows 240 beacons per address per minute (`apps/web/src/lib/audience/beacon-guard.ts`), and many Iranian mobile users share carrier-NAT addresses (`apps/web/docs/performance.md` §11.1). Separate beacons per widget would push real pageviews out of that budget.
- **Clicks** go through `navigator.sendBeacon` at click time, never through URL parameters. URL parameters would split product-page cache keys, and `normalizePath` strips them anyway.
- **Cart adds from a recommendation.**
  - When a shopper clicks a recommended tile, the client remembers `{product → widget, request_id}` in `sessionStorage`.
  - If that product is then added to the cart, the add-to-cart action carries it as `via`, and the API writes an `add` row.
- **Orders are attributed during the rollup.** Orders are already linked to the visit (`analytics_sessions.order_id`), so attribution needs no extra tracking (§7.2).
- **The experiment arm is recorded per visit.**
  - The personal response carries `variant` and `eligible`. The island reports them in the page-hide beacon, and the ingest keeps the first value of the visit.
  - Both arms report the same way, so lost beacons affect both alike. The sample-ratio check (§7.3) catches it if they don't.

### 5.4 Bot, staff and noise filtering

1. **At collection.**
   - **Existing:**
     - The storefront drops prefetch and prerender requests, declared bots, headless browsers and automation.
     - The API re-checks the user agent (`isBotUserAgent` in `visit_ingest.ts`).
     - Beacons need the signed visitor cookie and a same-origin request, and each address has a per-minute budget.
   - **Staff devices (new).**
     - Shops have owners only, with no staff accounts (`apps/api/AGENTS.md`). The owner opens the editor through `/__editor/start` on the shop's own host.
     - That route will also set a long-lived, signed, httpOnly first-party cookie marking the browser as a staff device. `/api/visit` then drops every beacon from that browser.
     - So the owner's own browsing never enters Audience, co-views, popularity or the experiment. Personal widgets still render for the owner, who can see what shoppers see.
     - The editor's canvas frame already sends no beacon: the bazaar layout mounts the beacon only outside edit mode (`apps/web/src/app/bazaar/[tenant]/[locale]/layout.tsx`). The owner's ordinary browsing of the shop does count today, both during and after an editor session.
   - **Staff orders (new).**
     - Checkout stamps `orders.placed_by_staff` when the order comes from a staff device. Such orders never count in sales, co-purchases or experiment outcomes.
     - Cancelled, refunded and failed orders were already excluded.
     - A sandbox-"paid" order cannot reach production, because the payments engine refuses sandbox settings there (`isSandbox`).
2. **In the nightly jobs [I].**
   - Sessions are excluded when they:
     - are marked `synthetic` (dev backfill);
     - have more than 60 product views;
     - have more than 30 views that average under 2 seconds apart.
   - Baskets are capped at 20 items.
   - A visitor hash with more than 50 sessions in a day contributes nothing.
   - Taobao removes sub-second clicks and spam users for the same reason ([EGES](https://arxiv.org/abs/1803.02349)).
   - Support is counted in distinct visitors and buyers (§4.4).
3. **On recommendation events.**
   - At most 60 events per visitor per minute.
   - A click with no impression in the same session is kept but flagged.
4. **Crawlers** never request personal widgets (§6.8). They see stable, non-personal pages, which is also SEO-safe.

### 5.5 Retention

| Data | Kept | Note |
|---|---|---|
| `analytics_events` (+`product_id`) | 90 days (unchanged) | The co-view window. Together with the 13-month visitor cookie, this is a pseudonymous product history per visitor. It feeds shop-level aggregates only and is never used to personalize (PR-3) |
| `analytics_sessions` (+`cart_adds`, `rec_variant`, `rec_eligible`) | 13 months (unchanged) | Visitor-level experiment outcomes |
| `rec_events` | 90 days, pruned daily (BRIN + DELETE, like the audience tables) | Clicks and adds; no visitor hash |
| `product_price_changes` | 180 days | The reference price needs history from before a discount began |
| `rec_daily` | Indefinitely | Aggregates only |
| `search_terms_daily` (Phase 2) | 13 months | Dropped at ingest: terms with 7 or more digits, an `@`, or more than 64 characters (phone numbers, emails, IDs) **[I]** |
| `product_stats`, `product_neighbors` | Rebuilt; deleted with the product; **left out of backups** (§6.4) | Derived |
| `recently_viewed_products` | Newest 50 (unchanged) | Profile |
| A guest's history, purchase list and recent searches | The browser | Cleared by the shopper |
| Erasure | Deleting an account purges the customer's `rec_events`, recently viewed and preferences in one job. The existing `ON DELETE SET NULL` unlinks analytics | ECL Art. 59(e), §8.3 |

### 5.6 Volumes [I]

Assumptions: an average shop has 150 sessions a day (heavily skewed) and 2.5 product views per session. Clicks and adds come to about 0.1 per session.

| | 100 shops | 1,000 shops |
|---|---|---|
| Product-view rows a day (already written today; +8 bytes each) | 37,500 | 375,000 |
| `rec_events` rows a day | ~1,500 | ~15,000 |
| `rec_daily` impression upserts a day (one per personal widget per page view; a busy shop's row sees a few a second at most) | ~25,000 | ~250,000 |
| `product_price_changes` rows a day | one per price edit or sale/deal edge | the same |
| `product_neighbors` (≤ 3 lists per product, K = 30) | ≤ 450k rows, ~0.2 GB | ≤ 4.5M rows, ~2 GB |
| Redis for recommendations (neighbour lists of requested products, deal pools, priors; every key has a TTL) | < 50 MB | ~150–300 MB |

Postgres and Redis absorb this on today's host (`deploy/RUNBOOK.md`: 4 vCPU / 8 GB / 80 GB SSD). PostHog moved to ClickHouse because of ad-hoc analytics over billions of events ([PostHog](https://posthog.com/blog/clickhouse-vs-postgres)). Our jobs are narrow per-shop scans.

---

## 6. Architecture

### 6.1 Overview

```mermaid
flowchart LR
    subgraph Browser
        SHELL["Cached shell: public sections and fallbacks"]
        ISL["Personal islands: one POST per page"]
        LS[("Device: recently viewed, own purchases, recent searches")]
    end
    subgraph Web["apps/web: Next BFF"]
        RECS["POST /api/recs (private, no-store)"]
        LOAD["Cached loaders: product detail with neighbour ids"]
        VIS["POST /api/visit (beacons)"]
    end
    subgraph API["apps/api"]
        PERS["POST /storefront/recs/personal"]
        PUB["Product detail + neighbour ids; product sorts"]
        ING["Visit and rec-event ingest"]
    end
    subgraph Worker["recs-worker container (same image)"]
        JOBS["recs-dispatch, recs-stats, recs-neighbors, recs-content, recs-rollup, recs-prune"]
    end
    subgraph Data
        PG[("Postgres with RLS")]
        RD[("Redis: the recs cache store")]
    end
    LS --> ISL --> RECS --> PERS
    SHELL --> LOAD --> PUB
    VIS --> ING
    PERS --> RD
    PERS --> PG
    PUB --> PG
    ING --> PG
    JOBS --> PG
    JOBS -.->|revalidate recs tags, stale-while-revalidate| LOAD
```

Where the code goes **[I]**:

- **API:**
  - `apps/api/app/services/recs/*`: pure scoring (LLR, cosine, blend, affinity, MMR, price band, honest discount) with tests next to it, plus data access.
  - `apps/api/app/services/recs/cards.ts`: `recCards(ids, locale)`, the listing's card path (§6.6).
  - Data access goes through models, `currentTrx()` or `withTenantTransaction()`, never a bare `db` query on a tenant table. Under the runtime role such a query returns zero rows in production, even when tests pass (`apps/api/AGENTS.md`, "Multi-tenancy").
  - `apps/api/app/jobs/recs_*_job.ts`, registered in `apps/api/start/schedules.ts`.
  - Controllers under `storefront/` and `admin/`.
  - The OpenAPI spec in `docs/api/reference/openapi/**`, then `pnpm --filter @raayti/sdk codegen`.
- **Web:**
  - `apps/web/src/app/api/recs/route.ts`.
  - `apps/web/src/templates/bazaar/recs/*`: the island, the provider, the sections and the no-flash head script.
  - Renderers in `templates/bazaar/composer/{home,product}/`.
- **Composer:** settings on `deals_rail` and `offer_grids`, and the new sections, in `packages/composer/src/templates/bazaar/{home,product}.ts`.
- **Admin:**
  - `apps/admin/src/views/analytics/recommendations/*`;
  - `apps/admin/src/views/marketing/recommendations/*`;
  - fields in the product and category editors.
- **Deploy:**
  - the `recs-worker` service in `deploy/compose.yaml`;
  - table exclusions in `deploy/backup/backup.sh`;
  - a rebuild step in `deploy/RUNBOOK.md`.

### 6.2 Storage decision, if embeddings ever ship: a Postgres column, no vector database

Phases 0 to 2 store no vectors at all. This section records what we do if the gate in §6.3 opens.

| Option | Fits 10³–10⁴ vectors per shop | Operations cost | Isolation | Verdict |
|---|---|---|---|---|
| **A plain `bytea` column in Postgres, with the arithmetic in our own code** | Yes. A 2,000-product shop's vectors are 3 MB and load in milliseconds; an exact scan of 20,000 vectors is about 15M multiply-adds | None: a migration like any other | RLS, like every other table | **Chosen, when the gate opens** |
| Postgres + pgvector | Yes. Its README says a table scan "may be faster" on small tables, and exact indexes "work well for conditions that match a low percentage of rows" ([pgvector](https://github.com/pgvector/pgvector)) | A custom Postgres image in spin, CI and production (below) | RLS | A later trigger |
| Meilisearch vectors (`userProvided`, `/similar`) | Yes; strong for filtered retrieval ([Meilisearch](https://www.meilisearch.com/docs/capabilities/personalization/getting_started/recommendations)) | We run v1.11. Vector search went stable in v1.13, and the jump to today's v1.5x needs a dump-based first hop. Vectors get copied into every shop's index | One index per shop | Together with semantic search |
| Redis 8 vector sets | Yes | Redis 7 → 8, RAM-bound; vector sets still in preview ([Redis](https://redis.io/docs/latest/develop/data-types/vector-sets/)) | Application-level | No. Redis holds small hot structures only |
| Qdrant / Weaviate / Milvus | Yes | A new stateful service, backups and a sync pipeline from Postgres | Application-level | No (§4.12) |

**Why a plain column would be enough [I].**

- **Nothing ever asks the database for "the nearest vectors".** The worker computes neighbour lists and stores them as lists (§6.5).
- **Exact search is affordable.** The worker loads a shop's vectors once and scores a changed product against all of them. Exact search has perfect recall, and at our sizes an approximate index buys no speed.
- **The rows stay small.** A 768-dimension vector in float16 is 1,536 bytes. That is under Postgres's ~2 KB TOAST threshold, so it stays inline in the row. TOASTed vectors cost extra I/O ([PGConf EU 2025](https://www.postgresql.eu/events/pgconfeu2025/sessions/session/6982/slides/789/PGConf%20EU%202025Vector%20data%20in%20Postgres.pdf)).
- **Our runtime reads float16 natively.** `Float16Array` has been on Node's global object since Node 24.0.0 ([Node.js release notes](https://nodejs.org/en/blog/release/v24.0.0)).
- **Nothing to approve and nothing to operate.** The production database image stays exactly as it is.

**When pgvector earns its place [I].**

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

### 6.3 Embeddings (Phase 3, behind a gate)

**The gate [I].** Embeddings ship only when the harness (§7.1) shows that Phase 1's content lists are the weak link. Either of these opens it:

- at least 20% of product-page views in T0–T1 shops fall back past the content list to "same category by popularity" or hide;
- on about 200 hand-labelled Persian pairs from two verticals, an embedding model beats the word-and-attribute list by at least 10 points of precision at 4.

Embeddings cost a new image, a model of about 280 MB, 0.5–1 GB of RAM on the shared 8 GB host, and a labelling effort. For catalogs of tens to a few thousand products, Phase 1's lists may well cover the need.

**Persian quality evidence** (FaMTEB: 63 Persian datasets, [EMNLP Findings 2025](https://arxiv.org/abs/2502.11571)):

| Model | Size | FaMTEB average | Retrieval | Licence | Verdict |
|---|---|---|---|---|---|
| jina-embeddings-v3 | 572M | 59.28 | 43.51 | CC BY-NC 4.0 ([card](https://huggingface.co/jinaai/jina-embeddings-v3)) | Excluded: non-commercial |
| BGE-M3 | 567M | 59.10 | 43.38 | MIT ([card](https://huggingface.co/BAAI/bge-m3)) | Candidate |
| multilingual-e5-large | 560M | 58.44 | 42.98 | MIT | Too heavy for the gain |
| **multilingual-e5-base** | 278M | 57.03 | 41.20 | MIT; 12 layers, 768 dimensions, 512 tokens ([card](https://huggingface.co/intfloat/multilingual-e5-base)) | **Default unless beaten** |
| multilingual-e5-small | ~118M; 384 dimensions | Not checked | — | MIT ([card](https://huggingface.co/intfloat/multilingual-e5-small)) | Candidate: the cheapest |
| gte-multilingual-base | 305M; 768 dimensions (128–768); 8,192 tokens | Not checked | — | Apache-2.0; "over 70 languages", Persian not named on the card ([card](https://huggingface.co/Alibaba-NLP/gte-multilingual-base)) | Candidate |
| snowflake-arctic-embed-m-v2.0 | — | Not checked | — | Apache-2.0; lists `fa` among its languages ([card](https://huggingface.co/Snowflake/snowflake-arctic-embed-m-v2.0)) | Candidate |
| EmbeddingGemma-300m | 300M; 768 dimensions (512/256/128); 2K tokens; 100+ languages | Not checked | — | Gemma Terms of Use, not an OSI licence ([card](https://ai.google.dev/gemma/docs/embeddinggemma/model_card); [paper](https://arxiv.org/abs/2509.20354)) | Candidate after a licence review |
| Tooka-SBERT-V2 | 123M (Small) / 353M (Large) | Not in the FaMTEB table | On PTEB, V2-Large trails mE5-base on retrieval (59.80 vs 63.90) ([paper](https://aclanthology.org/2025.findings-ijcnlp.147)) | Not stated on the V2 card | Watch list (licence first) |
| Hakim | — | Self-reported +8.5% ([paper](https://arxiv.org/abs/2505.08435)) | — | "The model weights are not publicly available"; the API "has since been discontinued" ([card](https://huggingface.co/MCINext/Hakim)) | Excluded |
| Qwen3-Embedding-0.6B and its Persian fine-tune Yalda | 0.6B | Not in the FaMTEB table (newer) | Yalda leads 0.6B-class models on 8 FaMTEB retrieval tasks ([Yalda](https://arxiv.org/html/2610.32933)) | Qwen3: Apache-2.0; Yalda's weights: unverified | Watch list |

**Decision (D3), when the gate opens.**

- The bake-off compares mE5-base, mE5-small, BGE-M3, gte-multilingual-base, arctic-embed-m-v2.0 and, after a licence review, EmbeddingGemma. Each model is tested in int8 and in fp32.
- **Test set:**
  - about 200 hand-checked pairs from two verticals, taking about 1.5 days, with the owner spot-checking 50;
  - plus the harness's next-view task.
- **Rule:** adopt a model only for a clear win over the word-and-attribute list. Among models that win, prefer a licence-safe one with low CPU cost.
- The text we embed is a fixed template: product name, category path, brand, key attributes and the first ~300 characters of the description.
  - It is folded first with `foldSearchText` (§4.5).
  - It is prefixed with `query: ` for the E5 models, whose card asks for that prefix "for symmetric tasks such as semantic similarity" ([multilingual-e5-base](https://huggingface.co/intfloat/multilingual-e5-base)).

**Runtime, when the gate opens [I].**

- **A package and an image of its own.**
  - The embedder is its own workspace package, with its own Dockerfile target on `node:24.14.0-bookworm-slim` (glibc). The API, worker and scheduler images stay exactly as they are.
  - Adding `@huggingface/transformers` 4.3.2 to `apps/api` would put its dependencies into every API image through `pnpm --filter @raayti/api deploy --prod` (`apps/api/Dockerfile`):
    - `onnxruntime-node` 1.30.0: about 301 MB unpacked, with binaries for every OS, and an install script;
    - `sharp`;
    - a nightly `onnxruntime-web` build.

    Those native binaries cannot even load on musl.
- **Direct, minimal dependencies.**
  - We depend on `onnxruntime-node` and `@huggingface/tokenizers` directly, which avoids the nightly ONNX Runtime Web build.
  - `onnxruntime-node`'s install script can download CUDA binaries. pnpm 10 blocks it unless it is allowed, and we say so explicitly in `ignoredBuiltDependencies`.
  - Both packages need your approval (Q1).
- **glibc is required.**
  - In 1.30.0 and 1.31.1, `libonnxruntime.so.1` links `libc.so.6` and `ld-linux-x86-64.so.2` and requires `GLIBC_2.28`. We read the ELF headers on 2026-12-01.
  - ONNX Runtime's Node package ships prebuilt Linux binaries for x64 and arm64 only (its README, inside the [npm package](https://www.npmjs.com/package/onnxruntime-node)).
  - Users report transformers.js failing on Node Alpine images ([Hugging Face forum](https://discuss.huggingface.co/t/huggingface-transformers-library-wont-run-under-node-alpine/112570)).
- **The model is baked into the image in CI.** CI runs outside Iran and records the model's SHA-256 and licence. It pushes the image to `RAAYTI_REGISTRY`, the registry production already pulls from. Nothing is downloaded at runtime: Hugging Face is unreliable from Iran **[I]**.
- **Threads.** ONNX Runtime defaults to one thread per physical core, so we set the count explicitly and the worker never starves the database ([ORT threading](https://onnxruntime.ai/docs/performance/tune-performance/threading.html)).
- **Jobs.** `embed_products(tenant, ids[])` runs in batches of 32 and is idempotent.
  - The `content_hash` is checked **before** a job is queued. The `listing-prices` job re-stamps prices every minute and imports touch thousands of rows, so neither may flood the queue.
- **Switching models** is blue/green: embed every product under the new `model` value next to the old rows, flip the active model (one setting), then delete the old rows.
- **If EASE also passes its gate (§4.11),** one Python `recs-ml` image hosts both: numpy/scipy, ONNX Runtime and tokenizers on Debian slim. The API sends folded text and receives vectors.
- **An alternative to weigh at the Meilisearch upgrade.**
  - Meilisearch's `huggingFace` embedder "runs open-source models directly on your machine". It "downloads the model automatically on first use" and needs no API key.
  - Its docs call it "best suited for self-hosted Meilisearch instances with small, static datasets" ([Meilisearch](https://www.meilisearch.com/docs/capabilities/hybrid_search/how_to/configure_huggingface_embedder)).
  - Against it:
    - It needs the upgrade from our v1.11.
    - Its only multilingual suggestion is `paraphrase-multilingual-MiniLM-L12-v2`.
    - The first-use download from Hugging Face is unreliable from Iran, and the docs don't describe loading a model from a local path.

**Cost [I].**

- Intel and Hugging Face report int8 base-size embedding models at under 10 ms per document on a large server CPU ([Hugging Face](https://huggingface.co/blog/intel-fast-embedding)).
- On our host we estimate 50–150 short texts a second with 2 threads:
  - a 2,000-product shop: under a minute;
  - 150,000 products (100 shops): 20–50 minutes, once;
  - after that, only edited products.
- The model needs about 0.5–1 GB of RAM.
- These numbers must be benchmarked on Arvan hardware before we rely on them.

**Images.**

- For fashion-heavy shops only, image vectors would come from SigLIP 2 ([paper](https://arxiv.org/abs/2502.14786)) or an OpenCLIP image tower, after a licence check.
- jina-clip-v2 is excluded (CC BY-NC).

### 6.4 Jobs and schedules

All jobs follow the existing pattern:

- a `Job` class;
- a lock per shop through `@adonisjs/lock`;
- registration in `apps/api/start/schedules.ts` with a stable id, Tehran time;
- per-shop work under `forEachTenant` on the `raayti_app` role, so row-level security applies.

`audience-rollup` runs on `postgres_admin`, which bypasses RLS (`apps/api/app/services/audience/rollup.ts`). Recommendation jobs do not copy that, and each one gets a two-tenant isolation test.

**A worker of their own.**

- The existing `worker` container runs `queue:work --queue=default,imports,exports,messages` with concurrency 2 (`deploy/compose.yaml`, `apps/api/config/queue.ts`). A nightly neighbour build would hold one of those two slots for hours.
- So recommendation jobs go on a `recs` queue that only a new `recs-worker` service consumes:
  - the same image, running `node ace queue:work --queue=recs`;
  - concurrency 1;
  - CPU and memory limits (1 CPU, 768 MB to start) **[I]**.
- It is one more container, not a new server.

**The night is spread by a dispatcher.**

- Schedules are one cron entry per job id. So `recs-dispatch` runs at 03:30 Tehran and enqueues one delayed job per active shop, spread by `hash(tenant) % 180` minutes. The night's work ends by about 06:30.
- That keeps it clear of the 02:15 `pg_dump` (`deploy/backup/backup.sh`). `cart:purge` (03:00, the scheduler's crond) and `audience-prune` (04:10, the main worker) are short, and they run in other containers.
- An alert fires when one shop's job exceeds 300 s, or when the night's run is unfinished at 07:00.

| Job | Schedule [I] | What it does | Budget [I] |
|---|---|---|---|
| `recs-dispatch` | 03:30 nightly | Enqueues the per-shop jobs, spread over 180 minutes | ≤ 5 s |
| `recs-stats` | Nightly per shop. From Phase 2, the trend score also hourly for T2+ shops with events in the last hour | `product_stats`: pop, sold, buyers, trend, reference price, the frozen `popularity_rank`. Pushes changed ranks to Meilisearch. Flags categories that match the sensitive keyword list | ≤ 5 s per shop |
| `recs-neighbors` (Phase 1) | Nightly per shop; skipped when the inputs are unchanged (`inputs_hash`) | Tier and counts; co_view, co_cart, co_buy with the support gate, LLR and cosine; content lists; the blend → `product_neighbors`, writing only lists that changed; cache tag busts | ≤ 60 s per shop (alert above 300 s); ~1–2 CPU-hours a night at 1,000 shops |
| `recs-content` (Phase 1) | On product save (queued, deduplicated by content hash) | The saved product's content list | ≤ 1 minute from save |
| `recs-rollup` | Every 15 minutes, per shop | Attributes clicks, adds and orders into `rec_daily`; busts the admin report cache | ≤ 20 s in total |
| `recs-prune` | Daily, 05:45 | Deletes `rec_events` older than 90 days, price changes older than 180 days, and dead `product_neighbors` rows | — |

**Writing and busting only what changed.**

- A list is rewritten only when its displayed top 12 changed by at least 2 items, or when it lost an item that is no longer sellable. Time decay reshuffles ranks a little every night; that alone is ignored. This hysteresis keeps write-ahead log volume and table bloat down.
- A changed list busts its product's `recs` tag. The API tag `recs:product:{id}` maps to the web's `t:{slug}:recs:{id}`. `recs` becomes a kind in `StorefrontTagKind` and in the storefront's `isTenantTag` guard. Above 200 changes, the job sends one coarse `t:{slug}:recs` instead.
- The web's revalidation webhook applies `revalidateTag(tag, "max")` to `recs` tags. That is stale-while-revalidate: slightly stale suggestions keep serving while fresh ones render in the background. Next 16 documents that with "max", "users receive stale content while fresh data loads in the background" ([Next.js](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)). Every other tag keeps `{ expire: 0 }` (`apps/web/src/app/internal/revalidate/route.ts`).

**Backups.**

- The nightly `pg_dump` today dumps every table. It gains `--exclude-table-data` for:
  - `product_stats`;
  - `product_neighbors`;
  - `rec_shop_state`;
  - later, any embeddings table.
- They are rebuilt from source data, and `deploy/RUNBOOK.md`'s restore steps gain `node ace recs:rebuild --all`.
- Until that rebuild runs, a product with no rank sorts after the ranked ones, by review count and then id, so listings never break. Price history is source data and stays in the dump.
- At 1,000 shops, `product_neighbors` alone would add about 2 GB to every dump and every off-box copy.

### 6.5 Precomputed tables and caches

| Key | Holds | Store | Lifetime [I] |
|---|---|---|---|
| `product_neighbors` | Lists per product and kind (K = 30, at most 3 kinds) | Postgres | Until a displayed change |
| The product detail (existing) | Plus the neighbour ids per kind | The existing catalog cache, tagged `catalog:product:{id}` and `recs:product:{id}` | Its existing TTL |
| `recs:nb:{tenant}:{pid}` | One product's lists, for the personal endpoint | The `recs` store | 24 hours, busted by the job |
| `recs:deals:{tenant}:{pool}` | The deal pool: ids, honest discount, quality (≤ 500 small rows) | The `recs` store | Until the earliest deal or sale edge, or 10 minutes |
| `recs:prior:{tenant}` | p(c) per card-level category; children with their sellable counts | The `recs` store | 1 hour |
| Candidate features | Categories, brand, price, popularity and stock for at most 3,000 candidate ids | **Not cached**: one SQL query per request (`WHERE id = ANY($1)`) | — |

- **A cache store of its own.**
  - Recommendations use a separate Bentocache store (`cache.use("recs")`) with its own L1 of 16 MB **[I]**.
  - The API's L1 is 64 MB for everything (`apps/api/config/cache.ts`). Revision 1 put whole-shop feature blobs of 0.4–4 MB of JSON there. They would have evicted hot catalog entries, and parsing one on an L1 miss would break the 40 ms budget.
- **No cache of personal responses.** Revision 1 cached responses under `widgets + seeds`. We dropped it, and only shared inputs are cached. The key was unsafe for four reasons:
  - Members send no seeds, so every member of a shop would have shared one key.
  - The cart, the experiment arm and the request id were not in the key.
  - Seeds carry timestamps, so the hit rate would have been near zero anyway.
  - The main Redis writes an append-only file, so personal data would also have reached the disk.
- **No Redis counters.** Impressions go straight into `rec_daily` (§5.3). Under `volatile-lru`, keys with a TTL are the ones that get evicted, so TTL'd counters would have undercounted silently.
- **Redis memory.**
  - The main Redis defaults to `maxmemory 512mb` with `volatile-lru` (`REDIS_MAXMEMORY`, `deploy/compose.yaml`).
  - Recommendation keys stay under about 300 MB at 1,000 shops (§5.6), and every one carries a TTL.
  - We set `REDIS_MAXMEMORY` explicitly to 1 GB before the fleet passes about 300 shops, and watch the eviction count **[I]**.

### 6.6 The real-time visitor profile

**There is no server-side profile of a guest's interests.** The server does hold a pseudonymous visit history (§5.5), but personalization never reads it (decision D8, PR-3). The profile is computed per request from seeds:

- **Guests.** The island POSTs:
  - the browser's list (`{id, at}` × up to 30);
  - the cart's product ids, from the client's own cart cache;
  - the device's purchase list and "not interested" ids;
  - from Phase 1, the recent searches.

  The API does not read the cart again. The cart only adds seeds and exclusions to the shopper's own page, so the client's copy is enough.
- **Members.**
  - The BFF forwards the bearer token. The API reads `recently_viewed_products`, the wishlist, alerts and the last year's order lines in one query.
  - Cart ids come from the client, as for guests.
- **The experiment arm.** The BFF forwards the signed visitor id, as it does for beacons, and the API computes the arm (§7.3).

**The profile is real-time by construction [I].** The browser list and the members' table are written on every product view, so a product viewed one second ago is already a seed. This gives eBay-style freshness without a streaming stack.

**The scoring path** (target p95 ≤ 40 ms in the API):

1. Validate the seeds against the shop (RLS) and drop unknown ids.
2. Build the profile: weights, decay, raw evidence, category and brand affinity (§4.7). This is O(seeds × depth of the tree).
3. Read the prior and the deal pool from the `recs` store, and the neighbour lists of at most 10 seeds.
4. Fetch the candidates' features in one SQL query (at most 3,000 ids).
5. Score each requested widget (§4.8). For a holdout visitor, the scoring still runs, so eligibility is known in both arms.
6. Re-rank (§4.9) with the page-level dedupe, W4 included.
7. **Hydrate cards with `recCards(ids, locale)`.** It follows the listing's card path: `forCard()`, `.preload("deals", preloadDeals)` and the sellable filter.
   - Today's `productCards()` (`apps/api/app/services/shopper_context.ts`) preloads no deals.
   - `ProductTransformer` treats unloaded deals as "no deal" (`apps/api/app/transformers/product_transformer.ts`). So `productCards()` would show W8's curated deals at the wrong price.
   - **The same helper feeds members' recently viewed, wishlist and alert cards today, which therefore show prices without curated deals.** They move to `recCards` in Phase 0.
   - A test asserts that a curated deal's price reaches W8.
8. Return, per widget:
   - the items;
   - a `source` (personal, or the fallback level);
   - reason codes (`viewed`, `price_drop`, `similar_to:{id}`, `in_category:{id}`, `on_sale`, `trending`, `new`).

   Once per response, it also returns the `request_id`, the `variant` and `eligible`.

### 6.7 API endpoints

| Endpoint | Caller | Auth | Caching | Phase |
|---|---|---|---|---|
| `GET /api/v1/products?sort=popularity\|trending` (`popularity` answers `ranked_by`; `trending` for rails) | Web cached loaders, BFF | Public | Web shell | 0 (`trending`: 2) |
| `POST /api/v1/storefront/recs/personal` | Web BFF only | Signed like the beacons (`StorefrontBeaconMiddleware`); bearer for members; Caddy returns 404 on the public API host, as for visits | None (private) | 0 |
| `POST /api/v1/storefront/rec-events` | Web BFF (`/api/visit`) | Signed beacon | — | 0 |
| The product detail payload gains `similar_ids`, `also_viewed_ids` and `goes_with_ids`, with sources | Web cached loader | Public | The existing product cache, plus the `recs:product:{id}` tag | 1 |
| `GET /api/v1/storefront/recs/cart` (cart, and later the order confirmation) | Cart page (live) | Cart cookie / bearer | None | 1 (order: 2) |
| `GET /api/v1/admin/reports/recommendations` (+ `/widgets`, `/products`) | Admin | Owner | Admin cache tag, busted by `recs-rollup` | 0 (card), 1 (page) |
| `GET\|PATCH /api/v1/admin/recommendations/settings`, `…/categories/:id` | Admin | Owner | — | 1 |
| `GET /api/v1/admin/recommendations/explain/:productId` | Admin | Owner | — | 1 |
| `GET\|PATCH /api/v1/account/recommendation-preferences`, `POST\|DELETE …/hidden/:productId` | Web BFF | Member | — | 1 |

Revision 1 planned a separate `GET /storefront/recs/products/:id`. The product detail already carries `related_product_ids` (`apps/web/AGENTS.md`, "Known API gaps"), so the neighbour ids join it instead. That saves a call on a product-page cache miss, and it needs no new `LAZY_TENANT_PATHS` route.

The admin `PATCH` endpoints follow the repo's settle-then-persist rule: a same-value write is a no-op (`AGENTS.md`).

House rules every new or changed endpoint follows (`apps/api/AGENTS.md`):

- Each response shape is a named OpenAPI component, and each endpoint has a Japa functional test that calls `assertAgainstApiSpec()`.
- A cached endpoint gets the four cache tests: cold miss, warm hit, fresh data after a tag bust, and the spec check. For the product detail, the new `recs` tag joins those tests.
- A new API cache tag is mapped to the web's `recs` kind in `storefront_revalidate/tags.ts`. Without that mapping the storefront never hears about changes.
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
   - Personal data never enters a cache scope or a shared cache key. The existing lint `raayti/no-request-api-in-cache` covers the server side.
   - The island calls `POST /api/recs`, a route handler, with `PRIVATE_NO_STORE`. Seeds travel in the request body, never in a URL, so no access log sees them: not Caddy's, and not a CDN edge's.
3. **Every personal section has a public fallback** rendered in the shell, under the fallback's own title.
   - The island swaps in the personal variant only when it meets the widget's minimum (§4.1) **and fills the fallback's item count**. Otherwise the fallback simply stays.
   - The header's extra slots (the subtitle and the "Why am I seeing these?" link) are reserved in both variants. So a swap cannot shift the layout, and first-time visitors see a complete page.
4. **One request per page view.**
   - The page knows its personal sections from the published design, so it passes the list to one client provider.
   - The provider sends a single batched POST, keyed in React Query by (page, widgets, seeds). Recently viewed (W4) rides the same request, which replaces its separate `?ids=` lookup.
   - Timing: right after hydration when a personal section is above the fold. Otherwise, when the first one comes within 400 px of the viewport (Shopify's Dawn uses the same margin).
5. **Who doesn't request at all:**
   - a guest with no seeds;
   - a crawler;
   - a member who switched personalization off.

   First-time visitors therefore cost the server nothing.
6. **Live pages render personal widgets on the server**, with no island: the cart, the checkout success page and the account pages (`instant = false` already).
7. **Edit mode.** In the Composer's frame, a personal section renders a deterministic sample built from public data, as `homeRecent()` does today.

**The "no-flash" step (Phase 0) [I].**

- **The problem.**
  - The deals band sits near the top of the home page. Returning visitors would see the merchant's band replaced by a personal one.
  - On a 1.6 Mbps connection they would also download both lists' images.
- **The fix.**
  - A tiny inline head script sets `data-recs="1"` on `<html>` when the browser list has at least 2 entries.
  - CSS then shows a same-size skeleton instead of the fallback in personal slots, for at most 600 ms.
  - The fallback's images load lazily, unless the slot holds the page's LCP image: lazy-loading the LCP image would slow it ([web.dev](https://web.dev/articles/lcp-lazy-loading)). A lazy image under a hidden skeleton never downloads, so seeded visitors don't pay for both lists' images.
- **Fair to the experiment.** Both arms get the same skeleton and the same timing; only the content differs.
- **Prerequisite.** Our CSP sets only `frame-ancestors`, so an inline script is allowed today. `<html>` then needs `suppressHydrationWarning`, the same pattern theme scripts use.
- **Limit.** The script can only see the browser's list. A member whose history lives only on the server (on a new device) still sees the swap.
- **Guardrail.** Home LCP p75 for seeded visitors stays within +50 ms. If the band is the LCP element and that fails, personal deals move to the 2×2 card below the first screen.

**The request budget.**

- A returning shopper with a cart costs **at most 2 uncached API calls per page view**:
  - the session hole's `GET /cart`, which exists today;
  - the batched recommendations POST, which absorbs the recently-viewed lookup it replaces.

  `apps/web/docs/performance.md` §10.1 counts the same 1 + 1 today.
- The POST carries the cart's product ids from the client's cache instead of making the API read the cart again.
- W9 stays off the product page until its cost there is measured.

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
    B->>B: Paint the cached shell; seeded visitors see same-size skeletons in personal slots
    B->>B: Hydrate and read browser history (no seeds: stop)
    B->>W: POST /api/recs (page, widgets, seeds, cart ids)
    W->>A: POST /storefront/recs/personal (signed, visitor id, bearer if member)
    A->>C: Prior, deal pool, neighbour lists (cached); candidate features (SQL)
    A-->>W: Widgets with cards, reasons, request_id, variant, eligible
    W-->>B: 200, private, no-store
    B->>B: Personal content if it fills the slot, else the fallback
    B->>W: sendBeacon: clicks now; impressions, adds and arm on page hide
```

**Latency budgets [I].**

| Step | Budget |
|---|---|
| Cached shell | Unchanged (home TTFB ≈ 9 ms from cache, `performance.md`) |
| JavaScript added by the island | ≤ 6 KB gzip (the rail components are reused). Hydration INP is already the weak spot |
| BFF's own work in `/api/recs` | ≤ 10 ms |
| API personal endpoint | p95 ≤ 40 ms, p99 ≤ 100 ms (≤ 6 widgets, ≤ 30 seeds) |
| BFF → API timeout | 300 ms. On timeout the response is empty and the fallback stays |
| Uncached API calls per page view | ≤ 2 for a returning shopper with a cart |
| Layout shift from personal sections | 0 (reserved slots, swap only when full) |

**Logs.** Seeds never appear in a URL (rule 2). The guest `/api/products?ids=` reads remain on pages without personal sections. For them, the Caddy log filter that deletes the `ids` parameter still ships (§8.1).

### 6.9 Composer sections

| Section | Pages and zone | Settings (existing field kinds only) | Public fallback in the shell | Phase |
|---|---|---|---|---|
| `deals_rail` (+setting) | home `main` | Existing `title`, `count` (4–16), `countdown` + `personalize` (toggle; default on, reaching a shop only through the rollout in §7.3; the merchant's own choice always wins) | The band exactly as today | 0 |
| `offer_grids` (+settings) | home `main` | Existing `max_grids` (1–4) + `personalize` (toggle), `keep_shopping` (toggle, default on), `deals_card` (toggle, default on), `price_band` (toggle, default on; Phase 2) | Today's cards | 1 |
| **`for_you_rail`** (new) | home `main` (product `rails` later) | `source` (select: browsing \| trending_categories \| picked), `title`, `count` (6–24, default 12), `fallback` (select: best_selling \| newest) | The chosen public rail under its own title | 1 (browsing), 2 (others) |
| `pdp_related` (+setting) | product `rails` | `source` (select: auto \| also_viewed) | Public | 1 |
| **`pdp_bought_together`** (new) | product `rails` | `title`, `count` (2–8, default 4) | Public; hides when empty | 1 |
| `best_sellers` (+setting) | home `main` | Existing `title` and `count` (3–9) + `rank` (select: best_selling \| trending, default best_selling), with a default title per rank | Public | 0 (`trending`: 2) |
| `category_rail`, `cat_ranked` | home; listing `landing` | `popularity` now means best selling; these rails' sort options gain `trending`. A listing's `default_sort` never offers it (§4.3) | Public | 0 (`trending`: 2) |

Composer rules that apply ([`packages/composer/AGENTS.md`](../packages/composer/AGENTS.md), [`apps/web/docs/composer.md`](../apps/web/docs/composer.md)):

- **Registration.** A new type needs a `SectionDefinition`, its key in the zone's `accepts`, and a renderer in `registry.ts`. `registry.test.ts` fails until all three exist.
- **The island gets plain props.** The server renderer reads the section's settings and passes plain values to the client island, because no `"use client"` module outside the editor may import `@raayti/composer` (lint `raayti/composer-client-import`).
- **Copy** goes into `messages/composer/{fa,en}/sections-*.json`.
- **Build.** Rebuild the package with `pnpm --filter @raayti/composer build`.
- **The default composition gains no section in Phases 0–1.**
  - A `personalize` setting changes no parity screenshot. A fresh browser has no seeds, so it sees the fallback, which is today's section.
  - The best-seller data change (W15) does change rail contents. The parity baseline is recaptured deliberately in Phase 0.
- **`for_you_rail` joins the default home** in one deliberate parity update, after its holdout read is non-negative.

### 6.10 Admin: controls and analytics

**Controls** (owners only; toggles use `useSettleMutation`):

- **Marketing → Recommendations** (Phase 1):
  - A master switch for personal recommendations on this shop.
  - Exclusions: products, categories and tags that are never recommended (gift cards, samples, spare parts).
  - **Sensitive categories (Q4).**
    - Shops don't share a category tree, so the platform's default list is a list of keywords (fa and en) matched against the shop's category names. Matching categories are flagged automatically from Phase 0.
    - The merchant can flag more. Unflagging an automatic match needs a confirmation that explains the effect. A dedicated baby-goods shop, for example, would otherwise lose personalization across its whole catalog (§8.1, PR-7).
  - "This shop sells mainly to children" → personalization off by default.
  - **Explain:** pick a product and see each of its neighbour lists with scores, distinct-visitor support, gate status and source (picked, co-view, co-purchase, content). This is the tool for trust and debugging. There is no per-shopper explain view, by design.
- **Product editor:**
  - "Similar picks" (= upsells) and "Goes with" (= cross-sells), each up to 10 and ordered by drag and drop (the house rule).
  - An "Also show automatic suggestions" switch, as Shopify offers.
- **Category editor:** card headline (fa/en), card image, price-band threshold and the sensitive flag.
- **Audience:** a note that visits from the owner's own browser are not counted (§5.4).

**Analytics → Recommendations** reuses the report chrome in `apps/admin/src/views/analytics/components/*`. It shows descriptive numbers for the shop and the measured gain for the platform, never a per-shop lift computed from noise:

- **Stat cards:**
  - recommendation clicks;
  - viewable CTR;
  - orders that included a recommended product (direct and assisted, never summed). The label says "involved a recommendation", and a note says that many of these orders would have happened anyway (§7.2);
  - **the measured gain across all shops** (pooled holdout, §7.3), labelled as a platform figure.
- **A daily series:** impressions, clicks and orders that involved a recommendation.
- **A table per widget:**
  - impressions, CTR and add-to-cart rate;
  - orders that involved the widget;
  - **fallback share** ("60% of 'For you' showed best sellers: your shop needs more data").
- **A shop-level gain only above the minimum sample** (§7.3). Below it, the card says "Not enough visits yet for a shop-level estimate" and shows the platform figure instead.
- **A "data maturity" card** showing the shop's tier and what unlocks next, e.g. "'Also viewed' turns on for a product once 3 different visitors have viewed it together with another product".
- **Top lists:** the most clicked recommended products.
- **A freshness chip** with the last rollup time.

### 6.11 Multi-tenant isolation and per-shop limits

**Isolation.**

- Every new table has `tenant_id` and FORCE RLS.
- Jobs run per shop under `forEachTenant` on the `raayti_app` role, each with a two-tenant isolation test (§6.4). Any fleet-level read (the platform console) uses `postgres_admin` and returns aggregates only.
- Every recommendation query also states `tenant_id = $1`. This is defence in depth, and it also helps the planner.
- Cache keys and Redis keys include the tenant id, and web tags are per shop.
- **Shared across shops:** model weights (read-only), tuning values, and bandit priors per tier (aggregates).
- **Never shared:** products, visitors or behaviour (decision D14).

**Limits [I].**

| Limit | Value |
|---|---|
| Seeds per request | 30 viewed products (guests), 50 (members), plus 8 recent searches |
| Personal widgets per request | 6, plus W4 |
| Candidates scored per request | 3,000 |
| Stored neighbours per product and kind | 30 |
| Nightly job time per shop | 60 s soft, 300 s alert; one run per shop at a time |
| Click beacons | 60 per visitor per minute, plus the existing per-address budget |
| Personal endpoint | Rate-limited per visitor and per address at the BFF |

---

## 7. Evaluation and experimentation

### 7.1 Offline harness (Phase 1)

**The tool.** A command, `node ace recs:eval --tenant <slug> --strategy <name> --split <date> --horizon 14d`, writes JSON and a markdown table. It runs weekly on real shops and reports aggregates only.

**Split by time.** Train on data up to T, test on the next 7–14 days. Random splits and leave-one-out leak the future ([Ji et al., TOIS 2023](https://arxiv.org/abs/2010.11060)).

**Tasks:**

- **Next view.** For each test visit and each position t ≥ 2, query with the view at t−1 (or the last 3 views) and predict the view at t. This covers W1, W2 and W9. Views reached through a recommendation click are never targets: the live recommender caused them (§4.4).
- **Hidden basket item.** Hide one product of a test order and predict it from the others. This covers W3, W12 and W13.
- **Next 7 days.** Predict the products and categories viewed in the next 7 days from the history before T. This covers W8, W6, W10 and W11.

**Metrics.** We rank the full catalog, because sampled metrics can disagree with exact ones ([Krichene & Rendle, KDD 2020](https://arxiv.org/abs/1912.02263)), and with 5,000 items full ranking is cheap.

- HR@10 and NDCG@10.
- Catalog coverage.
- The mean popularity percentile of what we recommend (popularity bias).
- Intra-list diversity.

**Small samples [I].**

- Every metric comes with a bootstrap 95% interval over test events.
- A shop counts toward its tier's average only when it has at least 200 test events for that task. Smaller shops are listed but not averaged. Macro-averaging the noise of tiny shops would hide real differences.

**Baselines in every run:**

- decayed popularity;
- same category by popularity (today's fallback);
- attributes and title words (§4.5);
- Meilisearch "more like this" (§4.5);
- co-view;
- the hybrid (sweep k);
- Amazon's z-score variant;
- from Phase 3, embeddings and EASE.

**What the harness decides:**

- the content source (attributes or Meilisearch);
- whether W10 and W11 ship (Phase 2);
- the embedding gate (§6.3);
- EASE and STAN (Phase 3).

**A planted-structure generator.** Spin data is synthetic and has no real co-view structure. So a dev command plants clusters of co-viewed products and complement pairs inside noise. Each planted pair has at least 3 distinct planted visitors; each control pair has one visitor who repeats it across visits. CI tests then check that:

- the pipeline recovers at least 90% of the planted pairs in its top 10;
- it returns none of the single-visitor control pairs;
- the false-pair rate on random control pairs stays under 1% (this sets τ, §4.4).

This tests the pipeline, not the quality.

**Caution.** Offline wins can invert online. At swissinfo, "most popular" was best offline and worst online ([Garcin et al., RecSys 2014](https://infoscience.epfl.ch/record/210409)). The harness is a filter, not a verdict.

### 7.2 Online metrics and attribution

**The decision metric is incremental and per visitor (decision D15).**

- **Population: eligible visitors.** These are the visitors for whom the personal endpoint would personalize at least one widget (`rec_eligible`), counted the same way in both arms.
  - This is a triggered analysis: visitors the change could not affect only add noise ([Kohavi, Tang & Xu 2020, ch. 20](https://www.cambridge.org/core/books/abs/trustworthy-online-controlled-experiments/triggering-for-improved-sensitivity/DE6D8D3C58A6D75CA990615476EB22AF)).
- **Unit: the visitor**, the same unit we randomize, over the whole experiment window.
- **Primary:** the share of eligible visitors who add something to the cart (from `analytics_sessions.cart_adds`).
- **Must not harm, and primary once pooled volume allows (§7.3):** orders per eligible visitor and revenue per eligible visitor.
- **Which widget got the click doesn't matter.** Every add, order and toman of an eligible visitor counts. So sales that would have happened anyway, and clicks that one rail takes from another, cancel out between the arms.

**Diagnostics, never decisions:**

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
  - **Even same-visit attribution overstates the effect.** In Amazon's logs, at least 75% of recommendation click-throughs would likely have happened anyway (§2.1). So these numbers are labelled "involved a recommendation", never "caused by" or "revenue from".
- **Clicks alone are not the goal.** Amazon prefers down-session value to clicks, because click-optimizing promotes content that isn't relevant to the shopping mission ([Kanase et al.](https://ceur-ws.org/Vol-3303/paper3.pdf)).

### 7.3 Experiments with small per-shop traffic

**Per-shop A/B testing is out of reach for small shops.** The rule n ≈ 16·σ²/δ² per arm assumes a 50/50 split (α = 0.05, power 0.8; [Kohavi et al. 2009](https://link.springer.com/article/10.1007/s10618-008-0114-1)). Our 90/10 split needs about 2.8 times the visitors:

| Metric per eligible visitor (baseline [I]) | Relative lift to detect | Eligible visitors needed (90/10 split) | One shop at 100 eligible visitors a day | Pooled at 9,000 a day |
|---|---|---|---|---|
| Add-to-cart rate (10%) | +20% | ≈ 19,600 | ≈ 196 days | ≈ 2 days (run 14) |
| Add-to-cart rate (10%) | +10% | ≈ 78,500 | ≈ 785 days | ≈ 9 days (run 14) |
| Order rate (3%) | +20% | ≈ 70,500 | ≈ 705 days | ≈ 8 days (run 14) |
| Order rate (3%) | +10% | ≈ 282,000 | ≈ 2,800 days | ≈ 31 days |

The sample sizes are computed from the formula **[I]**. The pooled column assumes, for example, 300 shops with 30 eligible visitors a day each.

**What we do instead:**

1. **A per-visitor holdout, from Phase 0.** 10% of eligible visitors get the fallback, which comes from the same response (§6.6).
   - **Assignment:** `bucket = HMAC(salt_e, experiment_id + ":" + visitor_id) mod 100`.
     - `salt_e` is a dedicated per-experiment secret, not `APP_KEY`, so rotating the app key never reshuffles the arms.
     - The subject is the visitor id for the whole experiment, even after sign-in. Switching to the customer id at sign-in would flip a visitor's arm.
     - A member on two devices counts as two units, which is acceptable **[I]**.
   - **GPC and DNT.** Visitors who send these signals get a session-only cookie (`apps/api/AGENTS.md`), so they would be re-randomized every session. They always get the treatment and are left out of the analysis.
   - **Both arms log impressions**, the holdout's fallback included, so the diagnostics compare like with like.
   - **The cost of safety.** A 90/10 split needs ≈ 2.8× the traffic of a 50/50 split for the same precision **[I]**. That is acceptable for an always-on safety measurement.
2. **Rollout, with your consent (Q3).**
   - Personal mode reaches shops through a platform flag: a random 20% of shops first, stratified by tier, then the rest after two weeks if the guardrails and the sample-ratio check hold.
   - Shops you mark as selling mainly to children are skipped (Q6). Merchants can always switch personal mode off.
   - This is what makes a pooled read possible at all. Revision 1 left the new section out of the default composition and `personalize` off by default, so only a few self-selected merchants would ever have turned it on.
3. **Analysis, pooled across shops.**
   - Visitor-level means per arm, stratified by shop. The per-shop differences are pooled with inverse-variance weights.
   - A ratio metric whose unit is not the visitor, such as revenue per order or CTR per impression, gets its variance from the delta method ([Deng, Knoblich & Lu, KDD 2018](https://arxiv.org/abs/1803.06336)). Treating one visitor's page views or sessions as independent understates the variance.
   - **A sample-ratio-mismatch check on every read.** A chi-square test compares the observed split of eligible visitors with 90/10. At p < 0.001 the read stops until the cause is found. It is the cheapest detector of assignment and logging bugs ([Fabijan et al., KDD 2019](https://www.microsoft.com/en-us/research/articles/diagnosing-sample-ratio-mismatch-in-a-b-testing/)).
   - Runs last at least 14 days, to cover two weekly cycles.
   - **CUPED is out of scope until we measure it.** CUPED reduces variance with a pre-period metric ([Deng et al. 2013](https://exp-platform.com/cuped/)). Most eligible visitors are new or nearly new, so we first check how well a pre-period metric predicts the outcome.
4. **Per shop: descriptive numbers.**
   - A merchant sees the shop's own clicks, CTR and attributed orders, plus the pooled platform estimate.
   - A shop-level gain is shown only with at least 2,000 eligible visitors in the holdout arm (about 20,000 in all) **[I]**. Even then its 95% interval is about ±14% (relative) on a 10% add-to-cart rate. Below that, nearly every interval would run from a large loss to a large gain, and a merchant would read noise as harm.
5. **Interleaving for changes that only reorder items within one rail (Phase 2, on demand).**
   - Team-draft interleaving merges two rankers into one list and credits each click to the ranker that contributed the item.
   - It is reported to need 10–100× fewer users ([Spotify](https://confidence.spotify.com/glossary/interleaving); [DoorDash survey](https://careersatdoordash.com/blog/doordash-experimentation-with-interleaving-designs/)).
   - It is not valid for whole-experience changes.
6. **Bandits for card choice (Phase 3).** See §4.11.

**Decision rule.** Keep a widget on by default when all of these hold:

- the primary metric's 95% interval excludes zero;
- orders and revenue per eligible visitor show no harm (the lower bound is above −5% relative **[I]**);
- every guardrail holds;
- the sample-ratio check passes.

Use a fixed horizon, with no peeking.

### 7.4 Guardrails

| Guardrail | Threshold [I] |
|---|---|
| Orders and revenue per eligible visitor (pooled) | No drop beyond noise in the treatment arm |
| Sample ratio among eligible visitors | No mismatch (p ≥ 0.001) |
| Web Vitals on home and product pages, read from our own beacons (tagged with "personal sections present") | LCP p75 within +50 ms; CLS from personal sections = 0; INP no worse |
| Cart page, mobile LCP | Back under 1,700 ms. It regressed to 2,496 ms on a suggestion-rail image (`performance.md` §11.3) |
| Personal endpoint | p95 ≤ 40 ms, errors < 0.5% |
| Uncached API calls per page view | ≤ 2 for a returning shopper with a cart |
| Empty-section rate, fallback rate | Tracked per tier. A jump means data or filter bugs |
| "Not interested" rate | Alert on a jump. It signals creepiness or noise |
| Staff exclusion | No visit from a staff device reaches Audience (a test) |
| Privacy | No personal data in any shared cache: a shell-probe assertion in CI |

---

## 8. Privacy, consent, transparency and shopper controls

### 8.1 Principles (requirements for the implementation)

Gartner found that 38% of customers would stop doing business with a brand whose personalization felt "creepy" ([Gartner 2019](https://www.gartner.com/en/newsroom/press-releases/2019-03-11-gartner-survey-shows-brands-risk-losing-38-percent-of)). Personalized ads also work better when data collection is overt, and backfire when it is covert ([Aguirre et al. 2015](https://researchportal.bath.ac.uk/en/publications/unraveling-the-personalization-paradox-the-effect-of-information-/)). Hence:

| # | Rule |
|---|---|
| PR-1 | **Shop-scoped only.** Every signal, profile and list belongs to one shop under RLS. No cross-shop profile, no shared identifier, no "network" signals. The "Why" sheet says so. |
| PR-2 | **Minimal data.** Product-level events only. No IP, raw user agent, location or free text in recommendation data. Search queries are used once to map categories and never stored; search terms are kept only as shop-level aggregates (Phase 2), with phone-number-like and email-like terms dropped at ingest. |
| PR-3 | **No server-side profile of a guest, and a stated purpose limit.**<ul><li>A guest's personal widgets are computed per request from the list their own browser keeps.</li><li>The server does hold a pseudonymous history. The 13-month visitor cookie links 90 days of pageviews, which from Phase 0 carry a product id.</li><li>That history is used only for shop-level aggregates (co-views, popularity) and for experiment outcomes. It is never used to personalize what one visitor sees.</li><li>`rec_events` stores no visitor hash and is kept 90 days.</li><li>The purpose limit is written into `apps/api/AGENTS.md` (§8.5).</li></ul> |
| PR-4 | **Transparency.** Every personal widget names its source in its title or subtitle. Each has a "Why am I seeing these?" sheet, and the shop's privacy page gets a "Recommendations" paragraph. |
| PR-5 | **Controls.** Personalization on/off, pause history, clear all, remove one, and "not interested" (§8.2). |
| PR-6 | **Erasure.** Deleting an account purges the customer's recommendation events, history and preferences (§5.5). |
| PR-7 | **Sensitive categories are never personalized.**<ul><li>From Phase 0, a platform keyword list (fa and en) flags categories automatically: health and medicine, sexual wellness and intimate apparel, pregnancy and baby, religious items, weight loss and mental health.</li><li>Merchants add their own flags in Phase 1, and can unflag an automatic match only after a confirmation (§6.10).</li><li>Flagged categories are never a signal, and never appear in "Related to items you viewed", Deals for you or the cards. They stay allowed in public rails such as best sellers.</li><li>Target's pregnancy predictions are the cautionary tale: they caused a backlash, and Target then disguised the inference rather than stop ([Duhigg 2012, via KDnuggets](https://www.kdnuggets.com/2012/02/how-companies-learn-your-secrets.html)).</li></ul> |
| PR-8 | **Children.** A shop marked as mainly for children has personalization off by default, and the Phase 0 rollout skips it. This is the ICO Children's Code pattern ([Standard 12](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/12-profiling/)). |
| PR-9 | **Shared devices.** Personal results never sit in a shared cache. Titles never reveal anything embarrassing. The home's personal rows can be hidden. |
| PR-10 | **Honest deals, no personal prices.**<ul><li>"Deals for you" only re-ranks public discounts.</li><li>Prices are entered by the merchant, so we check them. A discount counts only against the product's lowest price in the 30 days before the discount began, and a product whose regular price rose in that window is dropped (§4.8).</li><li>No title may suggest a personal price; a test enforces it (§8.2).</li></ul> |
| PR-11 | **Messaging.** Recommendations go by SMS or email only to explicit opt-ins (`product_alerts` already carries tokens). |
| PR-12 | **No compulsive patterns.** Rails end, there is no infinite feed and nothing autoplays, and countdowns show only real deadlines. The EU's Digital Fairness Act proposal targets addictive design ([Osborne Clarke](https://www.osborneclarke.com/insights/proposed-eu-digital-fairness-act-targets-addictive-design-dark-patterns-and-unfair)). |
| PR-13 | **GPC and DNT.** Already honoured with a session-only cookie. Those visitors' events stay session-scoped, they are left out of experiment analysis, and on-device personalization still works because nothing is stored. |
| PR-14 | **Logs.** Seed lists travel in POST bodies and never reach an access log (§6.8). |
| PR-15 | **Consent mode (future).** For a shop that serves EU residents, guest personalization stays off until opt-in, with equally prominent buttons. |

### 8.2 Shopper controls and microcopy

| Control | Guests | Members | fa | en |
|---|---|---|---|---|
| Why sheet (link on each personal section; Phase 0) | ✓ | ✓ | «چرا این‌ها را می‌بینم؟» | "Why am I seeing these?" |
| Why sheet body | ✓ | ✓ | «این پیشنهادها بر اساس کالاهایی است که در همین فروشگاه دیده‌اید یا به سبد افزوده‌اید. فعالیت شما با فروشگاه‌های دیگر به اشتراک گذاشته نمی‌شود.» | "These are based on items you viewed or added to your cart in this shop. Your activity isn’t shared with other shops." |
| Why sheet, deals line | ✓ | ✓ | «قیمت‌ها و تخفیف‌ها برای همه یکسان است؛ فقط ترتیب نمایش بر اساس بازدیدهای شما انتخاب می‌شود.» | "Prices and discounts are the same for everyone. Only the order is chosen from your views." |
| Price-drop badge (W8) | ✓ | ✓ | «ارزان‌تر از زمان بازدید شما» | "Cheaper than when you viewed it" |
| Not interested (per card; Phase 1) | Device | Account | «به این علاقه ندارم» | "Not interested" |
| Confirmation toast | ✓ | ✓ | «دیگر از این کالا برای پیشنهادها استفاده نمی‌کنیم» | "We won’t use this item for recommendations anymore" |
| Personalization switch (Phase 0 on the device, Phase 1 in the account) | Device | Account | «پیشنهادهای شخصی‌سازی‌شده» | "Personalized recommendations" |
| Switch hint | ✓ | ✓ | «اگر خاموش باشد، فقط پرفروش‌ها و کالاهای تازه را می‌بینید.» | "When off, you’ll see best sellers and new arrivals only." |
| Pause history (Phase 1) | Device | Account | «ثبت بازدیدها را متوقف کن» | "Pause view history" |
| Clear all (exists) | ✓ | ✓ | «پاک کردن همه» | "Clear all" |

- **The confirmation toast** mirrors Netflix's "won't be used for recommendations" message, which tested well with NN/g. Feedback must apply immediately ([NN/g](https://www.nngroup.com/articles/recommendation-guidelines)).
- **A copy test (Phase 0).**
  - Every personal-widget string in `apps/web/messages/bazaar/{fa,en}` and `apps/web/messages/composer/{fa,en}` is checked against a short list of phrases that promise a personal price or exclusivity: «مخصوص شما», «ویژهٔ شما», «فقط برای شما», "exclusive", "just for you".
  - The test fails on any match.
  - In personal mode the deals band always shows the platform's tested title. A merchant's own band title applies only to its normal mode.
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

    These map to PR-2, PR-3, PR-4, PR-5 and PR-6.
- **Consumer protection.** Inflating a base price and then announcing a discount is reported as a breach of Art. 7 of the Consumer Rights Protection Law, and online violations are actively monitored ([Aftab News](https://aftabnews.ir/fa/news/491608/فریب-مشتریان-با-حراج-جمعه-سیاه); [Mehr](https://www.mehrnews.com/news/6753085/چرا-تخفیف-در-ایران-معنای-واقعی-ندارد)). Hence PR-10 and its 30-day check: our scorer must never reward the very practice the law forbids.
- **SMS.** CRA resolution 3-270 bans promotional SMS without the subscriber's prior permission ([Entekhab](https://www.entekhab.ir/fa/news/866838/ارسال-پیامک-تبلیغاتی-و-اطلاع-رسانی-بدون-اجازه-ممنوع-است)). Hence PR-11.
- **The comprehensive data-protection bill.**
  - The cabinet approved it on 23 Tir 1403 (July 2024), and it went back to commission by October 2024 ([Tabnak](https://www.tabnak.ir/fa/news/1266116/بازمانده-دولت-دوازدهم-مامور-اجرای-لایحه-رازآلود-در-دولت-چهاردهم)).
  - We found no evidence that it has been enacted. **Re-check rc.majlis.ir before launch.**
- **eNamad.** We found no privacy or personalization obligation in the eNamad requirements ([Zoomit guide](https://www.zoomit.ir/howto/178304-how-to-register-for-enamad/)). That is an absence of evidence, not proof.
- **Product implication [I].** The Iranian floor is thin, so we design to the stricter EU bar (§8.4). It future-proofs us, and visible controls set Raayti shops apart: Digikala's public privacy notice describes no recommendation controls ([Digikala Mag](https://www.digikala.com/mag/حریم-خصوصی/)).

### 8.4 GDPR and the EU as the reference bar

| EU rule | What it would require | Our design |
|---|---|---|
| Lawful basis: legitimate interest ([EDPB Guidelines 1/2024 v2](https://www.edpb.europa.eu/system/files/2026-11/edpb_guidelines_202401_legitimateinterest_v2_en.pdf)) | A balancing test and an easy objection | First-party, same-shop recommendations; the personalization switch; transparency |
| ePrivacy: trackers that pick products from browsing need prior consent ([CNIL](https://www.cnil.fr/fr/cookies-et-autres-traceurs/regles/cookies/FAQ?lang=en)) | Consent for guest personalization | PR-15 consent mode, for EU-facing shops only |
| Art. 22, automated decisions ([WP251 commentary](https://www.twobirds.com/insights/2017/global/article-29-working-party-guidelines-on-automated-decision-making-and-profiling)) | Ordinary recommendations usually aren't "significant"; differential pricing can be | No personalized prices (PR-10) |
| DSA Art. 27: explain the recommender's main parameters ([Freshfields](https://www.freshfields.com/en/our-thinking/blogs/technology-quotient/dsa-decoded-10-algorithmic-transparency-under-the-dsa-102mgg8)) | An explanation and the user's options | The "Why" sheet and the switch. A single-seller shop is probably not a "platform", but we copy the pattern |
| Omnibus Directive ([Baker McKenzie](https://connectontech.bakermckenzie.com/?p=951); [iubenda](https://www.iubenda.com/en/blog/obligations-when-announcing-a-price-reduction-understanding-the-omnibus-directive)) | Disclose personalized prices; announce a reduction against the lowest price of the prior 30 days | No personalized prices; W8 measures every discount against the 30-day lowest price (PR-10) |
| Children (ICO Standard 12) | Profiling off by default | PR-8 |

### 8.5 Documents and policies to update (Phase 0)

- **`apps/api/AGENTS.md`, "Audience analytics → Privacy model".**
  - Today it says members are linked "solely for the guest / member split".
  - Three changes extend that purpose: the product id on product pageviews, its use for co-view and popularity aggregates, and the use of a member's own history for their personal widgets.
  - The section must record:
    - the purpose limit (PR-3);
    - PR-2 and PR-13;
    - the exclusion of staff devices;
    - the 90-day retention of `rec_events`.
- **The shop's privacy page**, if Raayti provides a template (Q5): a Recommendations paragraph covering purposes, signals, retention, controls, and no sharing across shops.
- **The admin:** a short merchant-facing explanation next to the personal-mode switch and, in Phase 1, the Recommendations settings.
- **The merchant terms (Q3):** a line saying that personal mode may be switched on for a random share of visitors and measured against a holdout, with results pooled across shops.

---

## 9. Roadmap

```mermaid
flowchart LR
    P0["Phase 0: data hygiene, real best sellers, price history, Deals for you, holdout measurement"] --> P1["Phase 1: personal cards, product-page relationships, Related to your views, cart, controls, harness"]
    P1 --> P2["Phase 2, on data: price band, trending, empty states, shortcuts, exploration"]
    P2 --> P3["Phase 3, on evidence: embeddings, EASE, STAN, card bandit, semantic search, images"]
    Q34{{"Owner: Q3 rollout, Q4 sensitive list"}} -.-> P0
    Q1{{"Owner: Q1 embedding runtime"}} -.-> P3
```

Effort is in engineer-days with coding agents **[I]**. The estimates include the house rules for every new surface:

- every new or changed endpoint: a named OpenAPI component, Japa tests with `assertAgainstApiSpec()`, cache tests where cached, and SDK codegen;
- every Composer change: a registry entry, its parity test and, where needed, a deliberate parity recapture.

Phases 0 and 1 together are about 46–53 days, roughly ten weeks for one engineer.

### Phase 0: groundwork and Deals for you (≈ 18–21 days)

| Item | Days |
|---|---|
| **P0.1 Data hygiene.** <ul><li>The product id in product-page beacons, checked at ingest. Beacons without it are resolved from the raw path before normalization; a `/product/123` test covers the case.</li><li>`analytics_events.product_id`, with a partial backfill.</li><li>The staff-device cookie set at the Composer handoff. Beacons from that browser are dropped at `/api/visit`, and its orders are stamped `orders.placed_by_staff`.</li><li>The sensitive-category keyword list and its automatic flags (Q4).</li></ul> | 3 |
| **P0.2 Real best sellers (W15).** <ul><li>`product_stats` and `recs-stats`: distinct buyers, real order statuses, no staff orders, and the nightly `popularity_rank` snapshot for paginated sorts.</li><li>`popularity` answers `ranked_by`; honest rail titles; the default template's label.</li><li>The Meilisearch tie-break, as a rehearsed one-off reindex.</li><li>The `recs-worker` service, the dispatcher, the backup exclusions and the RUNBOOK rebuild step.</li></ul> | 4 |
| **P0.3 Price history.** `product_price_changes` and its three writers; the 30-day reference price; the exclusion when a regular price was raised. | 2 |
| **P0.4 The personal endpoint and the island.** <ul><li>`POST /storefront/recs/personal`: signed, members by bearer, the salted visitor-level holdout, `eligible`.</li><li>`recCards` with deals preloaded. This also fixes the deal prices on members' recently viewed, wishlist and alert cards.</li><li>The BFF's `POST /api/recs` and the batched provider, with W4 folded in and cart ids from the client.</li><li>Swap-when-full with reserved header slots; the no-flash head script; edit-mode samples.</li><li>The Why sheet and the device switch.</li></ul> | 4.5 |
| **P0.5 Deals for you (W8).** The scorer (price-drop hits, the relevance floor, honest quality) as pure functions with tests; the guest's on-device purchase list, written at checkout; `deals_rail.personalize`; titles, the badge and the copy test; parity. | 2 |
| **P0.6 Measurement.** <ul><li>One `IntersectionObserver` per page. Impressions, the visit's add count and the arm ride the page-hide beacon; clicks get their own beacons.</li><li>`rec_events` and `rec_daily`; `recs-rollup` per shop.</li><li>The visitor-level outcome query, the sample-ratio check, the rollout flag and the admin card.</li><li>The privacy-model update in `apps/api/AGENTS.md` (§8.5).</li></ul> | 3 |

- **Dependencies:** your answers to Q3 and Q4. Nothing outside the repo.
- **Success metrics:**
  - The best-seller rail's top 9 match the admin's top products by distinct buyers for the same window, allowing for the decay and the 3-unit cap per order in `sold(i)` (§4.3).
  - Tests show:
    - no staff-device visit reaches Audience;
    - `/product/123` resolves to its product;
    - a curated deal shows its deal price in W8, in members' recently viewed and in the wishlist.
  - Performance:
    - personal endpoint p95 ≤ 40 ms;
    - no CLS from personal sections;
    - home LCP p75 within +50 ms;
    - at most 2 uncached API calls per page view.
  - After two weeks of rollout, a pooled, visitor-level read of Deals for you against its holdout, with a clean sample-ratio check. It gives a direction with an interval. The keep-or-stop call follows the rule in §7.3 once the volume allows.
- **Risks:**
  - **The best-seller change trips the parity screenshot.** Mitigation: recapture it deliberately.
  - **The skeleton delays the deals band for seeded visitors.** Mitigation: the LCP guardrail, and the 2×2 card below the first screen as the fallback placement.
  - **Too few eligible visitors for a read in two weeks.** Mitigation: run longer; the rollout reaches every eligible shop after the canary.
  - **The price history starts at deploy.** Mitigation: a seed row per product. Discounts that were already running are measured against the seeded regular price, and the raised-price rule is fully in force after 30 days (§5.2).

### Phase 1: the screenshot, and relationships between products (≈ 28–32 days)

| Item | Days |
|---|---|
| **P1.1** Personal offer cards: W5; W6 with sub-category or product tiles; the W8 deals card. The smoothed prior and the raw-evidence gate. Per-category card headlines (`rec_category_settings` and the category editor) | 4 |
| **P1.2** `recs-neighbors`. <ul><li>Baskets and noise filters, distinct-visitor support, rec-click down-weighting, LLR and shrunk cosine.</li><li>Content lists from attributes and title words; the alternative/complement rule; the blend; tiers.</li><li>Writes only on a displayed change, with hysteresis; stale-while-revalidate `recs` tags; `recs-content` on save.</li><li>Two-tenant tests.</li></ul> | 6 |
| **P1.3** The product page: W1, W2 and W3 through the product payload; `pdp_related.source`; the new `pdp_bought_together`; cache tests; parity | 3 |
| **P1.4** W9 on the home page (`for_you_rail`, browsing); the neighbour term in W8; recent searches as seeds | 2.5 |
| **P1.5** W12 cart complements, with the cart page's LCP fixed | 1.5 |
| **P1.6** Offline harness v1: the three tasks, bootstrap intervals, the minimum sample, the Meilisearch baseline, the planted-structure generator and its CI tests | 3.5 |
| **P1.7** Merchant controls: the master switch, exclusions, sensitive flags and their confirmation, the children switch, relabelled picks with the automatic switch, the explain view | 3.5 |
| **P1.8** Shopper controls: not interested, pause, the account preference; the privacy-page paragraph (Q5) | 2 |
| **P1.9** The Analytics → Recommendations page: descriptive numbers and the pooled estimate | 2 |

- **Dependencies:** Phase 0; your answers to Q5 and Q6.
- **Success metrics:**
  - At least 95% of product-page views show a "Similar" rail with 4 or more items.
  - The share of product views with a behavioural "also viewed", tracked per tier.
  - "Frequently bought together" appears only on co-purchase evidence from at least 2 distinct buyers (a test).
  - The hybrid is at least as good as attributes alone on harness NDCG@10 for T1+ shops, and the false-pair rate on control pairs stays under 1%.
  - Pooled, visitor-level reads for the cards and W9 against their holdouts.
  - The cart page's mobile LCP is under 1,700 ms.
  - The nightly run finishes within budget, before 07:00.
- **Risks:**
  - **Sparse data gives few behavioural pairs.** That is by design: content lists carry those shops, and the data-maturity card says why.
  - **Merchants are confused by generic results.** Mitigation: the explain view and the data-maturity card.

### Phase 2: where the data supports it (≈ 15–20 days)

| Item | Days |
|---|---|
| **P2.1** W7 price-band cards: category thresholds and the merchant override | 2 |
| **P2.2** W16 trending (distinct visitors), the `trending` sort and the `rank` setting | 1.5 |
| **P2.3** W13 order confirmation; W14 empty states; `search_terms_daily` | 3 |
| **P2.4** W19 shortcuts on category pages | 2 |
| **P2.5** W10 and W11, only if the harness shows a gain over W6 and W9 | 2.5 |
| **P2.6** The randomized exploration slot, with sampled propensity logging | 1.5 |
| **P2.7** Pooled analysis tooling (shop strata, delta method). CUPED only if the measured correlation warrants it; interleaving on demand | 2.5 |
| **P2.8** Tuning on real shops with the harness | 1.5 |

### Phase 3: on evidence only (pick and choose)

| Item | Effort [I] | Gate |
|---|---|---|
| Embeddings: the embedder package and image, the bake-off, content lists from vectors (§6.3) | 6–8 days | The §6.3 harness gate; Q1 and Q2 |
| EASE in the `recs-ml` container (+ SANSA past 20,000 items) | 5–7 days | T2+ shops exist, and the harness shows +5% NDCG@10 |
| pgvector compiled into our Alpine Postgres image (spin, CI, production), the column converted to `halfvec`, a partial HNSW index per very large shop | 2–3 days | A shop above ~20,000 sellable products outgrows the nightly budget, or semantic search needs vectors in SQL (§6.2) |
| STAN session kNN for W9 | 3 days | ≥ 5,000 multi-view visits in 90 days on some shops |
| Card-ordering bandit (Thompson sampling, pooled priors) | 4 days | At least 3 card types live; pooled reads running |
| Meilisearch upgrade + hybrid Persian semantic search + `/similar` for big shops | 7–10 days | Search quality is a priority; the upgrade path is rehearsed |
| Image similarity (SigLIP 2 / OpenCLIP, licence-checked) | 5 days | Fashion-heavy shops ask for it |
| Offline themed cards and attribute extraction with a self-hosted open-weight model (Instacart's offline pattern) | 5–7 days | A reliable self-hosted model on our hardware or rented GPU |
| Buy it again (W18) and opt-in "price dropped on what you viewed" alerts | 2–4 days | Consumable categories marked; alert opt-ins |
| Category-to-category complements for products with no purchase history | 2 days | The harness shows they beat hiding W3 |

---

## 10. Open questions and decision log

### 10.1 Open questions for the owner

| # | Question | Why it matters | Our recommendation |
|---|---|---|---|
| Q1 | When the §6.3 gate opens: approve a separate embedder package and image built on **`onnxruntime-node`** (MIT) and **`@huggingface/tokenizers`** (Apache-2.0), with the model baked in at build time? | `AGENTS.md` requires your confirmation for every dependency. ONNX Runtime's native binaries need glibc, and our images are Alpine (§6.3) | Yes, when the gate opens. Nothing is needed before Phase 3 |
| Q2 | Then: run that worker on the production host (≈ 1 GB RAM, 2 threads, at night), or on a second small box? | The host is 4 vCPU / 8 GB and also runs Postgres, Redis, Meilisearch, the API and the storefront | The same host at night for up to ~200 shops; a second box after that |
| Q3 | **Answered 2026-12-01: yes, default on; merchants tweak it in their shop settings** — see D-Q3. May personal mode be on by default: first for a random 20% of shops, then for the rest? That comes with a 10% visitor holdout, results pooled across shops, a switch for merchants, and a line in the merchant terms | Without default-on there is no pooled read (§7.3). Without the holdout there is no honest measure of the gain (§7.2). No data crosses shops; only the assignment and the aggregates are shared | Yes |
| Q4 | **Answered 2026-12-01: no platform keyword list for now** (categories differ per shop and can't be known upfront) — see D-Q4. Ship a **platform keyword list that flags sensitive categories automatically**? Merchants could extend it, and override it only through a confirmation | Law (ECL Art. 58) and trust (PR-7). Shops share no category tree, so a default list can only match category names. A hard lock would switch personalization off across a whole specialist shop (a baby-goods store) | Yes, with the confirmed override |
| Q5 | ~~Does Raayti provide, or want to provide, a shop privacy-page template we can extend with a Recommendations paragraph?~~ **Answered 2026-12-01: no** — see D-Q5 | Transparency (PR-4) and ECL Art. 59(a) | — |
| Q6 | Does any current or near-term shop sell to EU residents, or mainly to children? **EU part answered 2026-12-01: no EU customers at all** — see D-Q6; **children part answered: no shop sells mainly to children** | The Phase 0 rollout skips children-focused shops, which also default to off (PR-8). Consent mode (PR-15) waits for an EU-facing shop | Tell us which shops. The children switch ships in Phase 1 |

### 10.2 Decision log

| ID | Decision | Status | Rationale | Revisit when |
|---|---|---|---|---|
| D-Q3 | Personalization is ON by default for every shop (rollout order per §7.3 still applies: random 20% first, then all, with the 10% visitor holdout); shop owners can tweak or switch it off in their shop settings | Decided by the owner, 2026-12-01 | Default-on enables the pooled measurement; owners keep control | Merchant feedback or results that argue otherwise |
| D-Q4 | No automatic sensitive-category keyword list for now; sensitive-category handling is left out of scope | Decided by the owner, 2026-12-01 | Each shop's categories differ and can't be known upfront | A shop or legal requirement asks for it |
| D-Q6b | No shop sells mainly to children; the children-focused default-off switch (PR-8) is not needed now | Decided by the owner, 2026-12-01 | No such shops | Such a shop onboards |
| D-Q5 | No Raayti-provided shop privacy-page template; transparency is carried by the in-widget "Why am I seeing these?" explanation and the shopper controls only (P1.8 drops its privacy-page paragraph) | Decided by the owner, 2026-12-01 | Not needed for Raayti's shops | A legal requirement or a shop request |
| D-Q6 | No EU-facing shops: consent mode (PR-15) is not built | Decided by the owner, 2026-12-01 | Raayti has no EU customers at all | A shop starts selling to EU residents |
| D1 | No dedicated vector database | Decided | 10³–10⁴ products per shop; precomputed lists; a new stateful service is not justified | A shop needs live filtered ANN beyond Postgres |
| D2 | If embeddings ever ship, they are a plain `bytea` column in Postgres (768 × float16, inline), with the arithmetic in our own code; no extension and no ANN index. pgvector, compiled into our Alpine image, is a later trigger | Decided (dormant until D24's gate) | Nothing queries vectors in SQL; native RLS; no image change; avoids collation drift | A shop above ~20,000 sellable products, or semantic search in SQL |
| D3 | Model bake-off: mE5-base (default unless beaten), mE5-small, BGE-M3, gte-multilingual-base, arctic-embed-m-v2.0, EmbeddingGemma after a licence review; int8 vs fp32. Hakim (closed weights) and jina (non-commercial) are excluded | Phase 3; needs Q1 | Licence safety, CPU, Persian evidence | The gate opens, or a licence-cleared Persian model appears |
| D4 | The embedder is its own workspace package and glibc image; `onnxruntime-node` + `@huggingface/tokenizers` directly; the model baked in at CI; the API image unchanged | Phase 3; needs Q1 | ~300 MB of native binaries must not enter every API image; Iran supply chain | EASE joins it in one `recs-ml` image |
| D5 | Neighbour lists are precomputed nightly; no vector search on the request path | Decided | Amazon's model; predictable latency | Never for small shops |
| D6 | Co-occurrence: support counted in distinct visitors (3) or buyers (2), then LLR (τ = 10.83) and shrunk cosine, over co_view, co_cart and co_buy; views reached through a rec click weigh 0.25 | Decided (tunable) | One person can't create a pair; robust at small counts; damps the feedback loop | The harness favours another scorer, or controls show > 1% false pairs |
| D7 | Behaviour and content are blended per product, `w_i = s_i/(s_i + k)`; alternatives and complements are told apart by content similarity, not by the leaf category | Decided | Each product earns behavioural weight on its own schedule; coarse trees | — |
| D8 | Guest personalization uses the browser's history, sent per request in a POST body; the server's pseudonymous analytics history is never used to personalize; no new shopper cookie | Decided | Privacy, zero state, reuses the existing list | A product need for cross-device guest history |
| D9 | Personal sections are client islands over a same-size public fallback; one batched POST per page (W4 included); the no-flash skeleton for seeded visitors from Phase 0; swap only when full | Decided | Cached shells, the ~300 ms hole reveal cost, browser-only history, CLS and image bytes | — |
| D10 | Signals: existing tables, plus the beacon's product id, price history and per-visit add counts and arms; `rec_events` holds clicks and adds (no visitor hash, 90 days); impressions are aggregated in `rec_daily` | Decided | Reuse before adding; privacy; small volumes | Event analytics for merchants |
| D11 | `popularity` keeps its key and its «پرفروش‌ترین» / "Best selling" label and ranks by units sold per distinct buyer from real orders (engagement when sales are thin, reported as `ranked_by`); paginated lists and search read a nightly rank snapshot; `trending` in Phase 2 | Decided | Today's "best sellers" are "most reviewed"; fixing the sort in place updates about twenty call sites and every stored Composer setting | — |
| D12 | Deals for you is the personal mode of the existing deals band (Phase 0) plus a 2×2 card (Phase 1). It re-ranks public discounts checked against the 30-day lowest price; titled «تخفیف‌هایی که شاید بپسندید»; never a personal price | Decided | No duplicate rails; Iranian consumer law; trust | — |
| D13 | Category cards are a `personalize` mode of `offer_grids`: keep-shopping, picks with sub-category or product tiles, a deals card; price-band cards in Phase 2 with a category threshold, never the shopper's price level | Decided | Reuses the 2×2 visual; Amazon's tiles are filters into the catalog; no price profiling | — |
| D14 | No behavioural pooling across shops; only models, tuning values and priors are shared | Decided | RLS, competition, no shared products | Never for behaviour |
| D15 | Decisions use incremental outcomes per eligible visitor against a 10% visitor holdout (triggered, visitor-level, delta method, sample-ratio check), pooled across shops; attribution and CTR are diagnostics | Needs Q3 | Most recommendation clicks would happen anyway; per-shop traffic is too small (§7.3) | — |
| D16 | Sensitive categories are never used as signals or shown in personal widgets; a platform keyword list flags them automatically from Phase 0; merchants extend it and override only with a confirmation | Needs Q4 | ECL Art. 58; trust; shops share no category tree | — |
| D17 | No LLM in the request path; offline, self-hosted only, in Phase 3 | Decided | Latency, cost, sanctions, no evidence of lift at our scale | — |
| D18 | EASE, STAN, bandits, W10 and W11 wait behind harness gates | Decided | Gains are small on sparse data; extra operations | T2+ shops and harness wins |
| D19 | No ClickHouse or Kafka; Postgres and Redis | Decided | Volumes in §5.6 | ~50M events a day |
| D20 | Merchants see descriptive numbers and the pooled platform gain; attributed orders are labelled "involved a recommendation", never "caused by"; no per-shop gain below the minimum sample | Decided | Honesty; noise would read as harm | — |
| D21 | Staff devices (marked at the Composer handoff) and staff orders are excluded from every signal and from Audience | Decided | Owners-only shops; the owner's testing would dominate small shops' data | — |
| D22 | Recommendation jobs run on their own `recs-worker` container (same image, concurrency 1), per shop under RLS, 03:30–06:30 Tehran through a dispatcher; derived tables are left out of `pg_dump` | Decided | Queue capacity; backups; RLS | A second host |
| D23 | A price history table from Phase 0 | Decided | Honest discounts (PR-10); "cheaper than when you viewed it" | — |
| D24 | No embeddings before the harness shows content lists are the weak link | Decided | Cost and operations on one shared host; Phase 1's lists may suffice | The §6.3 gate |

---

## Appendix A. Glossary (for the owner)

- **Embedding (vector):** a list of numbers computed by a model from a product's text or image. Similar products get similar numbers.
- **Vector database:** a service that stores millions of embeddings and finds the nearest ones fast. We don't need one (§1.3).
- **Co-occurrence:** two products appearing in the same visit, cart or order. The basis of "also viewed" and "bought together".
- **Log-likelihood ratio (LLR):** a statistical test of whether two products appear together more often than chance would explain. It stays reliable with small numbers.
- **Distinct-visitor support:** how many *different* people produced a pattern. We require at least three, so one person can't create one.
- **Cold start:** a new shop, product or visitor with no history yet.
- **Seeds:** the products a visitor recently viewed, carted or bought. The personal widgets start from them.
- **Fallback:** what a widget shows, under its own honest title, when it doesn't have enough confident items.
- **Holdout:** a small random share of visitors who see the fallback, so the gain from personalization can be measured.
- **Eligible (triggered) visitor:** a visitor whom a personal widget would actually change. Only they are compared, in both groups.
- **Incremental gain:** what personalization adds over the holdout, as opposed to everything that merely passed through a recommendation.
- **Sample-ratio mismatch:** when the groups' sizes drift from the planned 90/10; a sign of a bug that invalidates the read.
- **Staff device:** the owner's browser, marked when they open the editor, whose visits and orders never count.
- **Honest discount:** a discount measured against the product's lowest price in the 30 days before it began.
- **MMR (Maximal Marginal Relevance):** a way to choose a list that is relevant and also varied.
- **Tier (T0–T3):** how much data a shop has. It decides which methods are worth using.


## Appendix B. Review log

Revision 1 (commit `c04569f8`) was reviewed twice: once for statistics and machine learning (ML), once for systems and operations (SYS). Every finding is listed below with our verdict and a one-line reason.

- **Verified** means we re-checked the claim in our code, or at its cited source, before deciding.
- The claims that both reviews confirmed as correct needed no change and are not listed.

### B.1 Statistics and machine-learning review

| ID | Finding | Verdict | Reason | Changed in |
|---|---|---|---|---|
| ML-C1 | The success metric counts sales that would have happened anyway | Accepted | Verified: Sharma et al. estimate that at least 75% of recommendation click-throughs would occur anyway. Decisions now use outcomes per eligible visitor against the holdout; attribution is a diagnostic | §2.1, §7.2, §7.3, D15, D20 |
| ML-C2 | The co-occurrence gate lets one visitor's noise through | Accepted | We reproduced G² = 31.6 and 16.4. Support now counts distinct visitors (3) or buyers (2), with τ = 10.83 | §4.1, §4.4, D6 |
| ML-C3 | The owner's own traffic and test orders contaminate every signal | Accepted | Verified: the editor frame sends no beacon, but the owner's ordinary browsing does. A staff-device cookie is now set at the handoff, and staff orders are stamped | §5.4, P0.1, D21 |
| ML-C4 | Product-id resolution drops slugless and all-digit-slug products | Accepted | Verified `productHref` and `normalizePath`. The beacon now carries the id, the raw path is the fallback, a `/product/123` test is added, and the slug join is gone | §4.3, §5.1, §5.3 |
| ML-C5 | «تخفیف‌های مخصوص شما» promises a personal price | Accepted | The new title is «تخفیف‌هایی که شاید بپسندید», and a copy test bans exclusivity phrases | §3.4 (W8), §8.2 |
| ML-H1 | Deals for you has no relevance floor, and its direct hits repeat Recently viewed | Accepted | "Cheaper since you viewed" comes first. Already-seen deals are capped at 2, the personal title needs 4 relevant items, and W4 joins the batched dedupe | §4.8, §4.9 |
| ML-H2 | Category lift favours niche categories and is undefined in cold shops | Accepted with a change | The prior now mixes view and product shares with a floor, and categories rank by a(c) behind a raw-evidence gate. We did not adopt the "lift ≥ 1.2" gate: it would hide a real interest in a shop's dominant category | §4.7 |
| ML-H3 | Feedback loops, and an exploration slot that cannot support unbiased evaluation | Accepted | Views reached through a recommendation weigh 0.25 and are never harness targets. Exploration is now uniformly random, with its propensity and position logged | §4.4, §4.9, §7.1 |
| ML-H4 | An hourly-changing popularity sort breaks infinite scroll | Partly accepted | The listing query already ends with an `id` tie-break (`products_controller.ts`), so that part was mistaken. A nightly rank snapshot now serves every popularity read, including search; the hourly trend score is offered on rails only | §4.3 |
| ML-H5 | Hard diversity caps break single-category shops | Accepted | Category caps apply only when the candidates span at least 3 categories; otherwise MMR diversifies by brand and price | §4.9 |
| ML-H6 | Experiment statistics: unit mismatch, no pooled read, noisy per-shop intervals, CUPED, no SRM check | Accepted | <ul><li>Visitor-level metrics with the delta method</li><li>A default-on rollout (Q3)</li><li>No per-shop gain below 2,000 holdout visitors</li><li>CUPED dropped until measured</li><li>An SRM check on every read</li></ul> | §7.3, Q3, D15 |
| ML-H7 | The "no guest profile" claim is inaccurate | Accepted | The 13-month cookie links 90 days of pageviews. PR-3 now states that history and its purpose limit, and `rec_events` drops the visitor hash | §1.4, §5.5, PR-3, §8.5 |
| ML-M1 | Telling substitutes from complements by leaf category fails on coarse trees | Accepted | Similarity plus behaviour decides, after McAuley et al.; the leaf rule is only a tie-break | §4.5, §3.4 (W3) |
| ML-M2 | Price-band cards and recent purchases make widgets feel creepy or dumb | Accepted | W7's threshold comes from the category or the merchant, never from the shopper. Every purchase from the last 60 days is excluded from W8, and the undefined "durable" is gone | §3.4 (W7), §4.8, §4.9 |
| ML-M3 | The signal definitions don't match the data we keep | Accepted | Verified that both history lists keep one entry per product. The repeat-view weight is dropped, and every gate counts raw distinct items | §4.1, §4.2 |
| ML-M4 | `recs:res` caches personal responses under an incomplete key | Accepted | The cache is dropped; only shared inputs are cached | §6.5 |
| ML-M5 | Trending and best sellers are noise in small shops | Accepted | <ul><li>Trending needs 3 distinct visitors.</li><li>"Best sellers" needs 20 orders in 90 days and 4 items with 2 or more buyers.</li><li>`sold` now has a 30-day half-life.</li></ul> | §3.4 (W15, W16), §4.3 |
| ML-M6 | Over-engineered for a one-person team | Accepted | <ul><li>Phases 0–1 ship 9 widgets.</li><li>Embeddings move to Phase 3 behind a harness gate.</li><li>A Meilisearch "more like this" baseline is added.</li><li>Meilisearch's own embedder is noted, with its verified caveats.</li></ul> | §1.2, §4.5, §6.3, §9 |
| ML-M7 | A signal the leaders use, past searches, is deferred | Accepted | Recent searches become seeds in Phase 1. They map to categories through their top results in Postgres, because our index has no category facet | §4.7 |
| ML-L1 | More embedding candidates for the bake-off | Accepted | Added EmbeddingGemma (after a licence review), gte-multilingual-base and arctic-embed-m-v2.0 (licences checked on their cards), and mE5-small | §6.3 |
| ML-L2 | The holdout arm flips at sign-in, and GPC/DNT visitors are re-randomized | Accepted | The visitor id holds for the whole experiment, and GPC/DNT visitors are left out of the analysis | §7.3 |
| ML-L3 | The offline harness is unreliable at small sizes | Accepted | Bootstrap intervals and a minimum of 200 test events; smaller shops are listed, not averaged | §7.1 |
| ML-L4 | Seeds travel in a GET query string | Accepted | `POST /api/recs`: seeds never appear in a URL | §6.8, PR-14 |
| ML-L5 | Ji et al.'s "70% or more" is measured on MovieLens only | Accepted | Verified in the abstract, and now stated | §4.3 |

### B.2 Systems review

| ID | Finding | Verdict | Reason | Changed in |
|---|---|---|---|---|
| SYS-H1 | "Deals for you" cards would show the wrong price: `productCards()` loads no deals | Accepted | Verified. `recCards` follows the listing's card path. The same bug already affects members' recently viewed, wishlist and alert cards, and P0.4 fixes them | §6.6, P0.4 |
| SYS-H2 | The personal response cache mixes up visitors | Accepted | Dropped | §6.5 |
| SYS-H3 | Nothing backs the "honest discounts" promise | Accepted | <ul><li>Price history and a 30-day reference price</li><li>Exclusion when a regular price was raised</li><li>The discount weight capped at 35%</li><li>PR-10 rewritten</li></ul> | §4.8, §5.2, PR-10, D23 |
| SYS-H4 | Every page view gets more expensive | Accepted | <ul><li>The batched POST absorbs the recently-viewed lookup, and cart ids come from the client.</li><li>No-flash ships in Phase 0, with lazy fallback images.</li><li>At most 2 uncached calls per view.</li><li>W9 stays off the product page, and the cart's LCP has a guardrail.</li></ul> | §6.8, §7.4 |
| SYS-H5 | Queue capacity is not accounted for | Accepted | Verified one worker with concurrency 2. Added a `recs-worker` container, a dispatcher, and a content-hash check before dispatch | §6.3, §6.4, D22 |
| SYS-H6 | The nightly window collides with backups, and the dumps would carry derived tables | Accepted | Verified the 02:15 dump, 03:00 purge and 04:10 prune. <ul><li>The window moves to 03:30–06:30.</li><li>`--exclude-table-data` for derived tables.</li><li>Writes only on a displayed change.</li><li>Runtime alerts.</li></ul> | §6.4 |
| SYS-H7 | The planned caches don't fit the existing budgets | Accepted | Verified the 64 MB L1 and 512 MB `volatile-lru`. <ul><li>Recommendations get their own store with a 16 MB L1.</li><li>Candidate features come from per-request SQL.</li><li>No TTL'd counters.</li><li>`REDIS_MAXMEMORY` is set explicitly.</li></ul> | §6.5 |
| SYS-H8 | `@huggingface/transformers` would bloat every API image | Accepted | The embedder becomes its own package and image, on `onnxruntime-node` and the tokenizers package, with a baked-in model (Phase 3) | §6.3, D4 |
| SYS-M1 | Phase 2 embeddings are not justified yet | Accepted | Moved to Phase 3 behind a harness gate; mE5-small and int8-vs-fp32 join the bake-off | §6.3, D24 |
| SYS-M2 | Duplicate rails | Accepted | Verified that `deals_rail` is in the default home. W8 is now its personal mode, and W2 hides instead of repeating W1 | §3.4, §6.9, D12 |
| SYS-M3 | The "same-size swap" is not guaranteed | Accepted | Swap only when the personal list fills the fallback's count; header slots are reserved in both variants | §6.8 |
| SYS-M4 | Impression beacons will crowd out pageview beacons | Accepted | Verified the 240-per-minute budget per address. One observer per page; impressions ride the page-hide beacon | §5.3 |
| SYS-M5 | The privacy claims are overstated | Accepted | Together with ML-H7: `rec_events` kept 90 days without a visitor hash, POST requests, PR-3 rewritten | §5.5, §8.1 |
| SYS-M6 | Some job paths bypass RLS | Accepted | Verified that `audience-rollup` runs on `postgres_admin`. Recommendation jobs run per shop on `raayti_app`, with two-tenant tests | §6.4, §6.11 |
| SYS-M7 | Details of the best-seller fix | Accepted with a correction | Cash-on-delivery and bank-transfer orders move to `on_hold` at checkout (`submit_controller.ts`). So `on_hold` counts, and `pending` (online payments not yet confirmed) doesn't. The reindex is a one-off, and the hourly cache life is dropped | §4.3 |
| SYS-M8 | Nightly cache busts will hit most shops | Accepted | A diff of displayed ids with hysteresis, and `revalidateTag(tag, "max")` for `recs` tags (verified in the Next 16.4 docs) | §6.4 |
| SYS-M9 | A new endpoint where the existing payload would do | Accepted | Neighbour ids join the product detail, like `related_product_ids` | §6.7 |
| SYS-L1 | The document contradicts itself in three places | Accepted | Now: "no new servers or databases, one container"; Phase 0 creates tables; at most 3 stored lists per product | §1.2, §5.2 |
| SYS-L2 | `normalizePath` truncates paths and turns digits into `:id` | Accepted | Covered by the ML-C4 fix | §5.3 |
| SYS-L3 | W9's title sits next to W4's | Accepted | W9 is now «مرتبط با بازدیدهای شما» | §3.4 (W9) |
| SYS-L4 | W8 adds little when the deal pool is small | Partly accepted | The 4-relevant-items floor already keeps a tiny pool from claiming "for you". We rejected a 2×count pool rule: in small shops, moving the few relevant deals to the front of a phone-width rail is the whole benefit | §4.8 |
| SYS-L5 | The holdout is keyed with `APP_KEY`; GPC/DNT visitors get a new bucket each session | Accepted | A dedicated per-experiment salt; GPC/DNT visitors are excluded | §7.3 |
| SYS-L6 | Labelling 900 pairs in 1.5 days is unrealistic, and pooled-experiment tooling is premature | Accepted | About 200 pairs, and only if the embedding gate opens. CUPED, interleaving and fixed effects move to Phase 2, on demand | §6.3, §9 |
| SYS-R | The roadmap estimates are about half of what the house rules require | Accepted | Re-estimated under the house rules with a leaner scope: ≈ 18–21, 28–32 and 15–20 days | §1.2, §9 |

### B.3 Completeness pass (after both reviews)

| ID | Gap | Fix | Changed in |
|---|---|---|---|
| CP-1 | "Filters based on what they looked at" had no concrete widget | <ul><li>Phase 1: W6 gains sub-category tiles, which is Amazon's "Score the top PCs & Accessories" card.</li><li>Phase 2: W19 puts personal filter chips on category pages.</li></ul> | §3.1, §3.4, §4.8 |
| CP-2 | Amazon's "Deals for you" is a 2×2 card, while revision 1 had only a rail | A W8 deals card among the personal offer cards (Phase 1), with at most one personal deals surface per page | §3.4 (W8), §4.8 |
| CP-3 | A guest's purchases were unknown, so the 60-day exclusion could not apply to guests | The browser keeps the guest's own purchased product ids for 60 days, written at checkout and used only to exclude | §4.7, §5.5 |
| CP-4 | No single place mapped the request to algorithms, data, phases and fallbacks | A coverage matrix | §3.1 |
| CP-5 | With a price history that starts empty, every running sale would have looked like no discount, and "Deals for you" would have been empty for its first month | A seed row per product at deploy. Running discounts are measured against the seeded regular price. A discount's start is the deal's start, else the sale's start, else the history row | §4.8, §5.2, §9 |
| CP-6 | Sub-category tiles allowed 3 children for a 4-tile card, and the cards' "user relevance" was undefined | Sub-category tiles need 4 qualifying children. User relevance is `nbr(p)` for W6 and W7 | §3.4, §4.8 |
