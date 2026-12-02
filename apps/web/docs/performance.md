# Storefront performance: baseline, audit and plan

Status: **implemented and integrated on `integration/perf`**: §9 records the shell phase, §10 the final before/after results against the targets. Measured on 2026-11-30 against the bazaar shop "Volta" (`electro`), with `integration/composer` at `91d6cd76`. File:line references were re-checked against `integration/dashboard` at `fcd503bd`, where Composer (with `fix/composer-review`) is now merged. Phase 0 (spikes) is done: the binding architecture is §8, which overrides earlier sections where they differ.

The owner's goal is a fast bazaar storefront that caches smartly and never asks for the same thing twice. Four decisions are already made and this plan builds on them:

1. **Invalidation is instant.** Public data is cached per tenant and purged by tag on every admin write. A safety TTL of 5–10 min catches anything an invalidation misses. Cart, checkout and account pages stay live.
2. **A cached shell with live holes.** Cache Components / PPR provide a per-tenant public shell, and personal parts stream into it. Composer edit mode is never cached.
3. **Navigation is instant.** Back/forward and revisits come from the client cache and refresh quietly. Prefetching is throttled under Save-Data. One shared React Query cache.
4. **Real-user Web Vitals** flow through the Audience beacon and show up in the admin and the console. Every change is measured before and after.

---

## 1. Baseline

### 1.1 Setup and how it differs from production

| | Spin (dev) | Local production build |
|---|---|---|
| Web | main checkout (`integration/dashboard`), `next dev` (Turbopack, HMR) on :13136 behind spin Caddy (HTTPS, h2) | `integration/composer` built with `next build` and served by `next start -p 13990`, plain HTTP/1.1 with Next's own gzip, Host `electro.shops.localhost` |
| API | spin API :13134 (`ace serve --hmr`, dev mode) | same spin API, via the runtime override `API_BASE_URL=http://localhost:13134` |
| Composer | the main checkout has no Composer | `GET /storefront/design` returns **404** on the spin API (that API is `integration/dashboard`), so pages render the manifest's **default composition**. The section set is the same, but the design request is "wasted". The composer API on :15511 went down mid-session. |
| Images | MinIO on `localhost:13154`, optimizer allowed (dev) | production refuses local-IP image sources (`dangerouslyAllowLocalIP` is dev-only), so every `/_next/image` returned **400**. I flipped it locally for the measured runs (not committed). |
| Data | shared spin Postgres + Redis, Volta has 500 products and 53 categories | same |

**Instrumentation used for the API numbers.** It was local only and is not committed; the patch is kept in the scratchpad. `apiServer()`'s fetch wrapper appended `{t, ms, status, len, url}` to an ndjson file named by `PERF_API_LOG`, and the proxy logged its tenant lookup. The API itself has no per-request access log: `api.ndjson` carries warnings only (see §2, F-18).

All numbers are medians from `apps/web/scripts/perf-measure.mjs` (added in this branch). Desktop is 1440×900, mobile is Playwright "Pixel 7", 3 runs per row unless noted. "Cold" means a fresh browser context; "warm" means a second load in the same context. Raw JSON, screenshots and Playwright traces are in `/tmp/claude-1000/-home-inf1nite-lo0p-calibra-org-calibra/dd083e09-a579-416e-b033-d50d9e1627e4/scratchpad/perf/` (`prod-desktop.json`, `prod-mobile.json`, `prod-mobile-throttled.json`, `spin-dev-desktop.json`, `*-tour-trace.zip`, `*.png`).

**localhost hides network latency.** The `--throttle` run emulates a mid-range mobile link (150 ms RTT, 1.6 Mbps down) and is the closest of these runs to an Iranian 4G visitor.

### 1.2 Page loads, production build

Column notes:
- `api calls` and `api ms` cover everything the server asked the API for while the page loaded. That includes the **renders triggered by viewport prefetches** of links on the page.
- `api ms` is summed time, not wall time; calls run in parallel.
- `JS` and `total` are bytes on the wire (gzip).

**Desktop**

| route | TTFB | FCP | LCP | CLS | INP~ | requests | JS | total | HTML | api calls | api ms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `/` | 65 | 148 | 544 | 0 | 24 | 164 | 309 KB | 1380 KB | 162 KB | **37** | 1435 |
| `/products` | 59 | 148 | 460 | 0 | 32 | 98 | 350 KB | 995 KB | 65 KB | 27 | 446 |
| `/category/گوشی-موبایل` | 60 | 124 | 448 | 0 | 16 | 97 | 364 KB | 1005 KB | 65 KB | 26 | 415 |
| `/product/<redmi note 14>` | 61 | 164 | 488 | 0 | 24 | 79 | 379 KB | 807 KB | 105 KB | 21 | 458 |
| `/deals` | 90 | 192 | 528 | 0 | 40 | 83 | 350 KB | 764 KB | 66 KB | 24 | 681 |
| `/cart` (guest, empty) | 46 | 132 | 192 | 0 | 16 | 88 | 309 KB | 762 KB | 59 KB | 18 | 225 |

**Mobile (Pixel 7, cold / warm LCP)**

| route | TTFB | LCP cold | LCP warm | INP~ cold | total cold | api calls |
|---|---|---|---|---|---|---|
| `/` | 66 | 516 | 488 | 80 | **2324 KB** | 27 |
| `/products` | 54 | 480 | 480 | 96 | 1209 KB | 20 |
| `/category/…` | 51 | 468 | 444 | 80 | 1224 KB | 20 |
| `/product/…` | 48 | 444 | 436 | 48 | 1242 KB | 17 |
| `/deals` | 52 | 460 | 416 | 64 | 818 KB | 34 |
| `/cart` | 45 | 252 | 136 | 88 | 839 KB | 8 |

**Mobile, throttled (150 ms RTT, 1.6 Mbps), one run**

| route | FCP | LCP cold | LCP warm | INP~ cold (tap during hydration) |
|---|---|---|---|---|
| `/` | 1012 | **2576** | 596 | 848 |
| `/products` | 1028 | 1864 | 552 | 864 |
| `/category/…` | 1028 | 1884 | 564 | 856 |
| `/product/…` | 1024 | **2932** | 748 | 856 |
| `/deals` | 1020 | 1552 | 564 | 856 |
| `/cart` | 1016 | 2212 | 564 | 848 |

On every route the LCP element is a product image (`IMG`). "INP~" is the worst event duration observed after one real click, so it is not true INP. On a cold throttled load the click lands while about 300 KB of JS is still hydrating, and that tap costs about 850 ms.

**One home render, broken down** (a single curl, so no prefetches): 20 API calls, 74 ms wall, 496 ms summed, about 520 KB of JSON pulled from the API.
- `categories` 14 KB
- `brands` 52 KB
- `regions` 2 KB
- `currency`
- `design` (404)
- `products` ×12 (featured, newest, best sellers, 8 per-category rails, `limit=1` count)
- `deals` 22 KB
- `placements` 5 KB
- `home-collections` 64 KB

The HTML is 1.07 MB raw and 166 KB gzipped. Of the raw size:
- 446 KB is the RSC flight payload, which includes the full message catalog;
- 260 KB is `srcSet` text across 116 `<img>` tags;
- 34 KB is inline SVG.

`/_next/image` takes 125 ms on a MISS and 4 ms on a HIT, and returns `Cache-Control: public, max-age=31536000, must-revalidate`.

### 1.3 Spin (dev server), desktop, 2 runs: for orientation only

| route | TTFB | FCP | LCP | JS (unminified dev) |
|---|---|---|---|---|
| `/` | 1214 | 2286 | 3602 | 1260 KB |
| `/products` | 1685 | 2034 | 2396 | 1419 KB |
| `/category/…` | 1157 | 1412 | 1732 | 1419 KB |
| `/product/…` | 778 | 1144 | 1510 | 1501 KB |
| `/deals` | 704 | 1020 | 1404 | 1419 KB |
| `/cart` | 1192 | 1404 | 1488 | 1268 KB |

Dev numbers are dominated by on-demand compilation and unminified bundles. Do not compare them with production. They do explain why the owner sees slow pages on the spin, but the navigation pattern below is identical in both environments.

### 1.4 Navigation (the owner's complaint)

The tour clicks through home → products → category → product → deals → cart, then goes back 5 times and forward 5 times, then re-clicks home and products.

Column notes:
- `content` is the time until no `[aria-busy=true]` skeleton is left.
- `skeleton` means a route-level `loading.tsx` was painted.
- `RSC` is the number of flight requests during the step, including prefetches it triggered.

| step | prod desktop: content / RSC / skeleton | prod mobile | mobile throttled | spin dev |
|---|---|---|---|---|
| click `/` → `/products` | 509 ms / 12 / **yes** | 440 / yes | 750 / yes | 962 / yes |
| click → category | 395 / 3 / yes | 408 / yes | **2129** / yes | 816 / yes |
| click → product | 437 / 4 / yes | 435 / yes | 889 / yes | 1357 / yes |
| click → deals | 418 / 7 / yes | 358 / yes | 417 / yes | 855 / yes |
| click → cart | 392 / 3 / yes | 407 / yes | 541 / yes | — |
| back ×5, forward ×5 | 40–209 ms, 0 RSC, **no skeleton** | 46–186, no | 33–125, no | 56–403, no |
| **click → `/` again (revisit)** | **489 ms / skeleton yes** | 424 / yes | 712 / yes | 1458 / yes |
| **click → `/products` again** | **488 ms / skeleton yes** | 374 / yes | 349 / yes | 917 / yes |

What this shows:
- **Back/forward is already instant.** Next restores history entries from its client cache (and React `<Activity>`) with no skeleton and no server round-trip.
- **Revisiting by a link click is not.** Every pathname click re-renders the whole route on the server and shows `loading.tsx` first. That is the owner's "/products → home shows a skeleton" complaint, reproduced: `staleTimes.dynamic` defaults to 0, and every bazaar route is dynamic (`ƒ` in the build output, because the root layout reads cookies and headers).
- **Each of those server renders costs 18–37 API calls.**

---

## 2. Audit

Ranked by impact. Each finding cites file:line on `integration/dashboard` (`fcd503bd`). API paths are relative to `apps/api`, web paths to `apps/web/src`.

### Top 10

**F-1. Every page is fully dynamic, so nothing is ever reused across requests.**
- The bazaar root layout reads the cart, session and favourites (`app/bazaar/[locale]/layout.tsx:70-77`) and the editor context (`:80-83`).
- `apiServer()` reads `headers()` and cookies on every call (`lib/api.ts:38-60`).
- The tenant comes from a request header (`lib/tenant/current-tenant.ts:130-139`).
- `i18n/request.ts` reads `headers()` for the Composer frame flag (`lib/i18n/request.ts:~35`).
- Result: the build marks all 60 bazaar routes `ƒ`, and each request re-runs every loader.

**F-2. `cache: "no-store"` on every server fetch.**
- `lib/api.ts:72` forces `no-store` (and `proxy.ts:50` for the tenant lookup).
- With no data cache, two shoppers loading the same home ask the API for the same 20 resources.
- The API's own Redis cache softens the blow (12–40 ms per call), but each call still costs a hop, a pooled DB transaction (F-11) and 5–65 KB of JSON parsing.

**F-3. Clicking back to a page you just saw shows a skeleton.**
- `next.config.ts` sets no `experimental.staleTimes` and no Cache Components. With `staleTimes.dynamic = 0` the router throws away every dynamic segment immediately, so a click revisit re-renders on the server behind `loading.tsx` (`app/bazaar/[locale]/(shop)/loading.tsx`, `(home)/loading.tsx`, `products/loading.tsx`, …).
- Measured cost: 350–750 ms per revisit (§1.4).

**F-4. Viewport prefetch multiplies server renders.**
- Every `<Link>` in view prefetches its route by default. For a dynamic route with `loading.tsx`, that is a server render of the layouts plus `generateMetadata`, which here includes `resolveProduct` → `GET /products/{slug}`.
- Measured: home's cold load costs 37 API calls instead of 20. Seventeen of them come from prefetch renders (`categories` ×11, product details ×7). `/products` and `/category` cost +8 product details each.
- Products and categories run `generateMetadata` and the page loader separately (`product/[slug]/page.tsx:17-35`, `category/[slug]/page.tsx:19-27`).

**F-5. Every cart action re-renders the whole current page.**
- `refresh()` follows every cart, account and list mutation: `actions/cart.ts:48,62,73,97,100,112,131,145,173,184`, `actions/account*.ts`, `actions/lists.ts:69,83`, `actions/location.ts:31`.
- The client already writes the returned cart into the query cache (`lib/client/use-cart.ts:70-73`). The refresh then re-runs the entire layout and page on the server. Adding to cart from the home costs about 20 more API calls and re-streams 160 KB of RSC.

**F-6. Per-render fan-out and N+1 across the BFF.**
- **Attribute facets** (`lib/data.ts:103-118`, `getAttributesWithTerms`): 1 call for the attributes, then 1 per attribute for its terms (6 calls on Volta). They run on every listing and every PDP (`lib/page-models/product.ts:146`).
- **Price span** (`lib/page-models/catalog.ts:50-63`): two extra `limit=1` probes per listing, each a full price-sorted query on the API (F-12).
- **Home category blocks** (`templates/bazaar/home/load-home.ts:85-90`): 8 per-category `popularity` rails of 12, plus best sellers 9.
- **Category landing tile images** (`lib/page-models/catalog.ts:143-163`): up to 16 per-subcategory product calls.
- **Brands** (`lib/data.ts:92-100`): the full brand list (52 KB from the API) is loaded on every page by the shell (`templates/bazaar/shell/load-shell.ts:44-50`), only to feed search suggestions.
- **Deliver-to**: `loadDeliverTo` loads the regions list on every page (`lib/page-models/deliver-to.ts:92-99`).

**F-7. Sequential waterfalls inside pages.**
- `/products` awaits `resolveDesign` before starting the listing (`products/page.tsx:30-31`).
- `/deals` awaits `getDeals` before the listing (`deals/page.tsx:32-37`).
- The PDP resolves the product, then fans out (`product/[slug]/page.tsx:44-54`), then fetches alerts after `getMe` (`lib/page-models/product.ts:158`).
- `/cart` loads the cart, then suggestions (`cart/page.tsx:24-25`).
- With today's local API latency (10–40 ms) these cost little. Against a remote or busier API they add up.

**F-8. HTML and RSC payload weight.**
- Home is 1.07 MB raw / 166 KB gzipped HTML, and mobile cold transfer is 2.3 MB.
- **Message catalog.** `NextIntlClientProvider` with no `messages` prop (`app/bazaar/[locale]/layout.tsx:102`) forwards the entire catalog to the client: the default template's `fa.json` plus every bazaar area, about 87 KB of JSON, on every page and every navigation.
- **`srcSet` text.** It is 260 KB of the HTML: 116 images, each listing every configured width, even though `deviceSizes`/`imageSizes` are already trimmed (`next.config.ts:67-68`).
- **Below-the-fold rails.** Every rail (8 category blocks × 12 cards) is rendered into the first response.

**F-9. Personal data is mixed into public loaders,** so caching would leak or stay dynamic:
- `loadHomeRails` calls `getMe()` (`templates/bazaar/home/load-home.ts:117`);
- the PDP model embeds `viewer` and `activeAlerts` (`lib/page-models/product.ts:97,148,158`);
- the PDP page reads `getRecentlyViewed` and the deliver-to-based shipping estimate (`product/[slug]/page.tsx:51-52`);
- the shell carries `deliverTo` (`load-shell.ts:48`);
- the `(shop)` layout passes `signedIn` to the header (`(shop)/layout.tsx:139-147`).

Server `now` is baked into pages for countdowns (`(home)/page.tsx:16`, `category/[slug]/page.tsx:80`, `product/[slug]/page.tsx:57`, `cart/page.tsx:28`, `lib/page-models/catalog.ts:103,194`). `Date.now()` is a hard build error inside a prerender under Cache Components, and it is wrong in a cached shell anyway.

**F-10. API invalidation is not trustworthy enough to drive the web cache yet.** From the API audit:
- **Invalidation fires before COMMIT.** Every `CacheInvalidation.*` call runs inside the request transaction, which commits after the handler returns (`app/middleware/tenant_context_middleware.ts:123-153`, `app/services/tenant_context.ts:81-86`). A concurrent miss can refill Redis with pre-commit data for the full TTL. The fix pattern already exists: `trx.after("commit")` in `app/services/product_alerts.ts:309`.
- **Public writes that never invalidate:**
  - order, refund and return stock movements (`app/services/inventory_service.ts:153-162`, whose comment wrongly says stock is never cached; `product_transformer.ts:94,225,301-322` emit it);
  - product import and its rollback (`app/jobs/run_import_job.ts`);
  - media edits and deletes (`admin/media_controller.ts`);
  - review moderation and replies (`start/routes/admin_catalog.ts:102-103`, `admin_review_replies.ts`);
  - platform `currency_code` changes (`platform/tenants_controller.ts:291` busts only tenant resolution);
  - taxonomy renames, which leave product detail (embedded category/brand names and slugs) stale for 5 min;
  - product writes, which leave the collection header `product_count` stale.
- **Banners.** Admin banner writes moved to the Composer (`start/routes/admin_merchandising.ts:15-19`), and only demo seeding calls `bannersChanged`.

### Further findings

- **F-11. Every API request costs about 3 Postgres round-trips, even on a Redis hit.** The tenant middleware opens a transaction and `set_config('app.current_tenant')` for every request (`tenant_context_middleware.ts:123-153`). Combined with F-2/F-4 fan-out, one home view holds a pooled connection 20–37 times.
- **F-12. Listing SQL is not index-friendly.**
  - Price filters and sorts, discount and `on_sale` use correlated per-row subqueries (`app/services/merchandising/catalog_sql.ts:10-39`). `popularity` runs a correlated `count(*)` on reviews per product.
  - `products` has only single-column indexes (`database/migrations/1747200120000_create_products_table.ts:44-48`).
  - Search is `ILIKE '%q%'`, with no trigram index; Meilisearch is unused by the storefront.
  - Each list query preloads every locale's translations, including full descriptions.
  - `home-collections` is about 56 queries per miss (`collection_service.ts:243-265`); product detail is about 15 preloads per miss.
- **F-13. Card payloads are fat.** `ProductTransformer.toObject` (`product_transformer.ts:56-95`) ships sku, gtin, dimensions, tax/shipping class and `gallery_image_urls` for every card. Detail exposes per-row stock quantities publicly (`:301-322`).
- **F-14. Server actions are used for reads.**
  - `reloadCart` (`lib/client/use-cart.ts:40`, `use-checkout.ts:390`)
  - `loadCities` (`lib/client/use-cities.ts:24`)
  - `loadDeliverySlots` (`use-checkout.ts:187`)
  - `loadProductsByIds` (`actions/recently-viewed.ts:52`)
  
  Actions are POSTs: they are serialized one at a time per client, block router transitions while pending, and can never be HTTP-cached. Reads belong in `/api/*` GET route handlers, as `/api/products` already does.
- **F-15. React Query defaults are mostly sound** (`lib/client/query-provider.tsx:226-233`: `staleTime` 30 s, `retry` 1, `refetchOnWindowFocus` false). Gaps:
  - `gcTime` is the 5-min default, so infinite listings lose their pages after 5 min away (`use-infinite-products.ts:118-125`).
  - The cache is seeded only from the root layout's props, which forces that layout to be dynamic (F-1).
  - There is no cache for signed-in recently-viewed (it is server-rendered per page).
  - The session is never refetched.
- **F-16. Images.**
  - The optimizer is fine per hit (4 ms HIT, 125 ms MISS; the 1-year `max-age` is inherited from MinIO's `immutable`). But `.next/cache/images` is container-local with no volume (`deploy/compose.yaml:213-220`), so every deploy re-optimizes every image on first view.
  - Originals are about 75 KB WebP even when shown at 48 px. Only the PDP gallery's first image and the first cart lines get `priority` (`pdp/gallery.tsx:118,169`, `cart/cart-view.tsx:208`); the home hero/banner image is not prioritized in every variant (`home/banner-art.tsx:41`).
  - `priority` is deprecated in 16 in favour of `preload`.
  - No `images.minimumCacheTTL`.
- **F-17. Fonts.** Vazirmatn and Inter are both preloaded (`lib/fonts.ts:4-15`). Inter is only a Latin fallback, so its preload competes with the LCP image on Persian pages. The Composer pairings correctly use `preload: false` (`lib/theme-fonts.ts`).
- **F-18. Observability gaps.**
  - The API has no per-request access log, only Prometheus histograms (`app/middleware/metrics_middleware.ts:25-38`).
  - The web forwards no `x-request-id`, so calls can't be grouped per render.
  - There is no RUM (real-user monitoring) at all: the beacon (`lib/audience/beacon.tsx`) sends pageviews only.
- **F-19. Third parties: none.** No external scripts, tags or fonts at runtime (`next/font` self-hosts), so there is nothing to defer.
- **F-20. JS.**
  - Per route it is 266–380 KB gzipped (home, mobile: 266 KB). The heaviest shared chunks are 72 KB (react-dom), 39 KB and 36 KB.
  - The Composer editor's zod chunk (122 KB gzipped) is correctly **not** loaded for shoppers, so the lazy boundary holds.
  - Listing pages add Base UI Drawer chunks (filters sheet) eagerly.
  - Hydration on a slow phone costs about 850 ms of input delay (§1.2 throttled INP~).
- **F-21. Deploy topology.**
  - There is a single `web` container with no Redis access: it is on the `edge` network only, while Redis sits on `data` (`deploy/compose.yaml:217,311`).
  - There is no `.next/cache` volume, and no CDN by default (ArvanCloud is optional, `deploy/RUNBOOK.md:100-134`).
  - Server-side API calls go web → Caddy (TLS) → api, because compose never sets `API_BASE_URL` (Dockerfile `:12-14`, compose `:139-143`). That is a TLS handshake hop that `http://api:3333` would skip.

---

## 3. Design

### 3.1 Next 16.4 features used

The source of truth is the installed docs under `node_modules/next/dist/docs/01-app/`: `cacheComponents.md`, `partialPrefetching.md`, `use-cache*.md`, `cacheLife.md`, `cacheTag.md`, `revalidateTag.md`, `cacheHandlers.md`, `staleTimes.md`, `link.md`, `migrating-to-cache-components.md`, `self-hosting.md`, `cdn-caching.md`.

```ts
// next.config.ts (target)
cacheComponents: true,          // PPR becomes the default rendering model
partialPrefetching: true,       // one App Shell per route on the client, shared by all links
cacheLife: {
  shop:    { stale: 300, revalidate: 300, expire: 3600 },  // public shop data: client 5 min, server SWR after 5 min, hard 1 h
  catalog: { stale: 60,  revalidate: 300, expire: 3600 },  // lists/prices: client 1 min
  static:  { stale: 3600, revalidate: 86400, expire: 604800 }, // regions, message-free reference data
},
cacheHandlers: { remote: require.resolve("./cache/redis-handler.mjs") },  // shared across instances (Phase 3)
cacheMaxMemorySize: 64 * 1024 * 1024,   // the per-instance `use cache` LRU (default 50 MB)
experimental: { staleTimes: { dynamic: 30, static: 300 } },  // Phase 1 quick win, before CC lands
images: { minimumCacheTTL: 31536000 /* media URLs are content-hashed */ },
```

Things that change under Cache Components and must be handled:
- **Segment configs.** `export const dynamic = "force-dynamic"` in `app/%5F%5Feditor/page.tsx:7` must go; `dynamic`, `revalidate` and `fetchCache` exports error.
- **Request-time APIs.** `cookies()`, `headers()`, `searchParams` and `Date.now()` must sit under `<Suspense>`/`loading.tsx` and never inside `use cache`.
- **Invalidation calls.** `revalidateTag(tag, profile)` **requires the second argument** in 16.4 (`{ expire: 0 }` = immediate miss, `"max"` = SWR). `updateTag` only works in Server Actions.
- **Cache keys.** A `use cache` key is the build id + the function id + the serialized arguments (and any root params it reads). **The Host is not part of it.**

### 3.2 How the tenant becomes part of every cache key

There are two layers, introduced in this order.

**Data layer (Phase 2, works regardless of routing).**
- Every public loader becomes a pure, explicitly keyed cached function:
  ```ts
  // lib/data/public.ts
  export async function listProductsCached(tenant: TenantKey, locale: Locale, query: CanonicalQuery) {
    "use cache: remote";
    cacheLife("catalog");
    cacheTag(`t${tenant.id}`, `t${tenant.id}:catalog`);
    const res = await publicApi(tenant, locale).GET("/api/v1/products", { params: { query } });
    for (const p of res.data.data) cacheTag(`t${tenant.id}:product:${p.id}`);
    return res.data;
  }
  ```
  `TenantKey = { id: number; ref: string }`.
- `publicApi(tenant, locale)` is a new **cookie-free** SDK client factory in `lib/api.ts`, the one place allowed to call the API without session headers. It never forwards the bearer token or the cart cookie, and it reads no request API.
- **The tenant is always an argument, never ambient.** That makes it impossible for one shop's entry to answer another shop: the key includes `tenant.id`, and every tag is prefixed `t{id}:`.
- A lint rule (`raayti/use-cache-tenant-arg`, in `toolings/lint`) enforces that any function with `"use cache"` in `lib/data/public.ts` takes a `TenantKey` first argument and never imports `#/lib/session` or `next/headers`.
- The proxy's tenant lookup becomes `getTenantByRef(ref)`, an in-process LRU with a 60 s TTL plus tag `tenant:{ref}`. The proxy cannot use `use cache` (per `proxy.md`). `x-raayti-tenant-data` stays as the fast path for the render.

**Route layer (Phase 4, for the cached shell).**
- For PPR to produce a meaningful *shell*, the layout must not read `headers()`. Otherwise the whole layout becomes a dynamic hole.
- The proxy therefore rewrites to `/bazaar/{tenantRef}/{locale}/…` (today it is `/bazaar/{locale}/…`), and the tree moves to `app/bazaar/[tenant]/[locale]`. The tenant is then a **route param**, which the cache key includes when it is read.
- `[tenant]` is never addressable from outside, because the proxy is the only way in (it already blocks `/bazaar/*`, `proxy.ts` reserved-segment rule).
- **Spike first (Phase 0):** confirm in 16.4 that a route whose params are not in `generateStaticParams` gets its shell cached per param at runtime, rather than as a single fallback shell. The relevant docs are `incremental-static-regeneration-cache-components.md` and `ppr-platform-guide.md`. Note that `generateStaticParams` returning `[]` is a build error. If runtime per-param shells are not cached, the data layer still gives us cache-hit renders (~5–15 ms of server work) and we stop there.

### 3.3 Tag taxonomy

Every tag is prefixed `t{tenantId}:`. The bare `t{tenantId}` tag is attached to every entry: it is the "purge this shop" switch for a template, domain or plan change.

| Tag | Attached to | Busted by (API `CacheInvalidation` method) |
|---|---|---|
| `t{id}` | everything | `tenantChanged` (template_key, status, domain, plan) |
| `t{id}:tenant` | tenant profile, branding, theme stylesheet, money config | `designPublished`, branding settings, currency settings, platform tenant patch |
| `t{id}:design` | the published design document plus refs | `designPublished` (publish, restore), `collectionsChanged`, `taxonomyChanged` (refs embed names) |
| `t{id}:page:{home\|listing\|product}` | page-level cached components (zones) | `designPublished` (all pages: the theme can change everything) |
| `t{id}:catalog` | every product list, rail, count, price span | `productChanged*`, import, `dealsChanged`, `collectionsChanged`, review moderation (popularity sort) |
| `t{id}:product:{pid}` | product detail, variations, every list containing it (tagged per row) | `productChanged(pid)`, media edits on its images, stock movements (always), review moderation |
| `t{id}:stock-status` | lists (they show "out of stock" and filter by it) | stock movements **only when `stock_status` flips** (quantity-only changes bust `product:{pid}` alone) |
| `t{id}:categories` | category tree, category pages, shell menus | `taxonomyChanged` (categories) |
| `t{id}:taxonomy` | brands, attributes plus terms, tags | `taxonomyChanged` |
| `t{id}:deals` | deals block, `/deals` | `dealsChanged`, order deal counters |
| `t{id}:collections` / `t{id}:collection:{slug}` | home collection rails, collection header | `collectionsChanged`, product writes (count) |
| `t{id}:banners` | placements | `designPublished` (banner slides now live in the design), `bannersChanged` |
| `t{id}:reviews:{pid}` | review list | review create (approved), moderation, reply |
| `t{id}:shipping` | regions, shipping methods (public part of estimates) | `shippingZonesChanged` |

**Time-based flips.** A sale window start or end, or a deal start or end, is not a write. A cached function that returns products computes `secondsUntil(nextBoundary(products))` and calls `cacheLife({ revalidate: min(300, that) , expire: … })`. The API already does this for detail (`products_controller.ts:274-278`). Its list caches need the same treatment: the list cache TTL should be capped to the next boundary.

### 3.4 API → web revalidation webhook

```
admin write ─► controller ─► CacheInvalidation.productChanged(tenantId, pid)
                                  │  (today: Bentocache deleteByTag inside the trx)
                                  ▼
                currentTrx().after("commit", () => {
                    cache.deleteByTag(...)                    // API Redis (moved after commit: fixes F-10)
                    StorefrontRevalidateJob.dispatch({ tenantId, tags })   // @adonisjs/queue, database driver
                })
                                  │  job: coalesce 250 ms per tenant, dedupe tags, retry 5× with backoff
                                  ▼
        POST {STOREFRONT_INTERNAL_URL}/api/internal/revalidate        (http://web:3000 on the edge network)
        headers: x-raayti-signature: t=<unix>,v1=<hex HMAC-SHA256(secret, t + "." + body)>
        body:    { "tenant_id": 4, "tags": ["t4:product:812","t4:catalog"], "id": "<uuid>" }
                                  ▼
web app/api/internal/revalidate/route.ts
    - reject unless signature valid (timingSafeEqual), |now − t| ≤ 300 s, id not seen (LRU of ids, 10 min)
    - reject any tag not prefixed `t{tenant_id}:` or equal to `t{tenant_id}` (a leaked secret still can't purge other shops' namespaces)
    - for tag of tags: revalidateTag(tag, { expire: 0 })      // immediate miss: the next request reads fresh
    - 204
```

- **Signing.** Reuse `signHmacSha256` / `verifyHmacSha256` (`app/services/payments/psp_signature.ts:4-13`). The secret `STOREFRONT_REVALIDATE_SECRET` is shared by api, worker and web via compose env.
- **Single choke point.** Every public bust goes through `CacheInvalidation`. The three direct callers move into it first: currency in `settings_general_controller.ts:68`, tenant in `platform/tenant_cache.ts:12`, settings in `settings_service.ts:93-94`.
- **Writes that are missing today** get calls: inventory movements, import and rollback, media, reviews, currency_code, and taxonomy → `catalog` (F-10).
- **Failure mode.** If the web is down, the job retries. If it still fails, the 5-min `revalidate` in `cacheLife` is the safety net. Each send is logged and counted (`raayti_storefront_revalidate_total{result}`).
- **Why `{ expire: 0 }` and not `"max"`.** Owner decision 1 is *instant*. `"max"` would serve one more stale response, which is fine for a blog but not for a price. The cost is one blocking miss per busted entry.

**Multiple instances: a shared cache handler, not per-instance memory.**
- With the default in-memory handler, `revalidateTag` only clears the instance that received the webhook. With more than one `web` replica, the others keep serving stale data until their TTL runs out. Memory is also lost on every deploy, so every deploy is a cold start.
- Today there is exactly one `web` container (`deploy/compose.yaml:213-220`), so per-instance memory would *work*. But the plan should not paint us into a corner.
- **Recommendation: `"use cache: remote"` + a Redis `cacheHandlers.remote`**, implementing the documented interface (`get`, `set`, `refreshTags`, `getExpiration`, `updateTags`):
  - entries are stored as `next:e:{key}` with a TTL equal to `expire`, so `volatile-lru` on the shared Redis can evict them;
  - tag expirations are stored as `next:tag:{tag}` → ms timestamp;
  - `refreshTags` pulls the tag timestamps changed since the last check (a sorted set `next:tags` scored by time), so all instances agree within one request;
  - a small per-instance L1 (LRU, 10 MB) sits in front of Redis.
- Plain `"use cache"` stays in-memory for cheap per-instance things (message catalogs, the theme stylesheet string).
- **Compose changes:** `web` joins the `data` network, gets `REDIS_*` env, a separate logical DB (`REDIS_DB=2`) or a `next:` key prefix, and `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` + `deploymentId` pinned so replicas agree (`self-hosting.md`).

### 3.5 Edit-mode bypass

Composer edit mode and drafts must **never** be cached, at any layer:

1. **Draft Mode.** `/__editor/start` already exchanges the editor token. It additionally enables Next's `draftMode()` for the shop origin (the `__prerender_bypass` cookie). Per the docs, in draft mode every `use cache` function **re-executes and stores nothing**. That is the built-in guarantee that a draft render never writes into a shared entry and never reads a shopper entry. The frame render reads the draft only when `draftMode().isEnabled` **and** the API validates the editor session (today's `editorContext`, `composer/runtime/resolve-design.ts:19-25`).
2. **`resolveDesign` split.** `publishedDesign(tenant, template)` is `use cache: remote` with tags `t{id}:design` and `t{id}:page:*`. The draft path (`getDraftDesign`, `apiEditor`) stays uncached and is reachable only under draft mode.
3. **HTTP layer.** The proxy keeps `Cache-Control: private, no-store`, `Vary: Cookie` and `noindex` for any request with an editor cookie (`proxy.ts:86-94`). Next replaces any `Vary` a page sets, so Caddy appends `Vary: Cookie` for editor cookies at the edge (`deploy/caddy/Caddyfile`, `@composer_editor`). With a CDN (§3.10), requests carrying the editor or draft cookie must bypass the CDN.
4. **Messages.** `i18n/request.ts` stops reading `headers()`. The Composer catalog is loaded by the frame-agent mount instead (it is already lazy), so the shopper layout no longer depends on the frame header.
5. **Version preview.** The editor's read-only preview of a published version (`?_cmp=frame&_cmpv=<id>` → `x-raayti-composer-version`, `getDesignVersion()` in `lib/data.ts`) is another editor-only render and follows the same rule: draft mode only, never cached.
6. **Test.** A Japa/Playwright check publishes nothing, opens the frame with a draft change, then loads the same URL as a shopper and asserts the draft is absent. It also asserts the shopper response is a cache hit afterwards (check the `x-nextjs-cache` / `x-nextjs-stale-time` headers).

### 3.6 Personal holes (components to split)

**Rule:** the public part renders inside cached functions with no request APIs. Anything that reads cookies goes behind a `<Suspense>` boundary whose fallback has the same box (zero CLS) and streams in live.

| Hole | Today | Split into |
|---|---|---|
| Query-cache seed (cart, favourites, session) | props of the root layout (`app/bazaar/[locale]/layout.tsx:70-77,106`) | `<Suspense fallback={null}><SessionSeed/></Suspense>` at the end of `<body>`. It is a server component reading the cookies and rendering a client `<SeedQueryCache seed>` that calls `setQueryData`. Badges render "unknown" (no number, same width) until it lands. |
| Header: account menu, cart badge | `signedIn` prop from `(shop)/layout.tsx:139-147` | `useSession()` / `useCart()` only (already query-backed), no server prop |
| Header deliver-to | `shell.deliverTo` (`load-shell.ts:48`, `lib/page-models/deliver-to.ts`) | `<Suspense><DeliverToHole/></Suspense>`. Regions become a cached `static` loader; addresses and the cookie stay live. |
| "Editing" bar | `getEditorSession()` in the root layout (`:83`) | inside the `SessionSeed` hole (no cookie → no call) |
| Home recently viewed | `loadHomeRails` → `getMe()` (`home/load-home.ts:117`) | public `loadHomeRails(tenant, locale)` without `me`. The rail is client-only via `useRecentlyViewed`, with signed-in shoppers reading a new GET `/api/recently-viewed`. |
| PDP viewer, alerts, recently viewed, shipping estimate | `loadProductPage` (`lib/page-models/product.ts:141-158,276`), `product/[slug]/page.tsx:48-54` | public `loadProductPublic(tenant, locale, slug)` (product, variations, reviews, attributes, related, brand rail) plus `<Suspense><PdpViewerHole productId/></Suspense>` (alerts, recently viewed rail, the "notify me" state) and `<Suspense><ShippingEstimateHole price/></Suspense>`. Hearts are already query-backed. |
| Countdowns | server `now` prop (F-9) | `useNow()` on the client. The server renders the absolute deadline (`<time dateTime>`) and a fixed-width placeholder, so there is no hydration mismatch and no CLS. |
| Cart, checkout, account, login | fully dynamic | stay dynamic. Their *chrome* (header/footer from the cached shell) is still reused. |
| Session-dependent prices | none today (lists are cached by the API with `is_favorite: false`) | If customer-group pricing arrives, price blocks become per-card holes keyed by a `price_group` cookie. That is noted, not built. |

### 3.7 React Query layer

- **One client** (unchanged), seeded by the `SessionSeed` hole instead of layout props. That decouples the cache from the root layout, which then becomes cacheable.
- **Defaults:**
  - `staleTime: 60_000`;
  - `gcTime: 30 * 60_000`, so listings and suggestions survive a long back trip;
  - `refetchOnWindowFocus: false`;
  - `refetchOnReconnect: true`;
  - `structuralSharing` on.
- **Per-key overrides:**
  - `cart`: `staleTime: Infinity`, plus refetch on `visibilitychange` if hidden for more than 5 min (another tab may have changed it), through the new GET `/api/cart`;
  - `favorites` and `session`: `Infinity` (written by mutations);
  - `products.*`: 60 s;
  - `suggest`: 5 min;
  - `cities`: `Infinity`.
- **Reads leave server actions** (F-14). New route handlers:
  - GET `/api/cart`
  - GET `/api/regions/{id}/cities` (public, `Cache-Control: public, max-age=86400`, per tenant via Host)
  - GET `/api/cart/delivery-slots`
  - GET `/api/recently-viewed`
  
  Public ones set `Cache-Control: public, max-age=60, stale-while-revalidate=300` and `Vary: Host, Accept-Language`.
- **Cart mutations stop calling `refresh()`** (F-5). The returned cart already updates every badge. Keep `refresh()` only where server-rendered output actually depends on the write (sign-in and sign-out, deliver-to change → estimates, address book). Server actions that only change cookies already invalidate the client router per the docs.
- **Prefill the query cache from server pages.** The listing's first page is passed as `initialData` (already the case, `use-infinite-products.ts:122`). Also put `initialDataUpdatedAt` from the server, so a 60 s-old page is not treated as brand new.

### 3.8 Prefetch policy

**One `<ShopLink>`** in `templates/bazaar/ui/link.tsx` wraps `#/lib/i18n/navigation` `Link`. A lint rule bans raw `Link` in bazaar views.

| Trigger | Behaviour |
|---|---|
| Viewport (default) | `prefetch="auto"` + `partialPrefetching`: fetches the route's **App Shell once**, shared by every link to that route. 100 product cards cost one `/product/[slug]` shell, not 100 renders (fixes F-4). |
| `pointerenter` (fine pointer, 80 ms dwell), `touchstart`, `focus` | `router.prefetch(href)` once per href per 5 min. This resolves params plus cached content (the PDP's public body), so the tap that follows renders from the client cache. |
| Bottom nav, header logo, mega-menu roots | `prefetch={true}` (full) on idle (`requestIdleCallback`) after load: these are the routes every session uses. |
| Save-Data, `effectiveType` in `slow-2g`/`2g`, or `deviceMemory ≤ 2` | Viewport prefetch off. Only touchstart/hover prefetch. No idle full prefetches. |
| Concurrency | At most 2 intent prefetches in flight; newer intents cancel queued older ones. |
| Never prefetch | cart, checkout, account, login, `/__editor`, external links, links with `?_cmp`. |

**Revisit behaviour (decision 3).**
- With Cache Components, a route's public shell is cached on the client for its `cacheLife.stale` (60–300 s). A click revisit inside that window renders instantly; after it, the shell still renders instantly from the prefetch cache and only holes stream.
- For the "show, then refresh quietly" part: a `useQuietRefresh()` hook in the bazaar providers calls `router.refresh()` inside `startTransition` when a route is shown from cache and its entry is older than 60 s. The old UI stays on screen until the fresh payload lands, with no skeleton. Server-side this is a cache hit, so it costs about a millisecond.
- **Phase 1 bridge (before Cache Components):** `experimental.staleTimes: { dynamic: 30, static: 300 }` alone removes the skeleton on revisits within 30 s. It is safe because cart and session are client-side.

### 3.9 API-side fixes

| # | Fix | Where |
|---|---|---|
| A1 | Move cache busts **after COMMIT** (`currentTrx().after("commit", …)`), and dispatch the revalidate job there | `app/services/cache_invalidation.ts` |
| A2 | Add the missing invalidations: inventory movements (`product:{pid}`; `stock-status` on flip), import and rollback, media, review moderation and replies, platform currency_code, taxonomy → catalog, product → collections count | `inventory_service.ts:153`, `jobs/run_import_job.ts`, `admin/media_controller.ts`, review controllers, `platform/tenants_controller.ts:291` |
| A3 | Batch endpoint for terms: `GET /attributes?include=terms` (one call, cached 30 min) | `catalog/attributes_controller.ts` + OpenAPI + SDK |
| A4 | Facets endpoint: `GET /products/facets?…` returning price min/max (and later counts) in one cached query, replacing the two probes | `catalog/products_controller.ts`, `product_listing.ts` |
| A5 | Card projection: `?fields=card` (or a separate `ProductCard` schema) without sku/gtin/dimensions/gallery; preload only the active locale's translation | `product_transformer.ts`, `products_controller.ts:82` |
| A6 | Indexes: `products (tenant_id, status, deleted_at, menu_order)`, `(tenant_id, status, created_at)`, `(tenant_id, featured) WHERE status='publish'`; `inventory_items (product_id, stock_status)`; `deals (product_id, is_active, ends_at)`; `product_reviews (product_id, status, created_at)`; `pg_trgm` GIN on `product_translations(name)` (or route search to Meilisearch) | new migrations |
| A7 | Denormalize the sortable price: `products.current_price_minor` + `review_count`, kept by the price/deal/review writers and a scheduled boundary job, replacing the correlated subqueries for sort and filter | `catalog_sql.ts`, writers |
| A8 | home-collections in one round: resolve every collection's ids, then one product query | `collection_service.ts:243-265` |
| A9 | Skip the tenant transaction for cache hits: resolve the cache *before* `BEGIN` for `GET /storefront/*` and catalog GETs, or open the transaction lazily on first DB use | `tenant_context_middleware.ts:123-153` |
| A10 | Stop leaking per-row stock quantities in public detail (only `stock_status` plus a capped "only N left") | `product_transformer.ts:301-322` |
| A11 | Access log: one ndjson line per request (`request_id, route, status, duration_ms, tenant_id, cache: hit\|miss`); the web forwards `x-request-id` per render | `metrics_middleware.ts`, `lib/api.ts` |
| A12 | Reviews list: paginate | `catalog/reviews_controller.ts:30` |

### 3.10 Web-side fixes outside caching

- **Messages.** Pass only the client namespaces to `NextIntlClientProvider`: `messages={pick(messages, CLIENT_NAMESPACES)}`. Server components keep the full catalog. Expect −60–80 KB raw per page.
- **Images.**
  - Cards declare an exact `sizes` (e.g. `(min-width:1024px) 192px, 45vw`) and the card widths drop to `[128, 192, 256, 384]`, which cuts `srcSet` text roughly in half.
  - Rails below the first two render their cards through a `content-visibility: auto` wrapper, and the composed zones already stream after `eager` sections.
  - The hero/banner LCP image gets `preload` (`priority` is deprecated).
  - Add a persistent `.next/cache` volume in compose, or move to a media CDN loader (owner decision, §6).
- **Fonts.** `preload: false` on Inter.
- **API from the web server** goes over `API_BASE_URL=http://api:3333`, skipping a TLS hop through Caddy. That needs `TRUST_PROXY`/`X-Forwarded-*` handling for the client IP; the web already forwards nothing IP-based except the beacon.
- **Waterfalls (F-7).** Start the listing in parallel with `resolveDesign` (sort is applied after), and start deals and listing together.

### 3.11 Web Vitals collection

**Client.**
- Add `web-vitals` (new dependency, §5). Use `onLCP`, `onINP`, `onCLS`, `onTTFB` and `onFCP`, with attribution for LCP and INP, in `lib/audience/vitals.ts`. It is mounted by `AudienceBeacon` (`lib/audience/beacon.tsx`), never in edit mode.
- Batch the metrics and flush on `visibilitychange=hidden` / `pagehide` with `sendBeacon("/api/visit", …)` using a second body kind:
  ```json
  { "k": "v", "p": "/product/…", "nav": "navigate|reload|back-forward|back-forward-cache|soft",
    "m": [{ "n": "LCP", "v": 1840, "r": "needs-improvement", "id": "v5-…", "el": "img" }, …] }
  ```
- `useReportWebVitals` from `next/web-vitals` was considered. It gives `Next.js-route-change-to-render` but no attribution and no INP-at-hide batching. The `web-vitals` package (which Next uses internally) is used directly, and the route-change metric is taken from `instrumentation-client.ts` `onRouterTransitionStart` (flag `experimental.instrumentationClientRouterTransitionEvents`).
- Sampling: 100% under 10 k pageviews per day per shop, else 25%. The rate is chosen server-side and sent in the seed.

**Web route.**
- `/api/visit` accepts `k: "v"`, reuses `buildVisit`'s bot/prefetch/webdriver drop and the `raayti_vid` cookie, and forwards to `POST /api/v1/storefront/vitals`.

**API.**
- **Raw table `analytics_vitals`:**
  - columns: `tenant_id`, `session_id` (nullable FK), `occurred_at`, `path` (normalized like pageviews), `template`, `metric` (enum `LCP|INP|CLS|TTFB|FCP`), `value real`, `rating` (enum), `nav_type`, `device`, `connection` (`4g`, …), `lcp_element`;
  - indexes: BRIN on `occurred_at`; FORCE RLS plus the `tenant_isolation` policy (same as `analytics_events`);
  - retention: 30 days via `pruneAudience`.
- **Rollup `analytics_vitals_daily`:** keyed by (tenant_id, day, metric, dimension `total|device|page|template`, key) → `p75` (`percentile_cont(0.75)`), `samples`, `good`, `ni`, `poor`. It is rebuilt inside `rollupAudience` every 15 min, in the same transaction, and busts the existing `adminAudience` tag.
- **Ingest volume** is about 1 row per metric per pageview (≈4–5× pageviews). The insert is a plain multi-row INSERT with no advisory lock. If volume demands it, buffer through Redis (the seam AGENTS.md already names).

**Admin.**
- A "Speed" card on the Audience report (`apps/admin/src/views/analytics/audience/audience-view.tsx`):
  - three p75 tiles (LCP, INP, CLS) with good / needs-improvement / poor bars, using the `AudienceCard` shell in `audience-cards.tsx`;
  - a per-page table (`ReportTableCard`) sorted by poor share;
  - a device split.
- Endpoint: `GET /admin/reports/audience/vitals` (same validator and caching as `sources`/`pages`). It is a separate endpoint, so the `AudienceWindow` schema stays stable.

**Console.**
- `GET /platform/tenants/{id}/vitals` (cross-tenant, `postgres_admin`) plus a **Speed** tab beside `UsageTab` (`apps/platform/src/components/shop/`), reusing `InfraChart`.
- A fleet table of p75 per shop, with regressions week over week.

### 3.12 Measuring (kept in the repo)

`apps/web/scripts/perf-measure.mjs` (in this branch) is the before/after tool:

```sh
# against a running shop (spin or next start); --api-log needs PERF_API_LOG (see below)
node apps/web/scripts/perf-measure.mjs --base https://electro.web.local.raayti.localhost:13143 \
  --routes "/,/products,/category/<slug>,/product/<slug>,/deals,/cart" --runs 3 --device mobile --throttle \
  --label before --out perf-out
node apps/web/scripts/perf-measure.mjs --compare perf-out/before.json perf-out/after.json
```

- It measures cold and warm loads, TTFB/FCP/LCP/CLS/INP~, JS and total bytes, request counts, and a click/back/forward tour that records skeletons and RSC requests per navigation.
- **Hydration INP (round 2, B0).** Both `perf-measure.mjs` and `scripts/perf/runtime-web.mjs` use one method, `scripts/hydration-inp.mjs`: a fresh visit taps a point with nothing interactive under it (text first) every 100 ms from first contentful paint until the page has loaded and stayed quiet for 1.5 s, at 4× CPU on the throttled phone; INP is `web-vitals`' INP for the visit (the slowest tap), reported with its attribution (input delay, processing, presentation delay, the long animation frames and their scripts). `runtime-web.mjs` keeps a gzipped Chrome trace of each route's first run. The older INP~ numbers above (one click after load, or one tap at FCP) are not comparable with it. What the method found: the slowest tap's time is mostly React hydrating the tapped boundary synchronously on `pointerdown` (processing 200–600 ms at 4× CPU), not waiting behind a long task.
- Phase 1 makes the API-call counter permanent: `lib/api.ts` writes one ndjson line per call when `PERF_API_LOG` is set (server-only, off by default). Until then, the local patch in the scratchpad (`local-instrumentation.patch`) does it.
- The production target for "after" is `next build && next start` with `API_BASE_URL` set to the spin API and `dangerouslyAllowLocalIP` enabled locally (§1.1).

### 3.13 Targets

These are the acceptance criteria for the "after" run, using the same script and machine. RUM targets apply to p75 on real users once collection is live.

| Metric | Baseline (prod, mobile) | Target |
|---|---|---|
| API calls per home view (cold, incl. prefetch) | 27–37 | **≤ 3** on a warm cache (session seed only); 0 for a guest |
| API calls per add-to-cart | 1 + ~20 (refresh) | **1** |
| Click revisit skeleton | always | **never** within 5 min; shell instant after |
| Click to new route (throttled mobile) | 417–2129 ms | **< 300 ms** to shell, holes < 600 ms |
| Home HTML gzipped | 166 KB | **< 90 KB** |
| LCP throttled mobile cold (home / PDP) | 2576 / 2932 ms | **< 1800 ms** |
| INP~ during hydration (throttled) | ~850 ms | < 300 ms (RUM INP p75 < 200 ms) |
| TTFB (cache hit, prod) | 50–90 ms (all miss) | < 30 ms |

---

## 4. Work split

Phases are sequential. Inside a phase the work packages (WP) own disjoint files and can run in parallel; per AGENTS.md, writes to shared modules are serial. Every package ends with a `perf-measure.mjs --compare` run in its PR.

### Phase 0: spikes (1 agent, 1–2 days, throwaway branch)
- **S1.** Under 16.4 CC: a tenant root param with no `generateStaticParams`. Is the shell cached per param at runtime? How do next-intl `setRequestLocale` and `[locale]` interact?
- **S2.** Draft mode inside the proxy-rewritten tree: the cookie scope on custom domains, and whether `use cache` is bypassed.
- **S3.** Redis `cacheHandlers.remote` prototype against the spin Redis: two `next start` instances, `revalidateTag` on one, read on the other.
- **Output:** a go/no-go per item, appended to this doc.

### Phase 1: quick wins, no architecture change (≈ 1 week)

| WP | Owner files | Content |
|---|---|---|
| 1a web-router | `next.config.ts`, `templates/bazaar/ui/link.tsx` (new), bazaar views' `Link` imports, new lint rule in `toolings/lint` | `staleTimes {dynamic:30, static:300}`; `ShopLink` with intent prefetch and Save-Data guard; `prefetch={false}` on dense card grids until partial prefetching |
| 1b web-actions | `src/actions/*`, `lib/client/use-cart.ts`, `use-cities.ts`, `use-checkout.ts`, `actions/recently-viewed.ts`, new `app/api/{cart,regions,cart/delivery-slots,recently-viewed}/route.ts` | Drop `refresh()` from cart mutations; move read actions to GET route handlers; React Query defaults (`gcTime`, cart visibility refetch) |
| 1c web-payload | `app/bazaar/[locale]/layout.tsx` (messages prop only), `lib/i18n/*`, `lib/fonts.ts`, `templates/bazaar/product/product-image.tsx`, card `sizes` | Client message namespaces; Inter preload off; card `sizes`/widths; LCP `preload` |
| 1d web-fanout | `lib/data.ts` (attributes), `lib/page-models/catalog.ts`, `products/page.tsx`, `deals/page.tsx` | Parallelize the waterfalls; brands only when the search opens (`/api/suggest` returns brand hits) |
| 1e api-correctness | `app/services/cache_invalidation.ts`, `inventory_service.ts`, import job, media, reviews, platform tenants, settings_general | A1 + A2 + A10 + A11 (correct, complete, after-commit invalidation; access log) |
| 1f measure | `apps/web/scripts/perf-measure.mjs`, `lib/api.ts` (PERF_API_LOG only) | Permanent instrumentation; record the "after Phase 1" numbers here |

### Phase 2: data cache plus invalidation (≈ 1.5 weeks)

| WP | Owner files | Content |
|---|---|---|
| 2a web-data | `lib/data/public.ts` (new), `lib/api.ts` (`publicApi`), `lib/data.ts` (personal loaders only), `lib/page-models/*`, `templates/bazaar/home/load-home.ts`, `shell/load-shell.ts`, `composer/runtime/resolve-design.ts` | `use cache` + `cacheLife` + `cacheTag` per §3.2–3.3, tenant as argument, boundary-aware lifetimes, personal data removed from public loaders |
| 2b web-revalidate | `app/api/internal/revalidate/route.ts` (new), `lib/revalidate/*` | Signed webhook receiver, tag namespace guard, replay guard, tests |
| 2c api-notify | `app/jobs/storefront_revalidate_job.ts` (new), `cache_invalidation.ts` (dispatch), `start/env.ts`, `config/*` | Job + coalescing + HMAC + metrics; `STOREFRONT_INTERNAL_URL`, `STOREFRONT_REVALIDATE_SECRET` |
| 2d api-perf | migrations, `catalog_sql.ts`, `product_listing.ts`, `product_transformer.ts`, `collection_service.ts`, attributes/products controllers, OpenAPI + SDK codegen | A3–A8, A12 |
| 2e lint | `toolings/lint` | `use-cache-tenant-arg`, ban `next/headers` + `#/lib/session` in `lib/data/public.ts` |

### Phase 3: shared cache plus deploy (≈ 3 days)

| WP | Owner files | Content |
|---|---|---|
| 3a cache-handler | `apps/web/cache/redis-handler.mjs` (new), `next.config.ts` (`cacheHandlers`, `cacheMaxMemorySize`) | Redis handler (§3.4) with L1, TTL, tag timestamps, error-swallowing `get` |
| 3b deploy | `deploy/compose.yaml`, `.env.production.example`, `RUNBOOK.md`, `apps/web/Dockerfile` | web on the `data` network, REDIS env, `API_BASE_URL=http://api:3333`, revalidate secret, `.next/cache` volume (images), `deploymentId` and the actions key |

### Phase 4: cached shell plus holes (≈ 2 weeks; gated on S1/S2)

| WP | Owner files | Content |
|---|---|---|
| 4a web-routing | `proxy.ts`, `lib/templates/rewrite.ts` (+ tests), move `app/bazaar/[locale]` → `app/bazaar/[tenant]/[locale]`, `route-parity.test.ts` | Tenant as route param; `cacheComponents` + `partialPrefetching` on; remove `force-dynamic`; draft-mode bypass (§3.5) |
| 4b web-holes-shell | `app/bazaar/[tenant]/[locale]/layout.tsx`, `(shop)/layout.tsx`, `templates/bazaar/shell/*`, `lib/client/query-provider.tsx`, new `SessionSeed` | Seed hole, header holes (deliver-to, badges) |
| 4c web-holes-pages | `views/home.tsx`, `views/product.tsx`, `pdp/*`, `home/*`, `product/recently-viewed-*`, `ui/countdown*`, `lib/client/use-countdown.ts` | PDP viewer and shipping holes, client recent rail, client-clock countdowns, remove `Date.now()` from pages |
| 4d web-nav | `templates/bazaar/providers.tsx`, `lib/client/use-quiet-refresh.ts` (new) | Quiet refresh on cached revisit; tour must show no skeleton |

### Phase 5: real-user vitals (parallel with 2–4; independent files)

| WP | Owner files | Content |
|---|---|---|
| 5a web | `lib/audience/vitals.ts` (new), `lib/audience/beacon.tsx`, `app/api/visit/route.ts`, `lib/audience/visit.ts`, `instrumentation-client.ts` (new) | Collection plus beacon kind `v` |
| 5b api | migration (`analytics_vitals`, `analytics_vitals_daily`), `services/audience/{vitals_ingest,rollup,report}.ts`, `storefront/vitals_controller.ts`, admin and platform report controllers, OpenAPI + SDK | Ingest, rollup, endpoints, prune |
| 5c admin | `apps/admin/src/views/analytics/audience/vitals-card.tsx` (new), `audience-view.tsx`, `lib/queries/audience.ts` | Speed card plus per-page table |
| 5d console | `apps/platform/src/components/shop/SpeedTab.tsx` (new), shop detail tabs, queries | Per-shop and fleet speed view |

---

## 5. Risks and how each is prevented

| Risk | Prevention |
|---|---|
| **Stale prices or stock in a cached page** | Prices and stock are only ever *displayed* from cache. The cart and checkout always re-read live from the API, which re-prices (`lib/cart.ts#lineIssues` already blocks checkout on repricing). Invalidation runs after commit with `{expire: 0}`. Inventory movements bust the product. Lifetimes are capped to the next sale or deal boundary. The 5-min safety TTL covers anything missed. |
| **Cache poisoning across tenants** | The tenant is an explicit argument of every cached function (part of the key) and a route param in Phase 4. `publicApi` takes it as a parameter, never from headers. Lint bans request APIs in `lib/data/public.ts`. Tags are namespaced `t{id}:` and the webhook refuses foreign namespaces. An e2e test loads two shops in parallel and asserts no cross-render. |
| **Personal data in a shared entry** | Personal loaders live in `lib/data.ts` (session-bound `apiServer`), public ones in `lib/data/public.ts` (`publicApi`, no cookies). This split is lint-enforced. Draft mode bypasses all `use cache`. A test renders as a signed-in shopper, then as a guest, and diffs for names, phones and addresses. |
| **Composer draft served to shoppers** | Draft mode means no store and no read (§3.5). Editor-cookie responses are `private, no-store`. A frame-vs-shopper test runs in CI against `next start`. |
| **Memory growth** | The in-memory `use cache` LRU is bounded by `cacheMaxMemorySize`. Redis entries carry a TTL equal to `expire` (evictable under `volatile-lru`, 512 MB shared with the API), with a key prefix and a dashboard on `next:*` key count. List keys are bounded by canonical queries: the web canonicalizes and clamps `limit`/`page`, and caches no `search=` results (those stay live). React Query `gcTime` is 30 min, per tab. |
| **Cache-key explosion from query strings** | Only canonical catalog params are part of keys (`lib/catalog-query.ts` already normalizes). Unknown params are dropped before the cached call. Page numbers above 50 are not cached. |
| **Webhook lost or web down** | A queue job with retries plus the 5-min revalidate safety net. The `raayti_storefront_revalidate_total{result="failed"}` metric alerts. |
| **Webhook forged** | HMAC with a timestamp window and id replay guard. The receiver is called on the internal network (`http://web:3000`). Caddy's `block-internal` snippet (`deploy/caddy/Caddyfile:90-93`) currently 404s only `/metrics`, `/health/ready` and `/internal*`, so either serve the receiver at `/internal/revalidate` (outside the proxy matcher) or add `/api/internal/*` to that snippet. |
| **Multi-instance drift / deploy topology** | A shared Redis handler from Phase 3 with `refreshTags`. The same `deploymentId` and `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` on every replica. Entries do not survive a deploy (build id is in the key); the first request per entry after a deploy is a miss, which is acceptable and could be prewarmed by a post-deploy crawl of each shop's home. |
| **CDN in front (if enabled)** | `revalidateTag` does not purge a CDN. Either keep HTML and RSC uncached at the CDN (cache only `/_next/static` and media), or add a purge step to the webhook. `_rsc` must be in the CDN key, and editor/draft cookies bypass it. |
| **Countdown or "now" drift in cached HTML** | Client clock only (§3.6). Deadlines are absolute timestamps. |
| **next-intl under CC** | `getLocale()` stops reading headers in cached code: the locale is always an explicit argument. The Phase 0 spike validates `setRequestLocale` with `[locale]` below `[tenant]`. |

---

## 6. Recommended dependencies (need owner approval per AGENTS.md)

| Package | Where | Why |
|---|---|---|
| `web-vitals` (v5) | `apps/web` | The reference implementation of LCP/INP/CLS with attribution and correct bfcache/soft-nav handling, about 2 KB gzipped. Next bundles its own copy internally, but the public `useReportWebVitals` lacks attribution and batching control. |
| `ioredis` | `apps/web` | The Redis client for the shared `cacheHandlers.remote` handler. The API already uses it through `@adonisjs/redis`, so it is a known quantity. |

The alternative to `ioredis` plus our own handler is `@mrjasonroy/cache-components-cache-handler` or `@trieb.work/nextjs-turbo-redis-cache` (linked from Next's docs). I recommend writing our own handler (~200 lines, the documented interface) rather than taking a young third-party package into the render path. Nothing else is needed: React `cache`, TanStack Query and Next's directives cover the rest.

---

## 7. Open decisions for the owner

1. **Redis cache handler now or later.** One web instance works with in-memory caching, but every deploy starts cold and scaling `web` would serve stale entries. Recommendation: Phase 3, before any second replica.
2. **CDN/edge (ArvanCloud) for HTML.** Options: (a) CDN for static assets and media only (simple, recommended first); (b) also HTML with short `s-maxage` plus purge-by-tag from the webhook (fastest TTFB for Iranian users, more moving parts).
3. **Images.** Keep the Next optimizer with a persistent `.next/cache` volume (simplest), or move resizing to the media CDN with a custom `images.loader`, which takes optimizer CPU off the web container.
4. **Tenant as a route param (Phase 4).** This moves `app/bazaar/[locale]` → `app/bazaar/[tenant]/[locale]`, which is a big mechanical diff touching every bazaar route. Confirm after spike S1.
5. **Safety TTL.** 5 min (`revalidate: 300`) is proposed. Confirm, or choose 10 min.
6. **Vitals sampling and retention.** 100% below 10 k pageviews per day, else 25%; raw kept 30 days, daily rollups as long as audience data (395 days).
7. **Public stock counts.** The API exposes per-row stock quantities in product detail (A10). Hide them, or keep "only N left" only?
8. **Storefront search.** Add a `pg_trgm` index, or switch the storefront to Meilisearch, which is already deployed but unused by the shop.

---

## 8. Implementation decisions (Phase 0: spikes done)

Status: **decided** (built: §9). Spikes ran on 2026-11-30 against Next 16.4.6 with a throwaway app shaped like the bazaar tree (proxy rewrite → `app/bazaar/[tenant]/[locale]`, next-intl, `'use cache'` loaders reading the real API from this branch on a spare port, `next build` + `next start`). Nothing from the spikes is committed; the app, the request/server scripts and every raw log are in the run's scratchpad under `perf/phase0/`. The owner decisions of §7 are settled and folded in below: instant tag invalidation after commit plus a 5-min safety TTL, the cached shell with live holes, our own ioredis cache handler on a dedicated Redis, the CDN for static files and media only, public stock counts hidden behind a small threshold, storefront search on Meilisearch, and RUM vitals with 100% / 25% sampling and 30-day raw rows.

### 8.1 Spike results

**S1: a per-tenant cached shell at runtime is viable (GO).**

| What | Measured |
|---|---|
| Build | A root param needs at least one `generateStaticParams` value under Cache Components, so `[{ tenant: "__shell__", locale }]` is used. A nested dynamic segment needs a placeholder too, or its `params` read must sit under `loading.tsx` / `<Suspense>`; otherwise the build fails with "uncached data outside Suspense". |
| First request for an unknown tenant URL | Blocking runtime prerender, then stored per URL. Home: TTFB 147 ms with `partialPrefetching` off; 307–454 ms with it on (that includes the cold process). An unlisted product slug: 58–170 ms. |
| Every later request | **TTFB 8–20 ms, 0 API calls.** The shell already holds the branded header, translated copy and the 24-product list. The cookie holes stream after it (the spike's hole sleeps 120 ms, so total ≈ 135 ms). |
| Isolation | One route-cache entry per tenant and locale (`…/bazaar/electro/fa`, `…/bazaar/aurora/fa`, `…/bazaar/electro/en`). Each entry carries the tags of every cached function it used (`t:electro`, `t:electro:catalog`, …). |
| Invalidation | `revalidateTag("t:electro:catalog", { expire: 0 })`: the next electro request re-ran only the catalog loader (TTFB 97 ms), and aurora stayed a hit (8.7 ms). |
| next-intl | `setRequestLocale(locale)` plus a `getRequestConfig` that reads only `requestLocale` works under Cache Components, on the server and in `NextIntlClientProvider`. fa and en are separate entries. |
| Client navigation (Playwright, warm) | Click to product 45–75 ms with **0 RSC requests** at click time; back 6–10 ms. |
| Prefetch | The default `<Link>` fired **48 per-URL prefetches for 24 product links**. Cold, that meant 24 server renders and 24 API calls. Warm, it meant 0 renders (served from the route cache), but the requests still go out. Partial Prefetching's "one shared App Shell per route" does **not** apply here: the proxy rewrite hides the route pattern from the client router, and the root layout ties the shell to its tenant on purpose. |
| Resume cost | On each request, the PPR resume re-runs every server component that is not itself cached (the layout and page bodies). Components marked `'use cache'` were not re-run (verified). |
| Failure mode | A `Date.now()` in the shell path is a **runtime 500 on every request to that URL**. The build did not catch it, because the `__shell__` placeholder took a different branch. |

**S2: draft mode bypasses every cache, with one proxy rule added (GO).**

- `draftMode().enable()` sets `__prerender_bypass=<per-build secret>; Path=/; Secure; HttpOnly; SameSite=None` with no `Domain`. The cookie is therefore host-only: it is scoped to the shop's subdomain or custom domain, and other shops never receive it.
- In draft mode every `'use cache'` function re-executed on every request (fresh API calls) and **stored nothing**. A timestamp marker showed the shopper still getting the original cached value after several draft renders. The route shell was not served to the draft request either.
- Reading `cookies()` / `headers()` **only when `draftMode().isEnabled`**, even in the root layout outside `<Suspense>`, builds and runs fine. Shoppers keep the cached shell (8 ms), because prerendering sees draft mode as off.
- A forged bypass value is ignored. A *valid* value copied onto another shop's host does turn draft mode on there, since the secret is per build, not per tenant. That is only an uncached render: the draft itself still needs the editor session, which the API validates per tenant. To close it, the proxy strips `__prerender_bypass` from the forwarded request unless an editor cookie is present. Verified: a stray bypass cookie alone is served from cache.
- `x-nextjs-cache: HIT` is reported even on draft renders, so tests assert on a rendered marker, never on that header.
- A PPR response with holes is always `Cache-Control: private, no-cache, no-store`, so no shared cache (Caddy, CDN) can store shop HTML by accident.
- The editor BFF (`/api/editor/*`) is made of route handlers that read the request. They stay dynamic under Cache Components, and nothing in them is cached. `/api/health` reads nothing, so Cache Components would prerender it at build time; it needs `await connection()`.

**S3: a shared Redis cache across `next start` instances works and fails open (GO).**

- Two instances of one build, both pointed at a private Redis, with a Redis incremental `cacheHandler` (route shells) and a `cacheHandlers.remote` (data).
- Instance A missed and wrote 1 route entry plus 3 data entries. B's first request was a route-cache hit with 0 loader executions (93 ms, cold process); after that, 10–16 ms.
- `revalidateTag` on A: B's next request saw the tag as expired and re-ran **only** the catalog loader. Aurora was still a hit on B (37 ms).
- **Redis stopped:** every request still returned 200 at 50–235 ms TTFB, rendered fully, with no error pages. The revalidate route answered 200 (local only). **Redis restarted:** the client reconnected by itself and the second request was back to 9 ms.
- Redis adds no measurable latency on a hit (9–10 ms, same as the filesystem cache).

### 8.2 Where the plan was wrong, and what replaces it

1. **`'use cache'` requires `cacheComponents`.** Phase 2 (data cache) cannot land before Cache Components is on. Cache Components is app-wide, and today every tree reads cookies and headers outside `<Suspense>`. So a short serial **foundation step** turns Cache Components on with `export const instant = false` on each root layout. Verified: `instant = false` on a layout lets everything below it block, and the route builds as `ƒ`. Behaviour stays as today, and data caching can start. The bazaar root layout drops its `instant = false` in the shell phase.
2. **The shared cache needs three handlers, not one.**
   - Route shells live in the incremental cache (`cacheHandler`, singular), whose tag manifest is per process.
   - Plain `'use cache'` (`cacheHandlers.default`) is per process too.
   - Either one would serve stale data on the replicas that did not receive the webhook.
   - All three handlers share one Redis tag ledger.
3. **Tenant key = the shop slug, not the numeric id.** The public tenant profile carries no id. The slug is immutable (it is set at provisioning only), path-safe (`[a-z0-9-]{2,40}`), and identical for subdomains and custom domains. So the same value is used for the route param, every cache argument, and every tag (`t:{slug}:…`). The API resolves id → slug when it sends a webhook.
4. **No per-row product tags on lists.** `cacheTag` takes at most 128 tags per call, and a page entry unions the tags of everything it used. A product write busts `t:{slug}:catalog`, which covers every list, plus `t:{slug}:product:{id}`.
5. **Prefetch must be explicit.** Viewport prefetch is per URL here (§8.1). `ShopLink` therefore defaults to *intent*, and viewport prefetch is opt-in for short link sets only.
6. **Cache the heavy components, not only the data.** The resume re-runs non-cached components on every request. Zones, sections, rails, grids, header, footer and mega menu become `'use cache'` components with explicit tenant and locale arguments.
7. **The build must not depend on the API, and the placeholder must take the real code paths.** `publicApi()` answers `__shell__` with typed empty fixtures, never a network call. Components never branch on `__shell__`. A CI-style smoke test (`next build && next start`, crawl two shops' key routes, every response 200) guards against runtime prerender 500s. A lint rule bans `Date.now()` / `new Date()` (with no argument) / `Math.random()` in bazaar server files outside `'use cache'`.
8. **"Survives deploys" holds for the tag ledger and for restarts or scaling of one build, not for entries across builds.** Every entry key contains the build id, because the serialized RSC references that build's client modules. Pinning the build id would serve broken references, so it is not done. Instead, a post-deploy warm-up visits each active shop's home and top categories. The API's own Redis cache stays warm across web deploys, so the cold misses are cheap.
9. **A dedicated `cache-redis`.** The shared `redis` runs `volatile-lru` with AOF and holds the API's keys. Page entries (≈ 150–300 KB compressed per URL) would evict the API's TTL'd keys under pressure. The web cache therefore gets its own instance: `maxmemory 512mb`, `allkeys-lru`, no persistence, on the `data` network.
10. **The webhook receiver lives at `/internal/revalidate`,** not `/api/internal/…`. Caddy's `block-internal` already answers 404 for `/internal*` on every shop host, including custom domains, so it is reachable only on the internal network (`http://web:3000`). The proxy matcher excludes `internal`.

### 8.3 Next config (target, after the shell phase)

```ts
const nextConfig: NextConfig = {
    output: "standalone",
    cacheComponents: true,
    partialPrefetching: true,
    /** Owner decision: instant tag busts + a 5-min safety TTL. `stale` = client router reuse. */
    cacheLife: {
        shop: { stale: 300, revalidate: 300, expire: 3600 },    // tenant, theme, design, categories, taxonomy, banners, collections, shipping
        catalog: { stale: 60, revalidate: 300, expire: 3600 },  // lists, product detail, deals, reviews; capped to the next sale/deal boundary (boundaryLife)
        reference: { stale: 3600, revalidate: 86400, expire: 604800 }, // regions, cities (platform data)
    },
    cacheHandler: path.resolve(import.meta.dirname, "cache/isr-handler.mjs"),            // route shells → Redis
    cacheHandlers: {
        default: path.resolve(import.meta.dirname, "cache/memory-handler.mjs"),         // 'use cache' components: in-process LRU + shared tag ledger
        remote: path.resolve(import.meta.dirname, "cache/remote-handler.mjs"),          // 'use cache: remote' API data: L1 LRU + Redis
    },
    cacheMaxMemorySize: 0,               // our handlers size their own L1 (CACHE_L1_MB)
    deploymentId: process.env.RAAYTI_TAG, // skew protection across replicas during a rolling deploy
    experimental: { staleTimes: { dynamic: 30, static: 300 } },
    images: { /* unchanged + */ minimumCacheTTL: 31536000 },  // no customCacheHandler: optimized images stay on the .next/cache volume
};
```

- The handlers are configured only when `CACHE_REDIS_URL` is set. Without it (dev, tests), Next's built-in in-memory handlers are used, and invalidation still works within one process.
- Phase 1 ships only `experimental.staleTimes`. The foundation step adds `cacheComponents`, `partialPrefetching` and `cacheLife`. The cache-handler WP adds the handlers.

### 8.4 File layout

```
apps/web/
├── cache/                              # loaded by Next outside the bundle (plain .mjs, ioredis)
│   ├── redis.mjs                       # one ioredis client per process: enableOfflineQueue false, maxRetriesPerRequest 0, commandTimeout 250 ms, key prefix `next:`
│   ├── ledger.mjs                      # tag ledger: HSET next:tags {tag → {stale, expired}} + ZADD next:taglog; refresh since last sync; pending queue replayed on reconnect
│   ├── l1.mjs                          # byte-bounded LRU (CACHE_L1_MB, default 64)
│   ├── isr-handler.mjs                 # incremental cacheHandler: build-id-prefixed keys, v8 serialize + gzip(1), TTL = expire, ledger check on get
│   ├── remote-handler.mjs              # cacheHandlers.remote: L1 → Redis, fail-open
│   ├── memory-handler.mjs              # cacheHandlers.default: L1 only, ledger-aware
│   └── *.test.mjs                      # node:test against a fake client (plus an opt-in live-Redis test)
├── src/lib/data/public/                # PUBLIC, cookie-free, cached loaders (lint: no next/headers, no #/lib/session, no getLocale())
│   ├── client.ts                       # publicApi(tenant, locale): the only cookie-free SDK client
│   ├── tags.ts                         # tag builders (below) + isTenantTag() for the webhook guard
│   ├── life.ts                         # boundaryLife(items): cacheLife capped to the next sale/deal boundary
│   ├── fixtures.ts                     # typed empty payloads for the "__shell__" build placeholder
│   └── tenant.ts catalog.ts product.ts taxonomy.ts design.ts deals.ts collections.ts banners.ts reviews.ts shipping.ts
├── src/lib/data.ts                     # PERSONAL loaders only (session-bound apiServer): cart, me, favourites, orders, addresses, alerts, recently viewed, editor
├── src/app/internal/revalidate/route.ts   # signed webhook receiver
├── src/lib/revalidate/                 # verify.ts (HMAC, window, replay LRU), guard.ts (tenant tag namespace) + tests
├── src/app/bazaar/[tenant]/[locale]/…  # the moved tree (shell phase)
├── src/templates/bazaar/ui/link.tsx    # ShopLink
├── src/lib/client/prefetch-gate.ts     # concurrency cap + per-href dedupe + network check (+ test)
└── src/lib/client/use-quiet-refresh.ts
```

### 8.5 Tags

Every entry carries `t:{slug}` plus its kind tags. The webhook accepts a tag only when it equals `t:{slug}` or matches `^t:{slug}:[a-z-]+(:[A-Za-z0-9_-]{1,64})?$` for the `tenant_slug` named in the signed body.

| Tag | On | Busted by (API, after commit) |
|---|---|---|
| `t:{slug}` | everything | `tenantChanged`: template, status, domain, plan, currency_code |
| `t:{slug}:tenant` | profile, branding/theme CSS, money config | branding and currency settings, `designPublished` (theme) |
| `t:{slug}:design` | the published design + refs, and every cached zone/section component | `designPublished`, `collectionsChanged`, `taxonomyChanged` |
| `t:{slug}:catalog` | every list, rail, count, facet/price span, search fallback, 404-by-slug | any product write, import + rollback, `dealsChanged`, `collectionsChanged`, review moderation, `stock_status` flips |
| `t:{slug}:product:{id}` | product detail, variations | that product's writes, media, its review moderation, and stock movements that change what is shown (status flip, or crossing the "only N left" threshold) |
| `t:{slug}:categories` | tree, category pages, menus | `taxonomyChanged` (categories) |
| `t:{slug}:taxonomy` | brands, attributes + terms, tags | `taxonomyChanged` |
| `t:{slug}:deals` | the deals block, `/deals` | `dealsChanged`, deal counters at checkout |
| `t:{slug}:collections` | home collections, collection pages | `collectionsChanged`, product writes (counts) |
| `t:{slug}:banners` | placements | `bannersChanged`, `designPublished` |
| `t:{slug}:reviews:{productId}` | review list and summary | review approve, moderate, reply |
| `t:{slug}:shipping` | public shipping methods | `shippingZonesChanged` |
| `t:{slug}:pages` | the content page index (slugs, old slugs, liveness): the proxy's in-process index cache only, never a page payload or shell | `pagesChanged` with `linkAffecting` (slug, title, visibility, trash, restore, delete), `pagePublished` when liveness changed |
| `t:{slug}:page:{id}` | one content page's payload and its route shell (`/pages/{slug}` renders `/pages/{id}`) | `pagePublished` (publish, restore, scheduled run), `pagesChanged` (that page) |
| `t:{slug}:pagerefs` | every content page payload (the refs embedded in page bodies + the General settings address) | `refsChanged` (taxonomy, collections, media), link-affecting `pagesChanged`, General settings `store_address` |
| `t:{slug}:sitemap` | `/sitemap.xml` (live, indexable pages, `lastmod`) | `pagePublished`, `pagesChanged` |

Content pages (docs/pages.md §6.5, §7.1): no page payload or shell carries `pages`, so publishing page A never busts page B. The page route reads the shop's primary origin (absolute canonicals) from a separate loader tagged `tenant` only, never `sitemap`. Slug resolution happens in the proxy against an in-process index cache (`lib/content-page/proxy-pages.ts`: 60 s fresh, up to 24 h stale through an API outage, at most 200 shops, dropped by a `t:{slug}` / `t:{slug}:pages` bust on the replica that received it and by the shared tag ledger everywhere else); unknown slugs and variants become the template's 404 without any API call or shared entry, and old slugs a real `301` (`Cache-Control: public, max-age=86400`). `cache/quota.mjs` keeps every 3xx and ≥ 400 route render local-only.

Quantity-only stock movements above the threshold bust **nothing**, because the storefront no longer shows quantities (owner decision). The API sends `revalidateTag(tag, { expire: 0 })` semantics for every tag (decision 1: no stale serve after a write).

### 8.6 Public data client

```ts
/** lib/data/public/client.ts — server-only. */
export interface TenantKey { readonly slug: string }            // validated: /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/ or "__shell__"
export const SHELL_TENANT: TenantKey = { slug: "__shell__" };
export function publicApi(tenant: TenantKey, locale: Locale): ApiClient;
// X-Raayti-Tenant: slug, Accept-Language: locale, x-request-id; never a bearer, cart cookie, or request API;
// 15 s timeout; base API_BASE_URL ?? NEXT_PUBLIC_API_BASE_URL; "__shell__" → fixtures, no network.

/** One loader shape, everywhere in lib/data/public/*: */
export async function getCategories(tenant: TenantKey, locale: Locale): Promise<CategoryTree> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tags.of(tenant, "categories"));                  // → ["t:{slug}", "t:{slug}:categories"]
    return unwrap(await publicApi(tenant, locale).GET("/api/v1/categories", { … }));
}
```

- **Errors.** A thrown error is never cached. A 5xx or timeout therefore throws, and the page's error boundary handles it. A 404 returns `null` and **is** cached, tagged `t:{slug}:catalog` as well, so the next product write busts it.
- **Arguments.** Only canonical values: the query normalized by `lib/catalog-query.ts`, `limit` clamped, page ≤ 50. `search=` lists are not cached; they go to Meilisearch through the API live.
- **Personal data never enters these functions.** `is_favorite`, viewer state, deliver-to, recently viewed and alerts are holes.
- `'use cache'` (default handler) is for components and pure derivations, such as the theme stylesheet from branding and a section's RSC. `'use cache: remote'` is for API payloads.

### 8.7 ShopLink

```tsx
/** templates/bazaar/ui/link.tsx — "use client"; wraps `Link` from #/lib/i18n/navigation. */
export type PrefetchPolicy = "intent" | "eager" | "viewport" | "none";
export interface ShopLinkProps extends Omit<ComponentProps<typeof Link>, "prefetch"> {
    /** Default "intent". */
    prefetch?: PrefetchPolicy;
}
export function ShopLink(props: ShopLinkProps): ReactElement;
```

| Policy | Behaviour |
|---|---|
| `intent` (default) | `prefetch={armed ? true : false}`. It is armed on `pointerenter` with a fine pointer after an 80 ms dwell, on `touchstart`, or on `focus`, through the gate. |
| `eager` | Armed on `requestIdleCallback` after load. For the bottom nav, header logo, and mega-menu roots. |
| `viewport` | `prefetch="auto"`. Only for short link sets (≤ 8: category chips, breadcrumbs). |
| `none` | `prefetch={false}`. **Forced** for cart, checkout, account, login, `/__editor`, `?_cmp`, and external or `target` links, whatever the prop says. |

- **Gate** (`lib/client/prefetch-gate.ts`): at most 2 arms in flight (a slot frees after 1.5 s); the newest intent wins, and the queue keeps 4; each href arms at most once per 5 min.
- **Constrained network.** This means `navigator.connection.saveData`, `effectiveType` of `slow-2g`, `2g` or `3g`, or `deviceMemory` ≤ 2. On a constrained network, `eager` and `viewport` degrade to `intent`, and `intent` arms only on `touchstart` / `focus`.
- **Lint.** `raayti/bazaar-shop-link` bans the raw i18n `Link` in `templates/bazaar/**` and `app/bazaar/**`, except `ui/link.tsx` itself.

### 8.8 Cache handler behaviour (Redis)

- **Keys.**
  - Shells: `next:isr:{BUILD_ID}:{opaque key}`, stored as a gzip(level 1) of `v8.serialize({ value, lastModified })`, with TTL = the entry's `expire` (default 3600).
  - Data: `next:uc:{key}`, stored as a JSON meta line plus the value bytes, with TTL = `expire`. Next's key already contains the build id and the arguments, and therefore the tenant.
- **Tags.** `updateTags` / `revalidateTag` write the ledger, and the local mirror first. `refreshTags` runs once per request: one `ZRANGEBYSCORE` since the last sync, plus `HMGET` of the changed tags. The ISR handler refreshes the ledger in `get`.
  - An entry whose tag `expired` is newer than its timestamp is a miss.
  - A `stale` tag (SWR, not used by our webhook) is served with `revalidate: -1`.
  - Ledger rows older than the longest `expire` + 1 h are pruned by the handler, at most once a minute.
- **Fail-open.**
  - Every Redis call is wrapped. `get` returns a miss, and `set` / `refreshTags` are no-ops.
  - Tags written during an outage go into a pending queue that is replayed on `ready`.
  - L1 keeps serving its entries for at most 60 s past the last successful ledger sync, then misses.
  - The webhook answers **503** when it could not write the ledger, so the API job retries.
  - Errors are logged at most once per 5 s per process, with a `raayti_web_cache_redis_errors_total` counter for the follow-up metrics work.
- **Never stored.** Draft-mode renders (Next skips them; S2) and anything for a request carrying an editor cookie.

### 8.9 Edit mode (S2 applied)

- `/__editor/start` (POST) additionally calls `draftMode().enable()` on the shop host. Leaving the editor (and the editor's sign-out) calls `disable()`.
- **Proxy.**
  - It strips `__prerender_bypass` from the forwarded request unless an editor cookie is present.
  - It keeps `private, no-store`, `Vary: Cookie` and `noindex` for editor-cookie requests.
  - The frame and version headers (`x-raayti-composer*`) are set only with an editor cookie, as today.
- **Rendering.**
  - The layout and `i18n/request.ts` read `headers()` / `cookies()` **only inside `if ((await draftMode()).isEnabled)`**. The draft theme, the frame-agent mount, the Composer catalog and the version preview all live behind that branch.
  - `editorContext()` still validates the session with the API before any draft is shown.
  - `getDraftDesign`, `getDesignVersion` and `apiEditor` stay uncached; `publishedDesign(tenant)` is `'use cache: remote'`.
- **Caddy.** The `@composer_editor` matcher also matches `__prerender_bypass`, so `Vary: Cookie` is appended. The CDN rule set (static and media only) never caches HTML anyway.
- **Test.** The frame-vs-shopper check of §3.5 asserts a rendered marker, not `x-nextjs-cache`.

### 8.10 Phases and file ownership

Within a phase the WPs own disjoint files and run in parallel. Phases run in order, except the vitals WPs (P-V), which can run any time. The SDK is regenerated with `pnpm --filter @raayti/sdk codegen` by whichever WP lands second; generated files are never hand-merged.

**P1: quick wins (parallel)**

| WP | Owns | Content |
|---|---|---|
| 1a router | `next.config.ts` (`experimental.staleTimes` only), `templates/bazaar/ui/link.tsx`, `lib/client/prefetch-gate.ts` (+test), the `Link` → `ShopLink` swap across `templates/bazaar/**` + `app/bazaar/**` (import lines and props only), `toolings/lint` rule `bazaar-shop-link` | §8.7 |
| 1b actions | `src/actions/*`, `lib/client/{use-cart,use-cities,use-checkout,use-recently-viewed,query-provider}.ts(x)`, `actions/recently-viewed.ts`, new `app/api/{cart,cart/delivery-slots,regions/[id]/cities,recently-viewed}/route.ts` | Drop `refresh()` from cart/list mutations; reads move to GET routes; Query defaults (§3.7) |
| 1c payload | `app/bazaar/[locale]/layout.tsx` (the messages prop only), `lib/i18n/client-namespaces.ts` (new), `lib/fonts.ts`, `templates/bazaar/product/product-image.tsx`, card `sizes` in `templates/bazaar/product/product-card*.tsx` | Client message namespaces, Inter `preload: false`, card sizes, LCP `preload` |
| 1d fan-out | `lib/data.ts` (attributes, brands), `lib/page-models/catalog.ts`, `app/bazaar/[locale]/(shop)/{products,deals}/page.tsx`, `templates/bazaar/shell/load-shell.ts` | Parallelize waterfalls; brands only on search open |
| 1e api-correct | `app/services/cache_invalidation.ts`, `inventory_service.ts`, `jobs/run_import_job.ts`, `admin/media_controller.ts`, review controllers, `platform/tenants_controller.ts`, `settings_general_controller.ts`, `product_transformer.ts` (stock fields), `metrics_middleware.ts`, OpenAPI storefront product schemas + SDK | A1 after-commit busts, A2 missing busts, **A10**: public `stock_quantity` removed; `low_stock_remaining` (≤ `LOW_STOCK_PUBLIC_THRESHOLD`, default 5, else null) added; A11 access log |
| 1f measure | `apps/web/scripts/perf-measure.mjs`, `lib/api.ts` (`PERF_API_LOG` + `x-request-id` only) | Permanent instrumentation; the "after P1" numbers go into this doc |

**P2: foundation (serial, 1 agent, small)**: `next.config.ts` (`cacheComponents`, `partialPrefetching`, `cacheLife`); `export const instant = false` on `app/[locale]/layout.tsx`, `app/bazaar/[locale]/layout.tsx` and `app/platform/**/layout.tsx`; `generateStaticParams` for the root `[locale]` params; delete `dynamic = "force-dynamic"` (`__editor/page.tsx`); `await connection()` in `api/health`. Exit criteria: the build passes, behaviour is unchanged, and the full gate and `perf-measure` are unchanged.

**P3: data cache, invalidation, shared cache (parallel)**

| WP | Owns | Content |
|---|---|---|
| 3a web-data | `lib/data/public/**` (new), `lib/api.ts` (`publicApi`), `lib/data.ts` (public loaders removed; personal kept), `lib/page-models/*`, `templates/bazaar/home/load-home.ts`, `templates/bazaar/shell/load-shell.ts`, `composer/runtime/resolve-design.ts`, `lib/tenant/current-tenant.ts` (`tenantKey()`) | §8.6; tenant as argument; personal data out of public loaders (F-9) |
| 3b web-revalidate | `app/internal/revalidate/route.ts`, `lib/revalidate/**` (+tests), `proxy.ts` matcher line only | HMAC `t=…,v1=…` over `t + "." + body`, ±300 s window, id-replay LRU (10 min), namespace guard (§8.5), 503 on ledger failure |
| 3c api-notify | `app/jobs/storefront_revalidate_job.ts`, `app/services/cache_invalidation.ts` (dispatch hook only, after 1e), `start/env.ts`, `config/storefront.ts` | Coalesce 250 ms per tenant, dedupe, retry 5× with backoff; id → slug; `raayti_storefront_revalidate_total{result}` |
| 3d api-perf | migrations, `catalog_sql.ts`, `product_listing.ts`, `product_transformer.ts` (card projection), `collection_service.ts`, attributes/products controllers, OpenAPI + SDK | A3–A8, A12 |
| 3e lint | `toolings/lint` | `use-cache-tenant-arg`, request APIs banned in `lib/data/public/**`, `no-render-clock` (`Date.now` / `new Date()` / `Math.random` outside `'use cache'` in bazaar server files) |
| 3f cache-handler | `apps/web/cache/**`, `next.config.ts` (`cacheHandler(s)`, `cacheMaxMemorySize`, `deploymentId`), `pnpm-workspace.yaml` + `apps/web/package.json` (`ioredis`, `web-vitals` via the catalog) | §8.8 |
| 3g deploy | `deploy/compose.yaml`, `.env.production.example`, `deploy/RUNBOOK.md`, `deploy/caddy/Caddyfile`, `apps/web/Dockerfile` | web on `data`; `cache-redis` service; `API_BASE_URL=http://api:3333`; `STOREFRONT_REVALIDATE_SECRET`, `STOREFRONT_INTERNAL_URL`, `CACHE_REDIS_URL`; a `.next/cache` volume (images); `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`; draft cookie added to the editor matcher; ArvanCloud: cache `/_next/static/*`, `/_next/image*` (full query key) and the media bucket only, bypass everything else; a post-deploy warm-up step |

**P4: search on Meilisearch (after 3d, which owns `product_listing.ts`)**

| WP | Owns | Content |
|---|---|---|
| 4a api-search | `app/services/search/**` (new), `app/jobs/search_index_job.ts`, `commands/search_reindex.ts`, `config/search.ts`, the search branch in `product_listing.ts`, the suggest controller, `apps/api/package.json` (`meilisearch`, exact pin), OpenAPI + SDK if suggestions change shape | **One index per tenant** (`products_t{id}`): isolation by construction, and the API is the only Meilisearch client. Upserts run on after-commit product, stock-status, taxonomy and deal writes, through the job. A circuit breaker (3 failures → 30 s open) falls back to today's Postgres `ILIKE` path. Typo tolerance stays on. Suggestions cover products, categories and brands. |
| 4b web-search | `app/api/suggest/route.ts`, `lib/client/use-suggest.ts`, `templates/bazaar/shell/search*.tsx` | Consumes the new suggestions; search pages stay live (uncached) |

**P5: cached shell + holes (gated on S1/S2 = GO)**. 5a lands first; 5b, 5c and 5d then run in parallel.

| WP | Owns | Content |
|---|---|---|
| 5a routing | `proxy.ts`, `lib/templates/rewrite.ts` (+test), `lib/templates/route-parity.test.ts`, the move `app/bazaar/[locale]` → `app/bazaar/[tenant]/[locale]` (with `generateStaticParams` `__shell__`), drop `instant = false` from the bazaar root layout, `lib/i18n/request.ts`, `app/%5F%5Feditor/**` (draft mode enable/disable), `composer/runtime/editor-cookie.ts` | Rewrite to `/bazaar/{slug}/{locale}`; strip the bypass cookie; draft-gated header reads; the proxy's tenant lookup becomes an in-process LRU (60 s, cleared by the webhook for `t:{slug}`) |
| 5b holes-shell | `app/bazaar/[tenant]/[locale]/layout.tsx`, `(shop)/layout.tsx`, `(focus)/layout.tsx`, `templates/bazaar/shell/**`, `templates/bazaar/providers.tsx`, `lib/client/query-provider.tsx`, `templates/bazaar/session-seed.tsx` (new) | `SessionSeed` hole, deliver-to hole, badge holes; header, footer and mega menu as `'use cache'` components |
| 5c holes-pages | `templates/bazaar/views/**`, `home/**`, `pdp/**`, `catalog/**`, `composer/runtime/render-zone.tsx`, `templates/bazaar/composer/**`, `product/recently-viewed-*`, `ui/countdown*`, `lib/client/use-countdown.ts`, page files under `(shop)` | Zones and sections as cached components; PDP viewer and shipping holes; client recently viewed; client-clock countdowns; no `Date.now()` in render; listing grids under `<Suspense>` (searchParams) |
| 5d nav | `lib/client/use-quiet-refresh.ts`, `templates/bazaar/providers.tsx` (the hook mount line only, after 5b) | Quiet refresh after 60 s on a cached revisit; the tour shows no skeleton |

**P-V: real-user vitals (parallel with any phase; independent files)**: as §4 Phase 5 (5a–5d there), with `web-vitals` from the catalog (added by 3f, or by the vitals web WP if it lands first: whichever lands second rebases onto it).

### 8.11 Risks and how each is handled

| Risk | Handling |
|---|---|
| A runtime prerender error (clock, random, request API) is a **500 for that URL** and slips past the build | The `no-render-clock` lint; placeholder fixtures that take the real branches; a smoke crawl of 2 shops × the key routes against `next start` in the gate of every P5 WP |
| Cross-tenant leakage | The tenant is an explicit argument of every cached function (in the key, verified) and the first route param; publicApi has no request access (lint); the webhook namespace guard; an e2e test that loads electro and aurora interleaved, and fetches `/bazaar/aurora/fa` on electro's host (must 404), in both document and `_rsc` form |
| Personal data in a shared entry | Personal loaders stay session-bound in `lib/data.ts` and live only inside `<Suspense>` holes; lint; a signed-in vs guest render diff |
| Redis memory | A dedicated `cache-redis` with `allkeys-lru` + TTL = expire + gzip; dashboard key count and bytes; L1 bounded |
| Stale after a missed webhook | Job retries; a 503 from the receiver on ledger failure; pending-tag replay; the 5-min `revalidate` safety net |
| The first visit per new URL blocks (≈ 60–450 ms) | Accepted. The post-deploy warm-up covers home and top categories; intent prefetch pre-renders the next page before the click |
| Resume CPU (non-cached components re-run per request) | Heavy subtrees become cached components (P5b/5c); measured by perf-measure's server timing |
| `instant = false` hides a slow route | It is a P2 shim only, removed for bazaar in 5a; the default template keeps it (it is not the performance target) |
| next-intl or Next behaviour drift in a patch release | The Next version is pinned in the catalog; the spike scripts in the scratchpad are re-runnable |

## 9. Shell phase: built and measured (P3f, P3g, P5)

Status: **implemented** on `perf/shell` (it also merges `perf/web-cache`, `perf/api-cache` and `perf/vitals`). Measured on 2026-11-30 with `next build` + `next start` against the spin database, electro (bazaar) and aurora (previewed as bazaar with `TEMPLATE_PREVIEW=1`), a private Redis 7.4 (`allkeys-lru`) as `cache-redis`, and this branch's API sending the webhook to one of two web instances.

### 9.1 What was built

- **Redis cache handlers** (`apps/web/cache/*.mjs`, §8.8): route shells (`cacheHandler`, gzip + v8, keyed by build id), `'use cache: remote'` (L1 → Redis) and `'use cache'` (L1 only), all checked against one tag ledger. Fail-open as specified; the first commands of a fresh process wait up to 2 s for the first connection so a new replica does not render what its peers already cached. **Addition:** a shell is stamped with the time of the read that started its render, not the time it was stored. Without it a bust that lands while a render is running (that render read the old design) left a "newer" stale shell; the two-instance probe caught exactly that on a Composer publish.
- **Per-shop shells** (§8.10 P5a–c): `app/bazaar/[tenant]/[locale]`, the proxy rewrites to `/bazaar/{slug}/{locale}`, and the proxy's tenant lookup is an in-process cache (60 s; 10 s for misses; dropped by a `t:{slug}` / `t:{slug}:tenant` bust on that replica and by the shared ledger on the others).
- **Holes:** `SessionSeedHole` (cart, favourites, session → the query cache), `DeliverToHole` (desktop chip and phone line), the PDP's `PdpViewerHole` (alerts, review votes, form prefill → `usePdpViewer`) and its shipping row. The recently viewed rails (home, PDP) and the header search box's query are client-only. Cart, checkout, login, account, verify-email and alert-unsubscribe keep `instant = false`. Countdowns already ran on the client clock (`draftClock` is editor-only).
- **Edit mode:** every editor-only read (`editorContext`, the draft theme, the editing bar, the Composer copy shipped to the browser) sits behind `draftMode().isEnabled`; Caddy's `@composer_editor` matcher includes `__prerender_bypass`.
- **Lint** `raayti/no-render-clock`; **deploy:** `cache-redis`, web on `data`, `API_BASE_URL=http://api:3333`, the `web_next_cache` volume, `RAAYTI_TAG` as `deploymentId`, a post-deploy warm-up in `deploy.sh`, RUNBOOK §Storefront cache and the CDN rule (static + `/_next/image` + media only).

### 9.2 Where the implementation differs from §8

1. **Shop and locale come from root params** (`next/root-params`), not from arguments threaded through every page: `lib/data.ts` and `i18n/request.ts` read `tenant()` / `locale()` and fall back to the proxy's headers only outside the bazaar tree. This is what keeps `loading.tsx` (rendered before `setRequestLocale` runs) and every shared loader in the shell.
2. **No component-level `'use cache'` yet** (zones, header, footer). The route shell already serves the whole page from Redis at 5–15 ms; caching components only matters for the resume of the few dynamic pages, and it adds a key per component. Left for later.
3. **`partialPrefetching: false`** (explicit, the build warns otherwise), as S1 found.
4. **`normalizeDesign` reads no clock** (`@raayti/composer`): the read path called `Date.now()` for write-time warnings, a runtime 500 on every bazaar URL under the shell. Found by the first `next start`, which is why the lint rule exists.
5. **Reviews on the cached PDP are the guest list**; a signed-in shopper's own votes come from the viewer hole and re-key the vote toggle when they land.

### 9.3 Results

Desktop, 3 runs, `perf-measure --compare` against Integrate 1 (`after-desktop.json`): API calls and TTFB per page load (fresh browser).

| route | API calls | TTFB cold | LCP cold | LCP warm |
|---|---|---|---|---|
| `/` | 16 → 0 | 48 → 8.8 ms | 472 → 160 | 172 → 96 |
| `/products` | 14 → 0 | 40.8 → 7.1 ms | 436 → 432 | 116 → 380 |
| category | 14 → 1 | 45.1 → 12.9 ms | 436 → 432 | 120 → 372 |
| PDP | 24 → 1 | 38.2 → 20 ms | 436 → 156 | 448 → 380 |
| `/deals` | 15 → 0 | 33.8 → 5.8 ms | 420 → 412 | 108 → 372 |
| `/cart` | 10 → 2 | 27.8 → 5.6 ms | 132 → 124 | 108 → 356 |

FCP warm is 48–52 ms everywhere (was 80–164). Tour clicks: `/` → `/products` 413 → 209 ms, `/products` → category 346 → 74 ms, category → PDP 361 → 141 ms (no skeleton), `/deals` → `/cart` 366 → 78 ms; back/forward 18–77 ms with no requests.

Mobile, Pixel 7, 150 ms RTT, 1.6 Mbps, 2 runs (against Integrate 1's `after-mobile-throttled.json`): LCP cold `/` 1726 → 1682, **PDP 1892 → 1076** (target < 1800 met), `/products` 1036 → 1236, category 1036 → 1240, `/deals` 1114 → 1180, `/cart` 1622 → 1630. INP~ during hydration is still 690–900 ms.

Two web instances sharing Redis (`scripts/shell-probe.mjs`, 16/16): a page rendered on A is served by B with 0 API calls (home 84 ms on B's cold process, then 9 ms; listing, PDP and category 9–12 ms); an admin product edit (webhook sent to A only) shows on B 650–860 ms after the save returned (250 ms of that is the API's coalescing window), a Composer publish 740 ms; the other shop stays a cache hit (0 calls). Redis stopped: every page stays 200 (L1 for 60 s, then full renders at 60–400 ms); restarted: back to 5–7 ms without a restart.

**Isolation:** 24 interleaved renders of two shops across both instances, 0 showing the other shop; every `next:uc:*` key sampled carries `{"slug":…}` in its arguments (18/18 electro, 11/11 aurora) and every bazaar shell key its `/bazaar/{slug}/…` path; the default template's route entries (keyed by path only, as before this phase) hold an empty shell and the postponed state, no shop data (no slug or shop name in them); `/bazaar/aurora/fa` on electro's host answers electro's not-found (document and RSC); webhook guard and Draft Mode checks of `cache-probe.mjs` 31/31, including "the frame renders in edit mode" and "the shopper render carries no edit markers and no Composer copy".

### 9.4 Known costs and open items

- **The listing pages' LCP got later (+250 ms desktop warm, +200 ms throttled mobile).** React 19.2 batches the reveal of streamed Suspense boundaries: once the shell is flushed with work still pending (any hole), each boundary completed after it is revealed no sooner than 300 ms after the shell paint. The listing grids sit inside `loading.tsx` boundaries because they read `searchParams`, so they reveal at about shell + 300 ms even though the HTML arrives in 30–50 ms. Options: render the no-query listing as the boundary's fallback from the cached data (the paint then happens with the shell; doubles the grid's HTML), or move the session seed to a client fetch so pages without other holes have none (costs one request per page view). Not done here: both change behaviour the plan fixed.
- **Guest `/account` is answered 200 + an immediate client redirect** (the cached chrome has already streamed when the auth gate runs), not a 307. A proxy-level redirect for `/account*` without a session cookie would restore the 307.
- **Hydration INP** is unchanged; it needs hydration work, not caching.
- The first request for each new URL still blocks (60–800 ms locally), mitigated by the post-deploy warm-up.

## 10. Results (final, `integration/perf`)

Measured on 2026-12-01 on `integration/perf` (the shell phase plus the two integration fixes below) with the same script, routes and machine as §1: `next build` + two `next start` instances sharing a private Redis 7.4 (`allkeys-lru`), this branch's API (with `API_ACCESS_LOG_FILE` for the call counts) on the spin database, Meilisearch and Redis, and the webhook pointed at instance A. Desktop is 3 runs, throttled mobile (Pixel 7, 150 ms RTT, 1.6 Mbps) 3 runs; medians. The server caches were warm (the post-deploy warm-up state); "cold" and "warm" are the browser's. The baseline is §1.2 / §1.4.

**How to reproduce.** `next start` re-reads `next.config.ts`, so start it with the same `RAAYTI_TAG` the build used. Without it the HTML carries the build id while dynamic RSC responses carry the deployment id, and every client navigation turns into a full page load (the standalone server of the production image bakes the config, so production is not affected). The optimizer's local-IP guard was lifted locally, uncommitted, as in §1.1.

### 10.1 Page loads, desktop (baseline → now)

| route | TTFB | LCP cold | LCP warm | CLS | INP~ | JS (wire) | HTML (wire, gzip) | API calls per load (cold / warm browser) |
|---|---|---|---|---|---|---|---|---|
| `/` | 65 → **10** | 544 → **160** | → 84 | 0 → 0 | 24 → 24 | 309 → 380 KB | 162 → 158 KB | 37 → **0 / 0** |
| `/products` | 59 → **5** | 460 → 444 | → 364 | 0 → 0 | 32 → 88 | 350 → 380 KB | 65 → 54 KB | 27 → **0 / 0** |
| category | 60 → **5** | 448 → 432 | → 376 | 0 → 0 | 16 → 80 | 364 → 396 KB | 65 → 54 KB | 26 → **0 / 0** |
| PDP | 61 → **6** | 488 → **144** | → 392 | 0 → 0 | 24 → 16 | 379 → 434 KB | 105 → 100 KB | 21 → **0 / 0** |
| `/deals` | 90 → **6** | 528 → 424 | → 372 | 0 → 0.0001 | 40 → 88 | 350 → 380 KB | 66 → 53 KB | 24 → **0 / 0** |
| `/cart` (guest) | 46 → **5** | 192 → 416 | → 360 | 0 → 0 | 16 → 16 | 309 → 339 KB | 59 → 55 KB | 18 → **0 / 0** |

- API calls count everything the API logged while the page loaded, prefetch renders included; the proxy's tenant lookup (in-process cached, at most one per minute per shop) is left out, as in §9.3. A shopper with a cart costs **one** call per page view (`GET /cart`, the session seed hole), plus one product lookup when the browser has recently viewed items.
- `JS` is every script fetched until the network went idle, which now includes the chunks of routes prefetched after load. The scripts the HTML itself references are 300 KB on `/`, 338 KB on `/products`, 380 KB on a PDP and 298 KB on `/cart`, about the baseline.
- INP~ is one synthetic click (§1.2); at desktop speed it is noise.
- The listing pages' warm LCP (≈ 370 ms) and `/cart`'s cold LCP are the React reveal throttle of §9.4: content that streams in after the shell is shown no sooner than 300 ms after the shell's paint.

### 10.2 Throttled mobile (baseline → now)

| route | FCP | LCP cold | LCP warm | INP~ (tap during hydration) |
|---|---|---|---|---|
| `/` | 1012 → 856 | 2576 → **1680** | 596 → 572 | 848 → 696 |
| `/products` | 1028 → 872 | 1864 → **1216** | 552 → 560 | 864 → 696 |
| category | 1028 → 856 | 1884 → **1204** | 564 → 544 | 856 → 688 |
| PDP | 1024 → 876 | 2932 → **1204** | 748 → 580 | 856 → 696 |
| `/deals` | 1020 → 988 | 1552 → **988** | 564 → 544 | 856 → 816 |
| `/cart` | 1016 → 1008 | 2212 → **1620** | 564 → 568 | 848 → 840 |

### 10.3 Navigation tour (baseline → now)

| step | desktop | throttled mobile |
|---|---|---|
| click `/` → `/products` | 509 ms, skeleton → **303 ms, none** | 750 → 597 ms, listing skeleton |
| click → category | 395 → **172 ms** (listing skeleton) | 2129 → 1878 ms |
| click → PDP | 437 ms, skeleton → **176 ms, none** | 889 → 924 ms |
| click → `/deals` | 418 → **101 ms, none** | 417 → 573 ms |
| click → `/cart` | 392 → **81 ms** (cart is live: its skeleton) | 541 → 592 ms |
| back ×5, forward ×5 | 40–209 → **21–89 ms**, 0 RSC | 33–125 → **22–98 ms**, 0 RSC |
| click revisit `/` | 489 ms, skeleton → **134 ms** | 712 → 847 ms |
| click revisit `/products` | 488 ms, skeleton → **151 ms, none** | 349 → 509 ms |

The tour's detector (`[aria-busy=true]` anywhere, at any moment of the step) flagged a busy box on the `/` revisit in one of two desktop runs and on both mobile revisits. A targeted check of the same revisits (from `/products`, a PDP and `/cart`; after 0, 40 and 65 s) saw no busy box at all, so the flag is not the route skeleton the owner reported; it is most likely a listing grid or hole fallback during the step's quiet refresh. Not pinned down.

### 10.4 Writes and the shared cache

- **Add to cart: 1 API call** (`POST /cart/items`) and no page re-render, down from 1 + about 20. The very first add, which creates the cart, costs one more `GET /cart`: the action sets the cart cookie, Next drops the client router cache when an action sets a cookie, and the eager home prefetch re-renders its session hole.
- **Two instances** (`scripts/shell-probe.mjs`, 16/16): a page rendered on A is served by B with 0 API calls (7–14 ms), including pages B had rendered before a bust; an admin product edit shows on B 734 ms after the save returned, a Composer publish 1018 ms; the other shop stays a cache hit; 24 interleaved two-shop renders, 0 crossed; another shop's internal path is a 404.
- **`scripts/cache-probe.mjs`: 31/31** (webhook refusals, catalog-only busts, replay, stray Draft Mode cookie, the editor bypass and the frame's edit markers).
- **Smoke:** 102 requests over both instances, electro, aurora (default template) and aurora previewed as bazaar, fa and en, shop and personal pages: no 5xx.

### 10.5 Integration fixes (this branch)

1. **The cart was read twice per page view.** The header badge's cart query mounted in the cached shell before the session seed hole streamed in, found no data and fetched `GET /api/cart` while the hole was already reading the cart. The query now stays idle until a value has landed (`cartQueryEnabled`); `refetch()` and the return-after-5-minutes re-read still work.
2. **After a bust, every replica re-rendered on its own.** A replica that held the busted entry in its L1 treated it as a miss without asking Redis, so it rendered again (and called the API again) even when another replica had already stored the fresh shell or data entry. Both handlers now drop the busted L1 entry and fall through to Redis; only an entry that passes the ledger is kept in L1. The shell phase's probe missed this because its second instance had never rendered those pages before the bust.

### 10.6 Targets (§3.13)

| target | result | |
|---|---|---|
| warm home ≤ 3 API calls | 0 for a guest, 1 with a cart | **met** |
| add-to-cart = 1 API call | 1 (2 on the add that creates the cart) | **met** |
| click revisit never shows a skeleton | no route skeleton on revisit within the router-cache window; the tour still flags a busy box on some revisits (§10.3) | **partly met** |
| throttled mobile LCP < 1.8 s (cold) | 988–1680 ms on every route (home 1680, PDP 1204) | **met** |
| home HTML < 90 KB gzipped | 158 KB on the wire from `next start`; the same document is 81 KB at gzip -9 and 61 KB at zstd -3 | **not met** |
| TTFB on a cache hit < 30 ms | 5–10 ms | **met** |
| click to a new route < 300 ms to shell (throttled) | 211–889 ms until the URL changes | **not met** |
| INP~ during hydration < 300 ms (throttled) | 688–840 ms | **not met** |

### 10.7 Gaps

- **Home HTML on the wire.** Next compresses the streamed document chunk by chunk, which doubles the gzip size (158 KB vs 81 KB for the same bytes). Caddy already has `encode zstd gzip`, but it passes Next's gzip through. Measure behind the production Caddy with `compress: false` in `next.config.ts` before switching; the flight payload (391 KB raw of the 838 KB document) is the next thing to cut.
- **Listing pages reveal 300 ms after the shell** (§9.4, decision pending), which also shows the listing skeleton on first clicks into a category.
- **Hydration INP** (≈ 700–840 ms on throttled mobile) and **mobile click-throughs** are network and hydration bound, not cache bound.
- **The first add-to-cart** costs a second call (above).
- **The default template answers 200 for unknown paths and products** (its not-found renders after the streamed shell). Pre-existing on `integration/dashboard`, not a bazaar issue.
- Carried over from §9.4: guest `/account` is a 200 with a client redirect; the first request for each new URL blocks; the cart's `max_quantity` still exposes exact stock; `/products/facets` and `/products/batch` shadow product slugs. (The `max_quantity` leak is fixed in §11.)


## 11. Security and verification review fixes (`fix/perf-review`)

Two reviews of `integration/perf` (a cache isolation and security review, and a verification of §10) found no cross-shop or personal-data leak, but eleven security findings and four correctness or performance problems. Each is fixed below with a regression test; the measurements in §11.3 use the §10 setup (production build, two `next start` instances sharing a private Redis, now `volatile-lru` with a password, this branch's API on the spin database).

### 11.1 Security fixes

| # | finding | fix |
|---|---|---|
| 1 | Anyone could fill the shared Redis with unknown URLs and random filter values | A not-found or error render (status ≥ 400) and a loader's "no such slug" (`raayti:local-only` tag) stay in a small per-process store for a minute and never reach Redis (`cache/quota.mjs`). A list or facets key is shared only when each taxonomy value names something the shop has (`known.ts`, `sharedListAllowed()`); a browser's `?ids=` list is read live. Each shop may write `CACHE_SHOP_QUOTA_MB` (64) per hour. Unknown categories and products now answer 404 (decided in the shell). Probe: 105 unknown URLs and filter values add 0 keys (was 15–33 per 15). |
| 2 | An evicted ledger let a fresh replica serve busted data | `cache-redis` runs `volatile-lru` (every entry has a TTL, the ledger has none). The ledger also fails closed: `next:tags` holds an epoch (`HSETNX`), every entry records the epoch it was written under, and a lost ledger gets a new epoch that makes every older entry a miss. Probe: deleting `next:tags` after a bust, a fresh replica re-reads `/deals` (1 API call). |
| 3 | `/bazaar/<shop>/fa/x.png` skipped the proxy | The matcher also runs the proxy for `/bazaar` and `/bazaar/:path*` (no static-file exclusion; a test ties the list to `RESERVED_SEGMENTS`), so such a path renders the host shop's 404. `shopProfile()` throws instead of caching `null`. |
| 4 | The build-wide Draft Mode value switched the cache off on any shop | `/__editor/start` sets `raayti_editor_scope`: an HMAC over host, expiry and the editor session's token, keyed from `STOREFRONT_REVALIDATE_SECRET`. The proxy honours Draft Mode only with a valid scope (Web Crypto, no network call), at most 120 renders a minute per session, and otherwise strips it (clearing it unless only rate-limited). Probe: the build value next to `ces_x` costs 0 API calls and is cleared. |
| 5 | The Web Vitals and visits endpoints were open and their numbers fakeable | The API accepts both only with `x-raayti-beacon: t=…,v1=HMAC(secret, t + "." + rawBody)` from the storefront (401 otherwise; Caddy also answers 404 for them on the public api host). The visitor cookie is `<id>.<HMAC>` and only ids the server signed are forwarded; `/api/visit` needs `Sec-Fetch-Site: same-origin` and allows 240 beacons per address per minute. Vitals rows are keyed `(tenant, visitor_hash, metric_id)`, capped at 250 per visitor per day, a batch without a user agent is dropped, and a path gets its own rollup row only once two visitors measured it. |
| 6 | The cart's `max_quantity` exposed exact stock | A managed-stock line's `max_quantity` and the add / update guard stop at `PUBLIC_LINE_QUANTITY_CAP` (20), so neither the field nor "add N until refused" reveals more than "20 or more". Unmanaged and backorderable items stay uncapped. |
| 7 | A captured webhook could be replayed on another replica | The receiver claims the delivery id in Redis (`SET next:rv:<id> 1 NX EX 600`) after its local guard, and gives it back on a failed delivery. Probe: replay on B answers `duplicate`. |
| 8 | Made-up tags could grow the ledger | `isTenantTag` accepts only the known kinds, and numeric ids for `product` / `reviews`. The wrong "leaked secret" comment is corrected (one global secret: the prefix check guards against sender bugs). |
| 9 | The storefront sat on the `data` network | `web` is on `edge` + a new internal `cache` network shared only with `cache-redis`, which now requires `CACHE_REDIS_PASSWORD`. The socket-proxy comment is corrected. |
| 10 | Browser-sent tenant headers were trusted where the proxy does not run | The proxy adds a random per-process mark (`x-raayti-proxy`); `currentTenant()`, `currentTenantRef()` and `apiServer()` read the tenant headers only next to it, otherwise the Host decides. |
| 11 | The Postgres search fallback used the raw text | `likeNeedles()` caps the typed and folded text at 120 characters and escapes `%`, `_` and `\`; the suggest fallback uses it too. |

Not done: **per-IP rate limiting of uncached renders at Caddy**. Stock Caddy has no rate limiter (it needs a third-party plugin built into the image), and many Iranian mobile users share carrier-grade NAT addresses, so a per-IP render budget would throttle real shoppers. Findings 1–3 remove the shared-cache flooding; what remains is ordinary render load, which the Caddy plugin or an upstream WAF can cap if it ever shows up.

### 11.2 Correctness and performance fixes

1. **Memory grew with every page view** (TanStack's 30-minute `gcTime` left three timers per server render, each holding the render alive). The server's query client now uses `gcTime: Infinity` (no timer; `queryGcMs()`). 300 home loads: 256 → 515 MB peak → 278 MB idle (was 186 → 849 MB and climbing); 1,100 mixed loads level off at 641 MB, 364 MB idle (was 2,545 MB and an out-of-memory crash).
2. **A scheduled sale showed 5–7+ minutes late.** The boundary sweep now deletes the API's own cache entries for what crossed a boundary (lists, details, the deals block, banners, the design) before it notifies the storefront, variation sale windows count too, and the product detail's API TTL stops at the product's or a variation's next sale edge, not only at deal edges.
3. **Production images lost the deployment id.** `turbo.json` passes `RAAYTI_TAG` and `RAAYTI_CACHE_HANDLERS` to the build task (turbo's strict env mode dropped them).
4. **The first add-to-cart downloaded ≈ 650 KB again.** A cookie set inside a server action empties Next's whole router cache. The first add now opens the cart through `POST /api/cart` (a route handler sets the cookie) and then runs the action: 2 requests and 62 KB in the browser (was 7–8 requests, ≈ 712 KB), still 2 API calls.
5. **Listing revisits between 30 s and 5 min showed the grid skeleton.** Visited pages are now kept as long as prefetched ones (`staleTimes.dynamic` 300 s), still refreshed quietly after a minute; and a revisit of the cart page re-reads the cart query instead of `router.refresh()`, which emptied the whole router cache and put every later revisit back on its skeleton.

### 11.3 Results after the fixes

Desktop, 3 runs, medians (§10.1 → now):

| route | TTFB | LCP cold | LCP warm | API calls per load |
|---|---|---|---|---|
| `/` | 10 → 6 | 160 → 144 | 84 → 76 | 0 |
| `/products` | 5 → 6 | 444 → 416 | 364 → 372 | 0 |
| category | 5 → 7 | 432 → 436 | 376 → 372 | 1 (cold, first render after restart) |
| PDP | 6 → 19 (one cold render) | 144 → 132 | 392 → 388 | 1 |
| `/deals` | 6 → 5 | 424 → 384 | 372 → 356 | 0 |
| `/cart` | 5 → 6 | 416 → 140 | 360 → 352 | 1 |

Throttled mobile, cold LCP: `/` 1680, `/products` 1208, category 1240, PDP 1088, `/deals` 1160, `/cart` 2496 (was 1620; the LCP element is a suggestion-rail image, and a build without the last client change measured 2952, so it follows the rail's images, not this change; worth a look).

Navigation tour (§10.3 → now):

| step | desktop | throttled mobile |
|---|---|---|
| click revisit `/` | 134 → **104 ms, no skeleton, 0 requests** | 847 ms, skeleton → **71 ms, none** |
| click revisit `/products` | 151 → **115 ms, no skeleton, 0 requests** | 509 ms, skeleton → **40 ms, none** |
| back / forward | 21–74 ms, 0 RSC | 23–87 ms, 0 RSC |

Targeted revisits (A → B → wait → click A by a link) after 0, 40 and 70 s: no route skeleton on desktop for `/products`, `/` and after visiting `/cart`; on throttled mobile none after 40 and 70 s (a hole fallback still shows right after a page loads, at 0 s).

Probes on the final build: `cache-probe.mjs` 31/31 (its Draft Mode check now asserts that a made-up editor cookie does NOT bypass the cache, and its editor flow carries the scope cookie); `shell-probe.mjs` 16/16 (admin edit on B 622 ms after the save); smoke over both instances, two shops, fa and en: no 5xx.

## 12. Instant navigation: personal pages as live holes (`fix/next-instant-insights`)

With Cache Components on, `next dev` validates every page for instant navigation and reports a **blocking-route insight** ("Route … encountered uncached / runtime / URL data … outside `<Suspense>`") in the dev overlay, the browser console and the terminal. The shell phase (§9) left the personal segments blocking (`instant = false` on their layouts), but that only exempts navigations *into* the segment: a page under it is still validated, so every account page, the sign-in page, the link-landing pages and the review page reported one, and so did the default template's account, sign-in, checkout and catalogue pages. `scripts/insights-crawl.mjs` found 60 distinct insights (fa, both templates, guest and signed-in, hard load).

### 12.1 The pattern

- **`LiveHole`** (`lib/live-hole.tsx`): `<Suspense>` with a required fallback in the final geometry. Anything that reads the shopper or the request (`searchParams`, cookies) renders inside one.
- **`ShopperHole`**: a `LiveHole` that reads the session inside the boundary and renders its callback with the shopper, or redirects a guest / an expired session to `/login?next=<page>`. Every account page (both templates) is `export default function Page(props) { return <ShopperHole returnTo="/account/…" fallback={<AccountSkeleton/>}>{() => <PageContent {...props}/>}</ShopperHole> }`: the old page body became `PageContent`, unchanged. Dynamic pages pass `returnTo` as a promise (`props.params.then(…)`), since a route param is runtime data.
- **The bazaar account layout is part of the shell**: the sidebar list renders at once and the identity card is its own hole (`AccountIdentitySkeleton` keeps the avatar row and the real pencil). The account `[id]` segments get a `generateStaticParams` placeholder (§8.1 S1) so the shell's own `usePathname()` users (quiet refresh, audience beacon, cart link) are not URL data.
- **Guests never see an account shell**: the proxy answers `/account*` without a session cookie with a **307** to the sign-in (`lib/account-gate.ts`, tested), which also restores the status code §9.4 lost. The hole's redirect (a 200 + client redirect on a load, a router redirect on a navigation) only covers a cookie whose session has expired.
- **Sign-in is all shell**: the OTP form reads `?next=` from `location.search` when the code is verified (`nextFromSearch`), and `SignedInRedirect` is an invisible hole that sends a signed-in shopper on.
- **Link landings** (`/verify-email`, `/alerts/unsubscribe`) render their card in the shell and read the token in a `LiveHole` (fallback: the action button's height). **Review page**: the product is cached; name and email prefill come from `PdpViewerHole` (`ViewerReviewForm`, re-keyed when the viewer lands).
- **Default template**: the root layout still blocks (§8.2 foundation, `instant = false`), but its pages are validated: the account layout no longer waits for the session (the rail renders at once, the name is a hole, like the bazaar frame), account pages use `ShopperHole`, and the categories, collection and checkout pages got a `loading.tsx` like the other catalogue pages.
- `instant = false` was removed from every bazaar layout (account, cart, `(focus)`, verify-email, alerts/unsubscribe, product review). The remaining ones: the default root layout (above) and `/__editor` (reads its session cookies by design).

### 12.2 Regressions

- `node apps/web/scripts/insights-crawl.mjs` (see the header and `apps/web/AGENTS.md`): every `page.tsx` of both trees, guest and shopper, hard load and client navigation; exit 1 on any insight. Run it in batches (`--only`, `--only-exact`) on a small machine: `next dev` keeps every compiled route in memory.
- Lint `raayti/personal-read-in-hole`: a personal loader or `await searchParams` in a route component's body outside a hole (metadata may read it: Next streams it once the page has a hole), unless the page has its own `loading.tsx`.

### 12.3 Results

Crawled on 2026-12-01 against `next dev` (fa only), the API on a copy of the spin database, shopper `0935…162` with a cart, favourites, a list, alerts, 5 orders, 3 addresses and a return; both templates on the bazaar shop (`electro`, the default tree through the template preview cookie).

| | before | after |
|---|---|---|
| distinct insights (hard load) | 60: 35 uncached data in a page, 9 runtime data (`searchParams`) in a page, 14 runtime and 2 uncached data in `generateMetadata()` | 0 |
| visits (load + client navigation from `/` and from a sibling, guest + shopper, `/__editor` with an editor session) | 133 loads | 337, 0 insights |
| hydration errors on bazaar pages with a cart button inside a hole | 11 pages | 0 |

Two kinds appeared only once the account frame joined the shell and were fixed on the way: `usePathname()` URL data on the account `[id]` pages (fixed with the `generateStaticParams` placeholder) and the cart button's hydration mismatch inside a hole (its count renders after hydration). A production build lists every bazaar account page as partially prerendered (`◐`); a cookie-less `/account*` answers 307, an expired session lands on `/login?next=…` from the hole, a signed-in `/login?next=` goes on, and orders, an order, alerts, lists, a return and addresses render the shopper's data in both templates.
