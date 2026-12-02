# Performance round 2: plan

Plan, 2026-12-02. **Status: integrated.** Workstreams A–D are merged into `perf/round-2`; the before → after for every budget, the CI checks and what is still open are in [`performance-round-2/integration.md`](performance-round-2/integration.md), and each workstream's items are in its own results file there. The measurement harness is `scripts/perf/` (see its README).

**The short version.** Shoppers on phones download 61% less HTML for the home page (155.7 → 61.2 KB on the wire) and 23–43% less for the other pages, and see first-visit LCP 56–88 ms sooner on five of six routes. In the shop admin, the analytics and product-editor pages ship 178–221 KB less JavaScript, revisits make no server round trip, the reviews page loads in 0.4 s instead of 1.4 s, and the API no longer fails under 20 concurrent requests. In the dev loop, the storefront's first page compiles in 7 s instead of 21 s, HMR takes 0.8 s instead of 1.9 s, and no dev server can grow past a 4 GB heap.

**Scope:**
- the storefront (`apps/web`)
- the shop admin (`apps/admin`)
- the platform console (`apps/platform`)
- the API (`apps/api`)
- the edge (`deploy/`)
- the dev loop and CI

**The goal.** The owner wants everyone who uses Raayti to enjoy it:
- the team, who sit in the dev loop all day;
- shop owners and operators, who work in the admin and the console all day;
- shoppers on Iranian mobile networks.

That means low latency at runtime, and a dev loop that stays fast and within its memory for a whole working day.

**What this plan is.** It turns the baseline measured on 2026-12-02 and four research reports into budgets, a ranked backlog, and four workstreams that own separate files. The reports covered:
- Next.js and Turbopack;
- React and client UX;
- the Node.js runtime;
- API and BFF latency.

**How to read it.**
- **"Now"** is the baseline in §2: `perf/round-2` at `92bba8f5`, which merges `integration/dashboard` at `db11e80c`. Another source is named where one is used.
- **Targets** are our proposals.
  - A workstream may move a target when its own data says so. It records why in its results file (§6.4).
  - CI limits only move down. The one exception is when the owner accepts an increase for a new feature.
- **Every backlog item** names a baseline number and its evidence. Evidence is one of:
  - a file in this repo;
  - a source in §10;
  - `[source]`: behaviour read from the Next 16.4.6 `dist` code, because the docs say nothing about it.
- **Who reads what.**
  - The owner: §1, §3, §6 and §9.
  - The people building it: §4, §5, §7 and §8.

---

## 1. Goals

1. **Dashboards feel instant.**
   - A sidebar click paints feedback at once (within 50 ms).
   - A page visited earlier comes back with no server round trip.
   - A list shows its data in the first paint, or right after it.
   - No screen waits on a request it could have started earlier.
2. **Shoppers on Iranian 4G get a fast store with good Core Web Vitals.**
   - Keep everything round 1 built (`apps/web/docs/performance.md`).
   - Close the targets round 1 missed: HTML weight on the wire, hydration INP, and click-to-shell on slow links.
3. **The dev loop is fast and its memory has a ceiling.**
   - Cold compiles take seconds.
   - HMR takes under half a second.
   - A restart is warm.
   - A dev server's memory stays flat for a working day. The owner's machine must never run out of RAM again.
4. **The API is fast and correct when many requests arrive at once.**
   - No request waits on a pool deadlock.
   - The fixed cost of each request is small.
   - Payloads carry what the screen shows and nothing more.
   - The edge compresses each response once and keeps its connections to the apps healthy.
5. **Wins stick.**
   - Per-route JavaScript limits, and API query-count and payload budgets, run in CI.
   - Everything else has a harness run anyone can repeat.

---

## 2. Baseline (2026-12-02)

**How it was measured:**
- tool: `scripts/perf` (see its README);
- machine: the owner's WSL2 machine, 8 CPUs, Node 26.3.0;
- one server at a time, with `NODE_OPTIONS=--max-old-space-size=4096`;
- data: shop `electro` on a 241 MB copy of the spin database, served by a production build of the API on its own port.

Runtime numbers are medians over several runs, and build numbers are medians of 3 cold builds. Dev-loop numbers come from a single pass, because a cold compile can only be measured once per cache state. The raw JSON lived in the session scratchpad. Re-run everything with `node scripts/perf/run-all.mjs --out <dir>` (about 60 min).

**Already fixed before this baseline** (`perf/admin-dev-speed`, merged into `integration/dashboard`):
- The per-icon lucide chunks. They were 4,244 of 6,033 admin dev chunks; admin dev now builds 506 client chunks.
- The spin memory guard. It restarts an idle dev server that is above 6,144 MB RSS.

The earlier field reports (12.7 GB RSS after 13.5 h, a 136 s HMR) predate both fixes.

### 2.1 Dev loop (`next dev`, Turbopack)

| | admin | web | platform |
|---|---|---|---|
| ready (cold start) | 273 ms | 939 ms | 279 ms |
| slowest cold route (wall time until `load`) | `/products` 2,553 ms (compile 1,830) | `/` 21,464 ms (compile 13,000) | `/tenants/4` 1,805 ms |
| the same route, warm | 423 ms | 3,329 ms (application code 2,600) | 300 ms |
| the same route after a restart that keeps the disk cache | 2,380 ms | 3,200 ms | 1,784 ms |
| HMR, edit → DOM | 195 ms | 1,859 ms | 95 ms |
| RSS after 6 routes → after a 30-page crawl | 2,315 → 5,151 MB | 3,462 → 5,840 MB | 1,820 → 2,729 MB |
| crawl pages over 2 s | 3 of 30 | 0 of 30 | 0 of 30 |
| sign-in (first compile of the login page, its action and the landing page) | 8.1 s | – | 5.9 s |

- **Per-request overhead.** The dev log splits each request into `next.js` (compile), `generate-params` and application code.
  - Admin pages spend **`generate-params` p50 287 ms** over the session (42–304 ms per request). F3 in §2.6 explains why.
  - Route handlers have no `generate-params` share.
- **BFF route handlers in dev:**
  - admin: p50 46 ms, p95 560 ms. The first call to each handler compiles it, which takes about 420 ms.
  - console: p50 506 ms, because each handler compiles on its first call.
- **Restarts.** A restart that keeps the disk cache helps the storefront: compiling `/products` drops from 3,500 to 54 ms. It does **not help admin or platform**, which compile as if cold. The spin memory guard assumes restarts are warm.
- **Disk.**
  - admin: `.next/dev` holds 13 GB, 11 GB of it in `cache/turbopack`;
  - web: 1.3 GB;
  - platform: 543 MB.
- **Where the memory goes.**
  - RSS above the 4,096 MB heap cap is native memory (Turbopack), not the JS heap.
  - Spin starts `next dev` without `NODE_OPTIONS`, so the owner's servers run with a 24,087 MB heap limit: 50% of RAM, Next's default [source: `cli/next-dev.js`].

### 2.2 Production builds and bundles (`next build`, Turbopack)

| | admin | web | platform |
|---|---|---|---|
| build wall time (compile / typecheck) | 25.6 s (8.3 / 15.6) | 24.3 s (7.8 / 11.9) | 12.5 s (5.5 / 5.8) |
| peak RSS | 2,203 MB | 3,493 MB | 1,886 MB |
| shared first-load JS (gzip) | 197.5 KB | 132.6 KB | 241.6 KB |
| first-load JS per route, median / max (gzip) | 469.7 / 776 KB | 213 / 352.5 KB | 431.6 / 590.8 KB |
| all client JS (gzip, files) | 2,385 KB (201) | 1,439 KB (137) | 770 KB (42) |
| CSS (raw) | 155 KB | 400 KB | 112 KB |

**What makes the heaviest routes heavy.** This attribution is approximate: it works at chunk level, by searching the same build for marker strings of each library.

| app | route | first load (gzip) | largest route-only parts |
|---|---|---|---|
| admin | `products/[id]`, `products/new` | 776 KB | tiptap/ProseMirror 162 KB, imported statically by `views/products/detail/product-detail.tsx`; data grid 48 KB; react-hook-form + zod 31 KB |
| admin | the 7 `analytics/*` routes | 636–643 KB | recharts about 137 KB, imported statically by `report-series-chart.tsx` and the audience charts |
| admin | lists (`products`, `orders`, `customers`, …) | 550–614 KB | data grid 48 KB; three Jalali date chunks, about 60 KB; dnd-kit 16 KB |
| admin | the lightest signed-in page (`settings`) | 391.8 KB | the authenticated shell: 194 KB on top of the 197.5 KB root |
| platform | `tenants/[id]`, `infrastructure` | 591 / 571 KB | recharts 132 KB (`InfraChart.tsx`, `MetricsChart.tsx`) |
| web | `checkout`, product page (PDP), category | 347 / 342 / 316 KB | route-only 215 / 210 / 184 KB |

**The admin HTML is mostly translations.** Each admin HTML document is 300–407 KB raw and 66–77 KB gzipped, and the Persian message catalog is most of that.
- `NextIntlClientProvider` in `app/[locale]/layout.tsx` has no `messages` prop, so the whole `fa.json` is sent in every document. That file is 264 KB minified, 60 KB gzipped, with 52 namespaces.
- The console has the same pattern on a smaller scale: its catalog is 65 KB raw / 18 KB gzipped, in a 100–118 KB document.

### 2.3 Runtime: storefront (`next start`, cold API caches)

Mobile columns use a Pixel 7 profile: 150 ms RTT, 1.6 Mbps, 4× CPU slowdown.

| route | server-cold TTFB | HTML raw / gzip | RSC raw / gzip | desktop LCP cold / warm | mobile FCP / LCP cold / LCP warm |
|---|---|---|---|---|---|
| `/` | 850 ms | 803 / 80 KB | 0.8 KB (prefetch) | 136 / 84 | 944 / 1,668 / 860 |
| `/products` | 88 | 358 / 44 | 144 / 22.6 | 428 / 372 | 1,088 / 1,292 / 700 |
| category | 71 | 357 / 44 | 142 / 22.3 | 428 / 380 | 1,100 / 1,292 / 732 |
| PDP | 265 | 620 / 70.5 | 229 / 34.5 | 116 / 400 | 1,264 / 1,264 / 788 |
| `/deals` | 67 | 225 / 39 | 123 / 21.3 | 116 / 372 | 884 / 1,256 / 604 |
| `/cart` | 62 | 229 / 34 | 118 / 17.3 | 160 / 372 | 1,072 / 1,596 / 688 |

**Round 1's guarantees still hold:**
- TTFB on a cache hit is 5–6 ms;
- CLS is 0 on every route;
- once the cache is warm, a guest page view costs 0 API calls.

**Other numbers:**
- JS on the wire is 314–379 KB per page on mobile.
- Warm desktop LCP on the listing pages is about 370 ms. That is React's Suspense reveal batching (performance.md §9.4).

**Still open from round 1** (performance.md §10.6):
- **Home HTML is 158 KB on the wire.** Next gzips each streamed chunk separately; the same bytes are 81 KB at gzip -9 and 61 KB at zstd -3.
- **Clicking to a new route takes 211–889 ms** on throttled mobile, against a target under 300 ms.
- **Hydration INP is unsettled.** The two lab methods disagree, and neither is field data:
  - 688–840 ms with `apps/web/scripts/perf-measure.mjs`, which takes the worst event after a real click while the page hydrates;
  - 8–24 ms with the round-2 harness, which records one `web-vitals` tap at first contentful paint.

### 2.4 Runtime: shop admin and console (`next start`)

| | admin | console |
|---|---|---|
| hard-load crawl (30 pages), time to settled p50 / p95 | 191 / 807 ms | 155 / 280 ms |
| sidebar click → settled: first visit / revisit | 33–212 / 81–202 ms | 42–205 / 20–129 ms |
| sidebar click → URL changes | 25–88 ms | 14–67 ms |
| HTML document raw / gzip | 300–407 / 66–77 KB | 100–118 / about 26 KB |
| RSC payload per client navigation | 3–12 KB raw | 2–4 KB raw |
| server RSS after the crawl | 454 MB | 289 MB |

**Revisits are no faster than first visits.** Three things combine [docs:prefetching]:
- Every route is dynamic, because the `(authenticated)` layout reads cookies.
- Only 3 of 67 admin pages, and none of the 11 console pages, have a `loading.tsx`, so almost nothing is prefetched.
- `staleTimes.dynamic` is 0, so the router does not reuse a visited page.

So every click waits for a server render.

**Time to data on a hard load** (until the first table row appears). The data is fetched by the browser after hydration.

| admin list | TTFB | FCP | first row | settled | BFF calls |
|---|---|---|---|---|---|
| `/products` | 31 ms | 108 ms | 467 ms | 490 ms | 12 |
| `/orders` | 26 | 104 | 417 | 431 | 8 |
| `/customers` | 26 | 84 | 356 | 372 | 9 |
| `/coupons` | 25 | 84 | 358 | 370 | 9 |
| `/products/reviews` | 24 | 92 | 532 | **1,374** | 14 |
| `/pages` | 22 | 100 | 335 | 347 | 10 |

The console's lists show their first row after 190–220 ms.

### 2.5 API and database

**The BFF itself is cheap.**
- The 15 most-called admin GETs, 30 sequential samples each: direct p50 is 3.3–15.9 ms and p95 is 4.3–16.8 ms.
- In a production build the BFF adds **about 2 ms at p50**; the console's BFF adds 1.3–2.5 ms.
- The 350–390 ms "BFF overhead" seen earlier is a dev-server cost (compiling and GC), not a cost of the BFF pattern.

**The same chrome data is fetched again and again.** Calls during a 30-page admin crawl:
- `settings/datetime`: 63, about 2 per page;
- `shop`: 33;
- `profile`, `notifications`, `settings/general`, `orders/counts` and `returns/counts`: 30 each, one per page.

**Database, during the admin crawl:**
- 6,557 statements: 823 ms of execution plus 1,037 ms of parse/bind.
- **Every authenticated request runs about 6 statements before its own work.** About 805 of each:
  - `BEGIN`
  - `set_config`
  - the token `SELECT`
  - the user `SELECT`
  - `UPDATE auth_access_tokens SET last_used_at`
  - `COMMIT`
- The heaviest single statements: `product_translations IN (…)` at 22.6 ms and `media IN (…)` at 20.1 ms.

**Database, during the console crawl:**
- `SUM(size_bytes) FROM media WHERE tenant_id = ANY(…)` ran 47 times for 351 ms: half of the crawl's database time.
- `INSERT INTO billing_settings … ON CONFLICT DO NOTHING` runs on reads, 39 times.

**Database, during the storefront crawl** (after warm-up): 1,046 statements, 96 ms in total.

**From the spin's own access log** (dev mode):
- trivial routes answered from the cache cost 14–18 ms at p50;
- 18.5% of admin GETs repeat the same route within 1 s;
- `/admin/products` has a p95 of 1.2 s. That is the reviews page's 500-row lookup (F6).

### 2.6 Findings from code and research reads

| # | finding | where |
|---|---|---|
| F1 | **Connection-pool deadlock.** The request transaction holds one pool connection. The access-token check then takes a second from the same pool, and the `last_used_at` write a third. A reproduction of this pattern (knex 3.3, `pool.max` 20) finishes 19 concurrent requests in 79 ms and fails all 20 when 20 arrive at once. Knex's default acquire timeout is 60 s, so in production each request would hang for a minute and then fail. One hard load of an admin list already makes 8–14 calls, so two tabs or two operators are enough. | `app/middleware/tenant_context_middleware.ts`, `DbAccessTokensProvider.verify()` in `@adonisjs/auth`, `config/database.ts` (its pool comment describes the symptom) |
| F2 | **Next compresses every response, so Caddy can't.** Next gzips on the Node event loop, and Caddy passes an already-encoded body through unchanged. Browsers never get Caddy's zstd, and the storefront home doubles in size on the wire. | no `compress: false` in any `next.config.ts`; `encode zstd gzip` in `deploy/caddy/Caddyfile` |
| F3 | **`next dev` forks a process per request.** On a request for a dynamic route, it forks a jest-worker to run `generateStaticParams`, then destroys the worker. The panels' root layouts export `generateStaticParams` for the locales. | [source] `server/dev/next-dev-server.js`; `apps/{admin,platform}/src/app/[locale]/layout.tsx` |
| F4 | **Keep-alive timeouts don't match.** Node's server `keepAliveTimeout` is 5 s; Caddy's upstream keepalive is 2 min. Caddy can reuse a socket Node has just closed, and a POST is not retried. | Next standalone reads `KEEP_ALIVE_TIMEOUT` [source: `build/utils.js`], but nothing sets it; Adonis sets nothing |
| F5 | **The panels call the API through the edge.** Admin and console server code calls `https://api.<domain>`. Caddy's network alias keeps those calls on the box, but each one still pays for TLS and a Caddy hop, and undici keeps an idle connection for only 4 s. The storefront already calls `http://api:3333`. The API also sees the BFF container as the client (RUNBOOK, "Known gaps"). | `apps/admin/src/app/api/admin/[...path]/route.ts`, `apps/admin/src/lib/{api,auth}.ts`, the console's equivalents, `deploy/compose.yaml` |
| F6 | **The reviews page downloads the whole catalogue.** It fetches `products?limit=500` (12.9 MB, 927 ms on the dev API) to show product names, plus 5 parallel `limit=1` count requests. | `apps/admin/src/lib/reviews/queries.ts:58` |
| F7 | **The admin refetches on every mount.** The `QueryClient` sets `refetchOnMount: "always"` for every query, which overrides its 5-minute `staleTime`. The date and money providers also refetch settings the layout already loaded on the server. | `apps/admin/src/lib/queries/QueryProvider.tsx`, `lib/datetime/provider.tsx`, `lib/currency/provider.tsx` |
| F8 | **Dashboard KPIs are computed in the browser from the last 100 orders.** They are wrong once a shop has more. Separately, `useActiveProductsCount` filters on `status: "published"`, but the stored value is `publish`, so it always returns 0. | `apps/admin/src/lib/queries/dashboard.ts` |
| F9 | **Admin product-list rows are heavy.** Each row is 15–28 KB: every image variant, and every locale's description. A page costs 10 preload queries. The product picker, the command palette and the collection editor all reuse this payload. | `apps/api/app/controllers/admin/catalog/products_controller.ts:155-161` |

---

## 3. Budgets

**How each kind of budget is measured:**
- **Dev-loop and runtime numbers:** `scripts/perf` on the owner's machine. These are noisy, so compare medians taken in the same machine state.
- **Bundle numbers:** read from the build output. These are deterministic and enforced in CI (§7.1).
- **API statement counts and payload sizes:** Japa tests. These are deterministic and enforced in CI (§7.3).

### 3.1 Dev loop (local gate: `scripts/perf/dev-loop.mjs`)

| metric | admin: now → target | web: now → target | platform: now → target |
|---|---|---|---|
| ready | 273 ms → ≤ 500 | 939 → ≤ 1,000 | 279 → ≤ 500 |
| slowest cold route of the 6 measured | 2,553 → ≤ 1,500 ms | 21,464 → ≤ 6,000 | 1,805 → ≤ 1,200 |
| slowest warm route | 423 → ≤ 300 ms | 3,329 → ≤ 800 | 351 → ≤ 250 |
| first load after a restart that keeps the disk cache (slowest route) | 2,380 → ≤ 600 ms | 3,200 → ≤ 1,000 | 1,784 → ≤ 500 |
| HMR, edit → DOM | 195 → ≤ 200 ms | 1,859 → ≤ 500 | 95 → ≤ 200 |
| dev overhead per page request (`generate-params` p50) | 287 → ≤ 50 ms | 58 → ≤ 30 | 41 → ≤ 30 |
| RSS after the 30-page crawl | 5,151 → ≤ 3,000 MB | 5,840 → ≤ 3,500 | 2,729 → ≤ 2,000 |
| peak RSS over a scripted 4-hour session | 12.7 GB before the lucide fix → ≤ 4,000 MB | not measured → ≤ 4,500 | not measured → ≤ 2,500 |
| Turbopack disk cache after a week | 11 GB → ≤ 2 GB | 1.3 → ≤ 2 GB | 0.5 → ≤ 1 GB |
| sign-in, first compile | 8.1 → ≤ 4 s | – | 5.9 → ≤ 3 s |
| production build wall time | 25.6 → ≤ 20 s | 24.3 → ≤ 20 s | 12.5 → ≤ 10 s |

**Whole machine:**
- **Typecheck.** A cold `tsc --noEmit` takes 29.3 s for admin, 17.5 s for api and 23.2 s for web. Target: 5 s or less each. This needs TypeScript 7 (C7, owner approval).
- **A whole spin** (api, queue worker, the three dev servers and their containers) uses at most 12 GB RSS after a 4-hour session.
- **No dev server runs with a heap limit above 6 GB.**

### 3.2 Production bundles (enforced in CI, §7.1)

**How first-load JS is computed.** For each route: the union of its first-load chunks listed in `.next/diagnostics/route-bundle-stats.json`, gzipped at level 9. This is exactly what `scripts/perf/build.mjs` computes.

**How the limits move.** CI starts every route at its current size × 1.03. Each limit then ratchets down to the target as the work lands.

| app | route or group | now (gzip) | target |
|---|---|---|---|
| admin | shared by every route | 197.5 KB | ≤ 200 |
| admin | `login` and the other signed-out pages | 253 | ≤ 255 |
| admin | `settings` (stands in for the authenticated shell) | 391.8 | ≤ 330 |
| admin | `dashboard` | 409.5 | ≤ 350 |
| admin | `products` | 614.3 | ≤ 480 |
| admin | `orders`, `customers`, `coupons`, `pages`, `products/reviews` | 550–560 | ≤ 450 |
| admin | `products/[id]`, `products/new` | 776 | ≤ 600 |
| admin | `analytics/*` | 636–643 | ≤ 480 |
| admin | any other or new route | its current size | ≤ 450 |
| platform | shared by every route | 241.6 | ≤ 220 |
| platform | `tenants/[id]` / `infrastructure` | 590.8 / 570.5 | ≤ 440 / ≤ 420 |
| platform | overview, `tenants`, `billing`, `plans`, `settings` | 424–450 | ≤ 390 |
| web | shared by every route | 132.6 | ≤ 135 |
| web | bazaar home | 263.3 | ≤ 240 |
| web | bazaar `products`, `deals`, `search`, `collections/[slug]` | 303 | ≤ 270 |
| web | bazaar `category/[slug]` | 316.2 | ≤ 280 |
| web | bazaar `product/[slug]` | 342.1 | ≤ 300 |
| web | bazaar `cart` / `checkout` | 263.5 / 347.4 | ≤ 250 / ≤ 320 |
| web | bazaar `checkout/success`, `checkout/failed` | 352.5 | ≤ 280 |
| web | bazaar `account/*` | 248–351 | ≤ 300 |
| web | default template and any other or new route | its current size | ≤ 300 |

**CSS.** Raw totals are 155 KB (admin), 400 KB (web) and 112 KB (platform). Each is held at its current size × 1.03.

### 3.3 Runtime: storefront

**Field data.** The p75 values come from Audience → Speed (`analytics_vitals_daily`) and from the console's fleet view. They apply once a shop has real traffic; synthetic demo rows don't count. The "good" column is web.dev's threshold [vitals].

| metric | good | Raayti target, mobile | Raayti target, desktop |
|---|---|---|---|
| LCP p75 | ≤ 2.5 s | ≤ 2.0 s | ≤ 1.2 s |
| INP p75 | ≤ 200 ms | ≤ 150 ms | ≤ 100 ms |
| CLS p75 | ≤ 0.1 | ≤ 0.05 | ≤ 0.05 |
| FCP p75 | ≤ 1.8 s | ≤ 1.5 s | ≤ 1.0 s |
| TTFB p75 | ≤ 0.8 s | ≤ 0.6 s | ≤ 0.3 s |

**Lab data.** These run behind the edge emulator (§5.1) on the throttled Pixel 7 profile, except the two server rows.

| metric | now | target |
|---|---|---|
| LCP, cold, all 6 routes | 1,256–1,668 ms | ≤ 1,400 ms |
| FCP | 884–1,264 ms | ≤ 1,000 ms |
| home HTML on the wire | 158 KB, Next's gzip (performance.md §10.6) | ≤ 90 KB |
| JS on the wire per page | 314–379 KB | ≤ 300 KB |
| hydration INP, using the one method B0 settles on | 8–24 or 688–840 ms (two methods) | ≤ 200 ms |
| click → new route URL change | 211–889 ms (performance.md §10.6) | ≤ 300 ms |
| server-cold TTFB, home (mostly API fan-out on a cold cache: moved by D2, D17 and B3) | 850 ms | ≤ 600 ms |
| TTFB on a cache hit / API calls per warm guest view / CLS | 5–6 ms / 0 / 0 | hold: ≤ 15 ms / 0 / ≤ 0.01 |
| server RSS after the 30-page crawl | 681 MB | ≤ 700 MB |

### 3.4 Runtime: dashboards (admin and console, `next start`)

| metric | admin now | console now | target |
|---|---|---|---|
| sidebar click → feedback painted (URL change or skeleton) | 25–88 ms | 14–67 ms | ≤ 50 ms p95 |
| click → settled, first visit | 33–212 ms | 42–205 ms | ≤ 150 ms p95 |
| click → settled, revisit within 5 min | 81–202 ms | 20–129 ms | ≤ 100 ms p95; no RSC request, and no BFF request while the data is still fresh |
| hard load → first row (lists) | 335–532 ms | 190–220 ms | ≤ 200 ms p50 |
| reviews page, hard load → settled | 1,374 ms | – | ≤ 400 ms |
| BFF calls per hard load of a list | 8–14 | 2–3 | ≤ 4 |
| HTML document, gzip | 66–77 KB | about 26 KB | ≤ 25 KB / ≤ 15 KB |
| hard-load crawl, time to settled p95 | 807 ms | 280 ms | ≤ 400 / ≤ 250 ms |
| interaction latency: select-all, tab switch, typing in a list search, opening quick edit (A0 adds the probes) | not measured | not measured | ≤ 100 ms desktop; ≤ 200 ms at 4× CPU |
| throttled hard load → first row (150 ms RTT, 1.6 Mbps, 4× CPU) | not measured | not measured | ≤ 2.5 s (confirm after A0) |
| server RSS after the crawl | 454 MB | 289 MB | ≤ 500 / ≤ 350 MB |

### 3.5 API and database

| metric | now | target |
|---|---|---|
| fixed SQL statements per authenticated GET | about 6 | ≤ 3; no SQL at all for a cache hit on a lazy path |
| token writes per authenticated GET | 1 | ≤ 1 per token per minute |
| concurrent authenticated requests before failures start | 19 (`pool.max` is 20) | ≥ 4 × `pool.max`, with 0 errors |
| top admin GETs, API time p95 (sequential, warm) | ≤ 16.8 ms | chrome endpoints ≤ 10 ms; lists ≤ 25 ms |
| admin GETs with 40 concurrent requests in flight, p95 | they fail | ≤ 75 ms, 0 errors |
| BFF overhead in a production build, p50 / p95 | 2 ms / about 2–5 ms (no TLS hop measured) | ≤ 2 ms / ≤ 5 ms with the production network path (D3) |
| `products?limit=20` (the admin list) | 311 KB | ≤ 40 KB |
| reviews page payload | 12.9 MB | ≤ 100 KB |
| dashboard KPI data | 94 KB (`orders?limit=100`) | ≤ 5 KB in one call |
| console crawl: database time spent summing `media` | 351 ms (47 calls) | ≤ 30 ms |
| storefront API p95 during the cold-cache crawl | 97 ms | ≤ 80 ms |
| 502s and connection resets during a 30-minute soak with idle gaps | not measured | 0 |

---

## 4. Prioritised backlog

**Impact:**
- **3**: every user on every request or visit, or a correctness bug.
- **2**: many users on common screens, or the whole team's daily dev loop.
- **1**: some screens, or occasional.

**Effort:**
- **S**: ½ day or less.
- **M**: 1–3 days.
- **L**: more than 3 days.

**Priority:**
- **P0**: impact 3 at effort S or M, a correctness bug, or something the other items need.
- **P1**: impact 2–3 at effort M.
- **P2**: impact 1–2, or it needs another item first.
- **P3**: spikes, items to measure first, and optional work.

The rank orders by value. The execution order is in §5 and §6.

### 4.1 P0

| # | ID | item | impact · effort | baseline → target | evidence |
|---|---|---|---|---|---|
| 1 | C0 | Step 0: the config seam, bundle budgets in CI, a lock for timing runs, an edge emulator in the harness | enabler · M | – | §5.1, §7 |
| 2 | D1 | Fix the pool deadlock: verify access tokens on the request transaction, or authenticate before opening it | 3 · M | everything fails at 20 concurrent (`pool.max`) → 0 errors at 4 × `pool.max` | F1; [knex-pool]; `apps/api/AGENTS.md` (the token provider runs on its own connection) |
| 3 | D2 | Stop writing the token on every request; cache the verified token and user (Bentocache L1, 30–60 s, evicted over the bus on logout or revoke) | 3 · M | about 6 fixed statements per request, 805 token `UPDATE`s per crawl → ≤ 3 statements, ≤ 1 write per token per minute | §2.5; [adonis-tokens]; [last-used-jira]; [last-used-gitlab] |
| 4 | A1 | `loading.tsx` boundaries in the admin and the console, plus `staleTimes.dynamic` | 3 · S | revisit 81–202 ms, the same as a first visit; loading boundaries on 3 of 67 and 0 of 11 pages → revisit ≤ 100 ms with no requests | §2.4; [docs:prefetching]; [docs:staleTimes]; [app-like] |
| 5 | A2 | Admin query defaults: `refetchOnMount: "always"` only for the persisted root; the date and money providers start from the server config; a `staleTime` per query family | 3 · S | 63 `settings/datetime` calls per 30 pages; 8–14 BFF calls per list load → ≤ 4 | F7; [tq-render]; [tq-ssr] |
| 6 | D3 | A server-only `API_INTERNAL_URL=http://api:3333` for the admin and the console; forward `X-Real-IP` | 3 · S | every BFF call pays for TLS and a Caddy hop, and API rate limits see the container → plain HTTP on the internal network, and per-user limits work | F5; [docs:bff]; [undici-client]; RUNBOOK "Known gaps" |
| 7 | D4 | Compress once, at Caddy: `compress: false` in all three apps; Caddy 2.10 → 2.11.x | 3 · S | home 158 KB on the wire (Next's gzip) → ≤ 90 KB of zstd; the work also leaves the Node event loop (Node's zlib, per 57 KB payload: gzip level 6 takes 0.21 ms, zstd level 3 takes 0.09 ms) | F2; [next-compress]; [caddy-encode]; [caddy-releases] |
| 8 | D5 | Align keep-alive so Caddy always closes an idle upstream socket first: Caddy `keepalive 60s` for every app upstream; Node idle timeout 75 s (`KEEP_ALIVE_TIMEOUT` for Next, `keepAliveTimeout` for Adonis), with `headersTimeout` just above it | 2 · S | Node 5 s vs Caddy 2 min → 0 resets in a 30-minute soak with idle gaps | F4; [caddy-rp]; [docs:cli] |
| 9 | D6 | Reviews: embed a product summary in `/admin/reviews`; add `GET /admin/reviews/counts` (one `GROUP BY`) | 3 · M | 12.9 MB, 14 BFF calls, settled at 1,374 ms → ≤ 100 KB, ≤ 5 calls, ≤ 400 ms (with A3) | F6; §2.4 |
| 10 | C1 | Cap the dev heap in spin: `--max-old-space-size=4096`, or 6144 for admin if it restarts too often | 2 · S | 24,087 MB heap limit → ≤ 6 GB | §2.1; [memory-usage]; [node-memory]; [source] `cli/next-dev.js` |
| 11 | C2 | Make admin and console restarts warm | 2 · M | `/products` after a restart 2,380 ms vs 2,553 cold (web: compile 3,500 → 54 ms) → ≤ 600 ms | §2.1; [next-16-3-turbopack]; [turbopack-api] |
| 12 | C3 | Wipe the 11 GB admin Turbopack cache once, then turn on `turbopackGc` | 2 · S | 11 GB → ≤ 2 GB after a week | §2.1; [turbopack-gc]; [next-16-4] |
| 13 | A0, B0, D0 | Measurement enablers. A0: interaction-latency probes and throttled runs for the panels. B0: one hydration-INP method, with LoAF attribution. D0: a per-request SQL statement counter, a payload-size helper and a concurrency script for the API | enabler · S | these measurements are missing | §2.3, §2.4, §2.5 |

### 4.2 P1

| # | ID | item | impact · effort | baseline → target | evidence |
|---|---|---|---|---|---|
| 14 | A3 | Move the admin onto D's leaner reads: reviews (D6), the dashboard summary (D8), the product summary view (D7); delete `useActiveProductsCount` | 3 · S | see D6–D8 | F6, F8, F9 |
| 15 | A4 | Lazy-load the product editor's rich-text field (tiptap/ProseMirror) | 2 · S | `products/[id]` and `products/new` 776 KB, 162 KB of it tiptap → ≤ 600 KB | §2.2; [ship-less-js] |
| 16 | A5 | Lazy-load the charts on the admin's analytics pages and the console's tenant and infrastructure pages, behind fixed-size skeletons, with stable `dataKey`s | 2 · S | analytics 636–643 KB (recharts about 137 KB); console 591 / 571 KB (132 KB) → ≤ 480; ≤ 440 / ≤ 420 | §2.2; [recharts-perf]; [ship-less-js] |
| 17 | A6 | Send only the message namespaces that each route's client components use | 2 · M | admin HTML 66–77 KB gzip, 60 KB of it the catalog → ≤ 25 KB | §2.2; the storefront does the same (`apps/web/src/lib/i18n/pick-messages.ts`, performance.md §3.10 and F-8) |
| 18 | A7 | Data before paint. Prefetch the destination list's query when the user points at, focuses or touches a sidebar or command-menu link. Render the first page of the main lists on the server (`HydrationBoundary`) | 3 · M | first row 335–532 ms after a hard load; a first visit settles in up to 212 ms → first row ≤ 200 ms; first visit ≤ 150 ms | §2.4; [tq-prefetch]; [tq-ssr]; [app-like]; [v0-instant] |
| 19 | A8 | Trial the React Compiler (the Rust build) in both panels; adopt it only if the measurements win | 2 · M | no interaction-latency data yet (A0) → adopt if 2 of the 4 interactions get at least 15% faster, none gets more than 5% slower, and the e2e suite passes | [react-compiler]; [compiler-at-meta]; [compiler-real-code]; [table-compiler]; [docs:compiler]; [next-16-3]; [next-16-4] |
| 20 | A9 | Fonts: set Inter to `preload: false` in the admin and the console, as the storefront already does | 1 · S | 3 preloads, about 129 KB → 2 preloads, about 81 KB | performance.md F-17; [next-font] |
| 21 | A10 | Trim the authenticated shell: mount the command menu, the notifications popover, the sheets host and the date tooling on first use | 2 · M | the lightest signed-in page is 391.8 KB, 194 KB of it the shell → ≤ 330 KB | §2.2; [ship-less-js]; `next analyze` [docs:cli] |
| 22 | B1 | A Persian subset of Vazirmatn: `next/font/local`, weight axis 400–900, plus a face for the rest of the Arabic script that is not preloaded (`unicode-range`) | 2 · M | preloaded font bytes 80.7 → 48.5 KB (the Arabic file 46.3 → 22.3 KB) | the subset was measured during the React research; [vazirmatn]; [next-font] |
| 23 | B2 | Trim the storefront's JS: lazy-load islands below the fold (carousels, sheets, the filter drawer); `content-visibility: auto` on the lower rails | 2 · M | bazaar first load 263–352 KB → the targets in §3.2 | §2.2; [ship-less-js]; [turbopack-chunking]; performance.md F-20 |
| 24 | B3 | Trim the RSC and HTML payloads: the largest serialized props, `srcSet` text, client islands that receive whole products | 2 · M | home HTML 803 KB raw and PDP 620 KB; navigation RSC 118–229 KB raw → ≤ 500 KB, ≤ 400 KB, ≤ 100 KB | §2.3; performance.md F-8 and §10.7 |
| 25 | B4 | Settle the listing reveal (performance.md §9.4): measure "first page without a query rendered in the shell" against "session seed fetched by the client" | 2 · M | warm desktop listing LCP about 370 ms, because of the 300 ms reveal batching → ≤ 150 ms | performance.md §9.4; [react-19-2] |
| 26 | C4 | Turbopack memory: account RSS per process, then run `turbopackMemoryEviction: 'full'` against `'auto'` for 2 h; lower the memory-guard threshold once RSS falls | 2 · M | 5,151 / 5,840 / 2,729 MB after the crawl → ≤ 3,000 / 3,500 / 2,000 | §2.1; [next-16-3-turbopack]; [turbopack-eviction] |
| 27 | C5 | Storefront dev loop. Profile first. Then compile dynamic imports lazily, and put `instantInsights.validationLevel` behind an env switch: `manual-warning` for daily dev, `warning` for the insights gate | 2 · M | cold `/` 21.5 s, warm 3.3 s, HMR 1.9 s → ≤ 6 s, ≤ 0.8 s, ≤ 0.5 s | §2.1; [docs:instant]; [docs:lazy-imports]; [next-16-4]; [local-dev] |
| 28 | C6 | The dev worker that runs `generateStaticParams` on every request (F3). Try `experimental.workerThreads` first. Failing that, drop the panels' locale `generateStaticParams`. Failing that, patch Next or file an upstream issue | 2 · M | admin `generate-params` p50 287 ms → ≤ 50 ms | F3; [source] |
| 29 | C7 | TypeScript 7 for the `typecheck` scripts; keep TypeScript 6 where a tool needs its API | 2 · S | typecheck 29.3 / 17.5 / 23.2 s (admin / api / web) → ≤ 5 s | [ts7]; measured in the Node research |
| 30 | C8 | A WSL guidance doc for the owner | 2 · S | `autoMemoryReclaim=gradual`, 25 GB of page cache held; 27 worktrees using 60 GB | [wsl-config]; [local-dev]; [inside-turbopack]; [defender-perf] |
| 31 | D7 | A summary view of the admin product list, for the list, the picker, the command palette and the collection editor | 2 · M | 311 KB per 20 rows, 10 preload queries → ≤ 40 KB, ≤ 6 statements | F9 |
| 32 | D8 | `GET /admin/dashboard/summary`: a cached aggregate over the SQL that `reports/sales-stats` already uses | 2 · M | 94 KB, and wrong past 100 orders → ≤ 5 KB, and correct | F8 |
| 33 | D9 | Postgres observability: `pg_stat_statements`, `auto_explain` from 250 ms, `track_io_timing`, and a `statement_timeout` for `raayti_app` | 2 · S | `shared_preload_libraries` is empty → the console shows the top statements | [pg-stat-statements]; [auto-explain]; [pg-jit]; RUNBOOK |
| 34 | D10 | Console fleet aggregates: cache or roll up the media bytes per tenant; move the `billing_settings` upsert out of the read path | 1 · S | 351 ms of the console crawl's database time; 39 writes on reads → ≤ 30 ms; 0 writes | §2.5 |
| 35 | D11 | Node 26 LTS in every image (and CI, through C) | 2 · S | images run 24.14, CI 24.22, dev 26.3. On 26, `JSON.stringify` is 2.1× faster and `JSON.parse` 1.9× faster | [node-26]; [v8-json] |
| 36 | D12 | Fix the grouping of the OR in the customer search (a correctness bug) | 2 · S | any matching postcode returns every customer → a correct filter | `apps/api/app/controllers/admin/customers_controller.ts` |

### 4.3 P2

| # | ID | item | impact · effort | baseline → target | evidence |
|---|---|---|---|---|---|
| 37 | A11 | Inputs that don't block: `startTransition` for tabs and filters, `useDeferredValue` for client-side filtering, a nuqs `limitUrlUpdates` debounce on search boxes | 2 · M | A0's numbers | [optimize-inp]; [nuqs-options]; bundled `interactive-apps.md` |
| 38 | A12 | Chunking tuned to whole sessions: `turbopackChunking` clusters per section, a low `firstPageLoadPriority`, `generateComponentChunks` | 2 · M | JS downloaded over a 10-navigation session (A0) → −20% | [turbopack-chunking]; [docs:chunking] |
| 39 | A13 | Field interaction latency for the dashboards: `web-vitals` attribution → BFF → API, as the storefront already does | 2 · M | no field data → p75 INP per panel | [optimize-inp]; dependency approval in §9 |
| 40 | A14 | The console's shared chunks (241.6 KB, including one 87 KB chunk on every route) | 1 · S | → ≤ 220 KB | §2.2 |
| 41 | A15 | Virtualize the media grid once many pages are loaded (measure first) | 1 · M | an infinite list with no virtualizer → measured first | [tq-render]; the data grid already virtualizes |
| 42 | B5 | Images: set `images.minimumCacheTTL` (it is not set today); trial AVIF, which costs CPU on a cache miss and doubles the cache | 1 · S | – | [docs:image]; [sharp-alloc] |
| 43 | B6 | Trial `experimental.inlineCss` for first visits on slow links | 1 · S | 400 KB of raw CSS across three sheets | [docs:inlineCss] |
| 44 | B7 | Chunking for landing pages: `priorityRoutes` for home, PDP and category | 1 · M | – | [turbopack-chunking] |
| 45 | C9 | Seed each new worktree's Turbopack cache from the main checkout (`turbopackSeedCacheFromWorktree`), once C3 has shrunk the cache | 1 · S | agent worktrees compile cold | [source] `lib/turbopack-cache-seed.js` |
| 46 | C10 | Experiment with source maps (`--disable-source-maps`, `turbopackSourceMaps`), offered only as an opt-in env | 1 · S | – | [turbopack-api]; [node-cli] |
| 47 | C11 | A lint boundary for the panels' heavy libraries (recharts, tiptap), like `raayti/composer-lazy-boundary` | 1 · S | – | keeps A4 and A5 from regressing |
| 48 | C14 | Package barrels and exports. `@raayti/shared` and `@raayti/panel-kit` ship raw TypeScript through `transpilePackages` and declare no `sideEffects`, and the 43-export panel-kit root barrel is imported by 28 admin and 25 console files. Unused exports are removed only in builds (`turbopackRemoveUnusedExports` is off in dev), so a barrel import may compile the whole kit. Measure the modules compiled per route first; then try `sideEffects` declarations and subpath imports | 2 · S | not measured → fewer modules per route, and a shorter cold compile | [turbopack-api] (the dev/build options table); bundled `02-guides/package-bundling.md` |
| 49 | D13 | Replace count polling with Transmit pushes. Don't pass `max-age` through the BFF without care (§5.5) | 2 · M | polls every 15 / 15 / 30 / 120 s, about 10 requests per idle tab per minute → about 0 | API research #8 |
| 50 | D14 | Indexes, chosen from `EXPLAIN` on a bulk-seeded copy: tenant-first composite indexes for list and count queries, indexes on unindexed foreign keys, trigram indexes or Meilisearch for admin search | 2 · M | `orders` has only single-column indexes; `region_translations` 906,977 sequential scans | [rls-perf]; API research #11 |
| 51 | D15 | Fewer round trips: facet counts in one CTE, notifications in one query, keyset pagination or estimated totals for very large lists | 1 · M | facets: 6 sequential scans; notifications: 3 queries | [pg-queries] |
| 52 | D16 | Stream BFF request bodies (`duplex: "half"`) instead of buffering up to 25 MB | 1 · S | uploads are held in Next's memory | API research #13 |
| 53 | D17 | A lazy tenant transaction for admin GETs answered from the cache (after D2) | 1 · M | `BEGIN`/`COMMIT` even on cache hits | the `LAZY_TENANT_PATHS` precedent |
| 54 | D18 | Container memory limits; benchmark `--max-semi-space-size` 16 / 32 / 64 under load | 1 · M | no `mem_limit`; V8's default young generation | [node-cli]; [node-semi-space]; [node-containers]; [node-memory] |

### 4.4 P3

| # | ID | item | impact · effort | baseline → target | evidence |
|---|---|---|---|---|---|
| 55 | A16 | Spike: Cache Components and Partial Prefetching for one admin section. Next 17 makes both the default | 2 · L | – | [next-16-4]; [v0-nav]; [docs:partial] |
| 56 | A17 | Per-row menus and tooltips: mount them on first pointer or focus if they cost more than 10% of mounting 100 rows | 1 · S | – | [base-ui-releases] |
| 57 | A18 | Optimistic single mutations, read from `useMutation().variables` | 1 · S | – | [tq-optimistic] |
| 58 | B8 | Next 17 readiness: partial prefetching through the proxy rewrite (per-segment `prefetch = 'partial'`), keeping the `ShopLink` policy | 2 · M | – | [docs:partial]; [next-16-4] |
| 59 | B9 | View Transitions and `<Activity>`, for perceived speed | 1 · M | – | [react-19-3]; [react-19-2] |
| 60 | C12 | HMR for route handlers, which Server Fast Refresh does not cover | 1 · S | the admin BFF handler's first compile takes about 420 ms | [next-16-2-turbopack] |
| 61 | C13 | Skip the duplicate typecheck inside image builds; CI already typechecks | 1 · S | 15.6 / 11.9 / 5.8 s per build | owner decision O6 |
| 62 | D19 | The pool's `min` and idle timeout; API replicas against `max_connections` | 1 · S | `pool.min` is 0, so the pool reconnects after 30 s idle | [adonis-deploy] |
| 63 | D20 | Small logging and health-check costs: the pino worker transport, `node -e fetch` every 15 s | 1 · S | only if CPU profiles show them | [pino-async] |

### 4.5 Rejected or not applicable

| item | why |
|---|---|
| `ensureStatic = 'shell'` on the bazaar layout | It has no effect without Partial Prefetching, which the storefront turns off on purpose (bundled `ensureStatic.md`). `'navigation'` cannot coexist with the personal holes. The probes, `insights-crawl.mjs` and the lints already guard the cached shell (performance.md §12). Revisit with B8. |
| `turbopackPluginRuntimeStrategy: 'workerThreads'` | It falls back to child processes on Node 24.13.1 and later (nodejs/node#65100). `'forceWorkerThreads'` can abort the process. |
| `optimizePackageImports` | `lucide-react` and `recharts` are already optimized by default, and Turbopack analyzes imports anyway. |
| `NODE_COMPILE_CACHE` | No measurable gain when loading Next's server modules: about 240–320 ms either way. |
| Turning off `devMemoryThresholdRestart` | It is the safety net. C1 makes it fire at a sensible size. |
| Replacing the BFF route handler with a proxy rewrite | The BFF adds about 2 ms at p50 in a production build, and D3 removes the TLS hop. Letting the API validate the session cookie itself needs a security review (O9). |
| HTTP/2 or h2c from Caddy to Node | Next standalone and Adonis serve HTTP/1.1. Pooled keep-alive is enough. |
| Node cluster mode, Platformatic Watt, pointer compression | Compose replicas are preferred, and the storefront cache already works across replicas. The vendor benchmarks are mixed. Pointer compression caps each isolate at 4 GB and breaks NAN addons. |
| Named prepared statements | node-postgres prepares only named queries, for little gain [pg-queries]. |
| Canvas chart libraries, TanStack Charts | Our series are small, and TanStack Charts' stability is not stated. Keep Recharts, lazy-loaded (A5). |
| Web workers | No CPU-heavy client work today. |
| `webpackMemoryOptimizations`, `useLightningcss`, `cssChunking: 'graph'` | Respectively: webpack-only; already the default under Turbopack; no measured CSS problem to solve. |
| Speculation Rules | `ShopLink` owns the storefront's prefetch policy. |
| Changing `cacheMaxMemorySize` | The storefront sizes its own L1 (`CACHE_L1_MB`). |

---

## 5. Workstreams

### 5.0 File ownership

**Rules:**
1. **One owner per file.** Each file has one owner for the round, and only that owner edits it. Two workstreams therefore never edit the same file, and any two can run at the same time.
2. **Needs cross workstreams as hand-offs.** A hand-off is an endpoint, a config key or a lint rule, and each section below lists its own. The receiving side starts only after the giving side's commit is merged into `perf/round-2`.
3. **Files are released when their owner isn't running.** A workstream may edit another's file only while that workstream is not running: either it has finished (its branch is merged) or it has not started yet. The commit says so. This is how A turns C11 into an error, and how A adds a `packages/shared` export, in wave 2.
4. **Generated and lock files have special rules.**
   - `pnpm-lock.yaml` is never hand-merged: rebase, then run `pnpm install`.
   - The generated code in `packages/sdk` is regenerated only by D (`pnpm --filter @raayti/sdk codegen`).

| path | owner |
|---|---|
| `apps/admin/**` and `apps/platform/**`, except the C and D rows below | A |
| `packages/panel-kit/src/**`; new helpers in `packages/shared/src/**` | A |
| `scripts/perf/runtime-panel.mjs`, `scripts/perf/budgets/{admin,platform}.json`, `docs/performance-round-2/a-dashboards.md` | A |
| `apps/web/**`, except the C and D rows below | B |
| `scripts/perf/runtime-web.mjs`, `scripts/perf/budgets/web.json`, `docs/performance-round-2/b-storefront.md` | B |
| `apps/{web,admin,platform}/next.config.ts`: the app's own keys (`staleTimes`, `reactCompiler`, `images`, chunking, `inlineCss`, …) | the app's owner: A for admin and platform, B for web |
| `apps/{web,admin,platform}/config/next-dev-loop.mjs` (new in step 0) | C |
| `packages/spin/**`, `turbo.json`, the root `package.json`, `pnpm-workspace.yaml`, `toolings/**`, `.oxlintrc.json`, `.github/workflows/check.yml`, the root `AGENTS.md` | C |
| `packages/*/package.json` and the packages' build configs | C |
| every other file under `scripts/perf/` (the harness core, `budgets.mjs`, the edge emulator, the lock) | C |
| `docs/dev-machine-wsl.md` (new), `docs/performance-round-2/c-dev-loop.md` | C |
| `apps/api/**`, `deploy/**`, `apps/*/Dockerfile`, `.github/workflows/images.yml` | D |
| `docs/api/reference/openapi/**`, `packages/sdk/**` (codegen) | D |
| The panels' server plumbing: `apps/admin/src/app/api/**`, `apps/admin/src/lib/{api,auth,auth-actions}.ts`, `apps/platform/src/app/api/**`, `apps/platform/src/lib/{api,auth,auth-actions}.ts` | D |
| `apps/{web,admin,platform}/config/next-serving.mjs` (new in step 0), `docs/performance-round-2/d-api-edge.md` | D |
| This plan (`docs/performance-round-2.md`) | integration only. Workstreams write their results in their own files. |

### 5.1 Step 0 (C0): the seam

One agent does this serially on `perf/round-2` before any workstream starts. It takes about half a day and changes no behaviour.

1. **The config seam.** Each `next.config.ts` merges three parts:
   - the app's own keys (owned by A or B);
   - `config/next-dev-loop.mjs` (owned by C);
   - `config/next-serving.mjs` (owned by D).

   **How the parts merge.** Both fragments start empty. A small plain-ESM deep-merge helper, with unit tests, combines the parts. Nested objects such as `experimental` merge, and the helper throws when two parts set the same leaf key, so ownership is enforced when the config loads. The helper is either exported from `@raayti/shared` or kept as one copy per app, whichever Node's config loader handles.

   **No behaviour change.** Prove it two ways: `route-bundle-stats.json` must come out identical, and `next dev` must print the same ready line.
2. **Bundle budgets in CI** (§7.1). Add `scripts/perf/budgets.mjs` and `scripts/perf/budgets/{admin,platform,web}.json`. Set each limit to the route's size × 1.03, measured from a fresh build, and add a step to the `build` job.
3. **A lock for timing runs.** The harness's timing steps (build, dev loop, runtime) take a lock file that the whole machine shares. Two agents then never time things at once and add noise to each other's numbers. Correctness gates don't take the lock.
4. **An edge emulator.** Add `scripts/perf/edge-proxy.mjs`, built only on Node built-ins. It is a reverse proxy that compresses the way Caddy does: zstd when the browser accepts it, otherwise gzip, flushing as chunks arrive. The runtime scripts put it in front of `next start`, so the lab numbers stay real once D4 turns Next's compression off.
5. **Results files.** Create `docs/performance-round-2/`, with one stub file per workstream.
6. **A green lint on this branch.** `pnpm lint` fails here today. The harness names the machine's existing CI and spin containers by their old-brand names (`scripts/perf/README.md` line 22, `scripts/perf/stack.mjs` lines 15–16, 46, 48–49 and 288), and `lint:brand` flags them. Mark those lines with the `rebrand-raayti:keep` pragma.

### 5.2 Workstream A: dashboard runtime and bundles (admin and console)

**Goal.** The admin and the console feel instant for people who use them all day, at a desk or on a phone. SEO doesn't matter for these apps, so navigation can be built for reuse and prefetching.

**Branch and timing.**
- Branch: `perf/r2-dashboards`.
- Runs in wave 2: A3 needs D6, D7 and D8.
- Estimate: about 8–10 days.

**Order:** A0 → A1 → A2 → A3 → A9 → A4 → A5 → A6 → A7 → A10 → A8 → A11 → A12 → A14 → A13 → A15 → then the spikes A16–A18.

**How each item is done:**
- **A0: measurement.** Extend `runtime-panel.mjs` with:
  - four interaction-latency probes, measured with Event Timing (the harness injects `web-vitals` the way `runtime-web.mjs` does): select-all on products, a tab switch on orders, typing 6 characters into the product search, opening the quick-edit sheet;
  - a throttled profile (150 ms RTT, 1.6 Mbps, 4× CPU) for hard load → first row and for navigation;
  - the JS downloaded over a session of 10 navigations.

  Record the baseline before A1.
- **A1: loading boundaries and router reuse.**
  - Add `loading.tsx` under `(authenticated)`, one per section, each matching the page's final geometry:
    - list pages: `FillPage`, then the header, the toolbar and a table skeleton;
    - documents: the header and cards.

    Use the skeleton tokens. Do the same in the console.
  - Set `experimental.staleTimes: { dynamic: 300, static: 300 }` in both configs. 300 matches the storefront and the 5-minute query `staleTime`.
  - Show `useLinkStatus` pending state on the active nav item.
  - Check two things:
    - the one `router.refresh()` in the admin, because in 16.4 it empties the whole client router cache;
    - that a 401 from the BFF still lands on `/login` when the page came from the router cache. The BFF clears the cookie; the client must redirect.
- **A2: query defaults.** In `QueryProvider.tsx`:
  - Make the default `refetchOnMount: true`, and keep `"always"` only for the persisted root: `setQueryDefaults(["dashboard"], { refetchOnMount: "always" })`.
  - Start the date and money providers from the server config the layout already fetched (`initialData` + `initialDataUpdatedAt`).
  - Set a `staleTime` per query family: lists 30 s, counts 15 s, settings and reference data 10 min, analytics 2 min.

  Note that StrictMode double-mounts in dev, so today every chrome fetch happens twice there.
- **A3: switch to D's leaner reads** (after D6, D7 and D8 are merged).
  - Reviews: drop the 500-row lookup and use `reviews/counts`.
  - Dashboard: read the KPIs from the summary endpoint.
  - The picker, the command palette and the collection editor use the product summary view.
  - Delete `useActiveProductsCount`.
  - If D13 has landed, also replace the polls in `lib/queries/{orders,customers,messages}.ts` with its pushes.
- **A4: the rich-text field.** Load `RichTextEditor` with `next/dynamic` (`ssr: false`) behind a skeleton the same size as the field. Mount it on first focus, or when the field scrolls into view.
- **A5: charts.** Use the pattern the dashboard already uses in `DashboardClient.tsx` (`dynamic`, `ssr: false`, a fixed-size skeleton). Turn off `isAnimationActive` for series that refresh often, and use `dataKey` accessors defined at module level.
- **A6: messages.**
  - Port the storefront's namespace picking (`apps/web/src/lib/i18n/pick-messages.ts`, `client-namespaces.ts`) into a shared helper in `packages/shared`, without touching `apps/web` (B owns it, and B may switch to the shared helper later).
  - Give each section only its own namespaces.
  - Keep a test that fails when a client component uses a namespace that is not shipped. Missing messages render as raw keys.
- **A7: data before paint.**
  - **Prefetch on intent.** On the sidebar and command-menu links, an 80 ms pointer dwell, focus or touch calls `queryClient.prefetchQuery` with the destination's default list options and its `staleTime`.
  - **Server-render the first page.** Products, orders and customers fetch their first page in the server component and hand it over through `HydrationBoundary`, using the internal API URL (D3).
- **A8: React Compiler.**
  - Set `reactCompiler: true` with `experimental.turbopackRustReactCompiler: true`. The compiler ships inside Next, so this adds no dependency.
  - Measure the four interactions, dev HMR and RSS, and build time.
  - Follow TanStack Table v9's compiler guidance: cells read table state through `Subscribe`.
  - Run the admin e2e suite.
  - If a hot path misbehaves, fall back to `compilationMode: 'annotation'` there.
- **A9: fonts.** Set Inter to `preload: false` in both root layouts. Switch to B1's subset files once they exist.
- **A10: shell.** Take a `next analyze` snapshot before and after. The candidates are the command menu, the notifications popover, the sheets host, the Jalali date tooling and the IndexedDB persister (only the dashboard root is persisted).

**Exit criteria:**
- The admin and platform rows of §3.2 are at target, or each miss is explained.
- The §3.4 targets are met on `next start`, and the throttled numbers are recorded.
- The admin e2e and unit tests pass, and lint, typecheck and the budgets are green.

**Guardrails:**
- Settle-then-persist semantics.
- `OverlayTarget` for overlays.
- Lists never shift: `useListQuery`, `useStableHeight`, `CountTabs`.
- One primary action per view.
- Base UI for interactive pieces; a menu that mounts lazily is still Base UI.
- Semantic tokens.
- UI checks in Persian only.

**Hand-offs:**
- A needs from D: D6, D7 and D8 (for A3), D3 (for A7), and D13 if it lands.
- C lands C11 in wave 1 as a warning, covering recharts and tiptap. A switches it to an error once A4 and A5 have landed.

### 5.3 Workstream B: storefront runtime and bundles

**Goal.** Faster first visits on Iranian 4G and good Core Web Vitals, without losing anything round 1 gained.

**Branch and timing.**
- Branch: `perf/r2-storefront`.
- Runs in wave 2.
- Estimate: about 6–8 days.

**Order:** B0 → check D4's effect (home HTML on the wire, through the edge emulator) → B1 → B2 → B3 → B4 → B5 → B6 → B7 → then the spikes B8 and B9.

**How each item is done:**
- **B0: hydration INP.** Settle on one method, used by both `perf-measure.mjs` and `runtime-web.mjs`:
  - a tap during hydration at 4× CPU;
  - LoAF attribution of the scripts that block it;
  - a Chrome trace kept with each run.

  Compare it with the field p75 once a shop has real traffic.
- **B1: the font subset.**
  - Build the subset with fonttools `pyftsubset`. It is a local tool: put the command and the source font's version in a script in `apps/web/scripts/`.
  - Keep the 400–900 weight axis and every layout feature.
  - Load it with `next/font/local` and `display: swap`.
  - Add a full Vazirmatn face for the rest of the Arabic block, not preloaded (`unicode-range`), so Arabic or Urdu names never fall back to another font.
  - Check the CLS of the font swap.
  - Check the OFL's reserved-name clause before shipping a renamed subset.
- **B2: JS.** Run `next analyze` per route.
  - Load the islands below the fold with dynamic imports, each behind a fallback of the same size.
  - Never move the buy box, the header or the LCP image out of the first load.
  - Put `content-visibility: auto` and `contain-intrinsic-size` on the lower rails and the footer.
- **B3: payloads.** Find the largest props in the RSC flight payload. Product cards that receive whole products, and the `srcSet` text, are the first suspects. Cut whatever the client doesn't render.
- **B4: listing reveal.** Measure both options from performance.md §9.4 on throttled mobile, then choose with the owner (O4).

**Exit criteria:**
- The web rows of §3.2 are at target, or each miss is explained.
- The §3.3 lab targets are met, or each miss is explained.

**Guardrails.** These protect round 1's work and must not regress:
- **Probes:**
  - `cache-probe.mjs` 31/31;
  - `shell-probe.mjs` 16/16;
  - `insights-crawl.mjs` with 0 insights, run with `validationLevel: 'warning'`;
  - `composer-bundle-check.mjs`;
  - `pages-probe.mjs`;
  - `native-feel.mjs` on every surface touched.
- **Numbers:** 0 API calls per warm guest view; TTFB on a cache hit ≤ 15 ms.
- **Config and policy:** `partialPrefetching: false`, unless B8 proves the alternative; the `ShopLink` prefetch policy.
- **Lints:** `no-render-clock`, `personal-read-in-hole`, `bazaar-shop-link`, `composer-lazy-boundary`.
- **Look and templates:** light only, semantic tokens, logical utilities, and the per-template UI rules.

**Hand-offs:**
- B needs from D: D4, for the HTML weight on the wire.
- B needs from C: C5's env switch. The insights gate stays at `warning`.
- B gives A: the subset font files (A9).

### 5.4 Workstream C: dev loop and build

**Goal.** Dev servers that start fast, compile fast, restart warm and stay within their memory for a working day. Faster builds and typechecks. A machine the owner can trust.

**Branch and timing.**
- Branch: `perf/r2-dev-loop`.
- Runs in wave 1, after step 0.
- Estimate: about 5–7 days.

**Order:** C0 → C1 → C3 → C2 → C4 → C6 → C5 → C14 → C7 → C8 → C9 → C10 → C11 → C12 and C13.

**How each item is done:**
- **C1: heap cap.** `packages/spin/src/core/servers.ts` passes `NODE_OPTIONS=--max-old-space-size=4096` to each `next dev`. Revisit the memory guard's threshold after C4.
- **C2: warm restarts.** Find the root cause before fixing anything:
  - Compare three ways of stopping: a graceful stop, `SIGTERM`, and the memory guard's restart.
  - Check whether a file rewritten at start (next-intl types, env files, `next-env.d.ts`) invalidates the cache.
  - Trace with `--internal-trace`.
  - Cache size is not the cause: the baseline started from an empty `.next/dev`.
  - Compare with the storefront, which does restart warm.

  Prove that the memory guard's restart path ends up warm.
- **C3: cache size.** Delete `.next/dev/cache/turbopack` once per app; the WSL doc will describe this. Then set `experimental.turbopackGc: true` in the dev fragment. GC needs the filesystem cache, which is on by default.
- **C4: memory.**
  - Account RSS per process during the crawl: router, render server, PostCSS children, workers.
  - Run `'full'` against `'auto'` for 2 h of scripted browsing.
  - Keep `'full'` only if p50 page time grows by 10% or less.
- **C5: storefront dev.**
  - Profile `/`, cold and warm, with `--internal-trace` and `--experimental-cpu-prof`.
  - Try `turbopackLazyDynamicImports` and `turbopackLazyDynamicImportsSSR`.
  - Read `instantInsights.validationLevel` from an env var. Default it to `manual-warning` only if validation proves to be the cost; `insights-crawl.mjs` and B's gate always run with `warning`.
  - Measure RSS with `devValidationWorker` on and off.
- **C14: barrels and package exports.**
  - Count the modules compiled per route (`--internal-trace`) for a list page in each panel.
  - Then try two changes, measuring each: `sideEffects` declarations in `@raayti/shared` and `@raayti/panel-kit` (CSS files excepted), and subpath imports in place of the panel-kit root barrel. The import rewrites are A's files, so they wait until A is not running (§5.0 rule 3).
  - Keep the change only if cold compiles get faster, or the shell's first-load JS gets smaller.
  - If raw-TS transpilation shows up in the traces, consider shipping `@raayti/shared` pre-built, like `sdk`, `links` and `composer`.
- **C7: TypeScript 7.** Add an alias devDependency (owner approval); the `typecheck` scripts use TypeScript 7. Next's build-time typecheck keeps TypeScript 6 until C13 is decided.
- **C8: `docs/dev-machine-wsl.md`.** Cover:
  - `.wslconfig`: `autoMemoryReclaim=dropCache`, guidance for the memory cap, swap;
  - the repo stays on ext4, never under `/mnt/c`;
  - one dev server per app;
  - closing idle tabs: Turbopack keeps the graph of every open page live;
  - cleaning up old worktrees: `pnpm spin stop <slug> --purge --remove`, then `git worktree prune`;
  - wiping the Turbopack cache;
  - recording with `New-MpPerformanceRecording` before adding any Defender exclusion.
- **Node in CI.** When D11 lands, C sets CI's `NODE_VERSION` to the same Node 26 release (a D11 hand-off).

**Exit criteria:**
- The §3.1 targets are met, or each miss is explained.
- The CI budget job is live.

**Guardrails:**
- The spin contract: ports, compose projects, env generation, `doctor` exit codes.
- The spin vitest suite.
- The CI check that the spin panel bundles React.
- Turbopack's root stays pinned.
- Dev-only flags never change production output. The dev fragment returns `{}` under `next build` unless a flag is meant for builds; prove it with identical route stats.
- The insights gate still reports insights.

**Hand-offs:**
- C gives everyone: step 0.
- C gives D: the edge emulator.
- C gives A: C11, landed as a warning.
- C needs from D: D11, before bumping Node in CI.

### 5.5 Workstream D: API and edge latency

**Goal.** Every API call is fast, and correct when many arrive at once. The edge compresses each response once and keeps its connections healthy. The dashboards get lean reads.

**Branch and timing.**
- Branch: `perf/r2-api-edge`.
- Runs in wave 1.
- Estimate: about 8–10 days.

**Order:** D0 → D1 → D2 → D12 → D3 → D5 → D4 → D6 → D8 → D7 → D10 → D9 → D11 → D13 → D14 → D15 → D16 → D17 → D18 → then D19 and D20.

**How each item is done:**
- **D0: measurement.** Add:
  - Japa helpers that count SQL statements per request and measure payload size;
  - a concurrency script in `apps/api/scripts/` that fires N authenticated GETs at the perf API;
  - the research's deadlock reproduction, as a regression test.
- **D1: the deadlock.** Either of two fixes:
  - subclass `DbAccessTokensProvider` so that `verify()` and the `last_used_at` write use the request transaction when one is open (the token table has no RLS);
  - or authenticate before the transaction opens.

  In tests, set `acquireConnectionTimeout` to a few seconds so a regression fails fast instead of after 60 s.
- **D2: the token write and cache.**
  - Write `last_used_at` at most once a minute per token.
  - Cache the verified token and its user in Bentocache L1 for 30–60 s, keyed by token id and hash.
  - Evict over the bus on logout, password change, revoke, owner removal and impersonation stop.
  - This needs a security review (O2).
- **D3: the internal URL.** `API_INTERNAL_URL` is server-only and defaults to `http://api:3333` in compose.
  - Used by: the admin and console BFFs, server components, the auth actions, impersonation, the Composer launch route and the Transmit proxy.
  - Browser code keeps `NEXT_PUBLIC_API_BASE_URL`.
  - Forward `X-Real-IP` from Caddy, and set the API's trusted proxies to the edge network.
- **D4: compression.**
  - Set `compress: false` in the serving fragment of all three apps.
  - Use Caddy 2.11.x in `deploy/caddy/Dockerfile` and `CADDY_IMAGE`. `encode zstd gzip` stays: 2.11 negotiates zstd and br first.
  - Verify with the edge emulator, then on staging after the merge (no new containers on the dev machine). Check three things: `content-encoding: zstd`, streamed shells still flush (TTFB unchanged), and SSE is untouched.
- **D5: keep-alive.** The rule: the proxy must give up on an idle socket before the server does.
  - Set Caddy's `transport http { keepalive 60s }` on every app upstream. The 2-minute default is longer than any Node timeout below.
  - Set `KEEP_ALIVE_TIMEOUT=75000` on the web, admin and platform containers. Next standalone reads it.
  - Set the Adonis HTTP server's `keepAliveTimeout` to 75 s and its `headersTimeout` to 76 s, where `bin/server.ts` creates the server.
  - Run a soak test with idle gaps of 5–90 s, and count 502s and resets in Caddy's JSON log.
- **D6: reviews.**
  - `/admin/reviews` embeds `{ id, name, slug, thumbnail }` for each review's product, with one preload.
  - `GET /admin/reviews/counts` returns one `count(*) FILTER (…)` per status.
  - Add named OpenAPI components, regenerate the SDK, and add Japa tests (401, 403, 200 with the spec assertion, and a statement budget).
- **D7: the product summary view.** Add `view=summary` to `GET /admin/products` (or a `fields` grammar that fits TableView). It returns one thumbnail URL, the name and slug per locale, price, stock status and SKU. The translations preload selects only those columns.
- **D8: the dashboard summary.** `GET /admin/dashboard/summary` runs over the same SQL as `reports/sales-stats`. It is cached under the reports tag and busted by order writes.
- **D9: observability.**
  - Add to the compose `postgres` command:
    - `shared_preload_libraries=pg_stat_statements,auto_explain`;
    - `auto_explain.log_min_duration=250ms`, with `log_analyze` and `log_timing = off`, or without analyze if the overhead shows;
    - `track_io_timing=on`.
  - Run `ALTER ROLE raayti_app SET statement_timeout = '15s'`.
  - Update the RUNBOOK. Restarting production Postgres is the owner's call (O3).
- **D13: push instead of polling.** Publish Transmit events when order, customer, message or review counts change; A swaps the polls for them. Don't forward the API's `cache-control: max-age` through the BFF blindly: a refetch triggered by invalidation after a mutation would then read the stale count from the browser cache.

**Exit criteria:**
- The §3.5 targets are met, or each miss is explained.
- The Japa budgets run in CI.

**Guardrails:**
- RLS fails closed, and the isolation specs pass.
- The cache contract: `bustAfterCommit`, and every cached endpoint is tested for miss, hit, bust and spec.
- The "never cache" list: orders, payments, cart, account, notes.
- Any new public tag is mapped in the storefront revalidation webhook.
- Every new endpoint has a Japa test with `assertAgainstApiSpec()`.
- `check:api-docs` and the SDK codegen check pass.
- Rate limiters are keyed correctly once `X-Real-IP` arrives.
- Audit and history writes stay no-ops when nothing changed.
- Revoking a token takes effect immediately.

**Hand-offs:**
- D gives A: the D6, D7 and D8 endpoints and SDK, the internal URL (D3), and the D13 events.
- D needs from C: the edge emulator (step 0) and the Node bump in CI.

---

## 6. Execution

### 6.1 Order and waves

| when | who runs | why |
|---|---|---|
| step 0 | C0 (one agent) | Everyone measures and merges through the seam, the CI budgets, the lock and the edge emulator. |
| wave 1 | C and D in parallel | The foundations. C frees memory before the heavier app work starts. D fixes a production correctness bug (D1) and builds the endpoints A consumes. |
| wave 2 | A and B in parallel | The app work, built on both. A consumes D's endpoints; B measures with D's compression in place. |
| close | integration | Merge into `perf/round-2`. Run `scripts/perf/run-all.mjs` as the round's "after". Add the before → after summary to this plan. |

If the owner wants the dashboard wins first, run A and D in parallel, then B and C. Ownership allows any pairing; the cost is that A switches to D's endpoints in a short follow-up.

### 6.2 Rules for every agent

**Git:**
- Use one worktree per workstream.
- Branch from `perf/round-2` after step 0.
- Merge the latest local `integration/dashboard` before starting, and again before the final gate.
- **Commits:**
  - Commit per backlog item, or per tight group of items.
  - Use Conventional Commits with package scopes: `web`, `admin`, `platform`, `api`, `spin`, `sdk`, `ui`, `panel-kit`, `lint`, `agents`. Changes under `deploy/` take the scope of the app they serve; repo-level docs and harness changes have no scope (`docs:` / `chore:`), as the history does.
  - The author is whatever `git config user.email` resolves to.
  - End each commit with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never push. Never touch `main` or `integration/dashboard`.

**The machine:**
- **Servers.** Run at most one dev or production server per agent, with `NODE_OPTIONS=--max-old-space-size=4096` unless you are measuring memory itself. Stop it when you're done.
- **Builds and tests.** Never build or run a test suite while your server runs. Run gate steps one at a time.
- **Timing runs** take the perf lock.
- **Databases.** Japa runs on `calibra-ci-pg` and `calibra-ci-redis` with your own database, which you drop afterwards. Runtime measurements use your own API on a `pg_dump` copy (`scripts/perf/stack.mjs up`). <!-- rebrand-raayti:keep — the names of the machine's existing CI containers -->
- **No new containers.**
- **The owner's spin is read-only.**

**Product rules:**
- UI checks in Persian only.
- Base UI for interactive pieces.
- Semantic tokens.
- No new dependency without approval (§9).
- Measure before and after every change (§8). A change that doesn't move its metric is reverted, not kept just in case.

### 6.3 Integration

The owner, or an integration agent, does three things:
1. Merge finished workstreams into `perf/round-2`, in wave order.
2. Re-run the full gate and the harness.
3. Merge into `integration/dashboard`.

### 6.4 Results files

Each workstream writes `docs/performance-round-2/<a-dashboards|b-storefront|c-dev-loop|d-api-edge>.md`, with one row per item. Each row records:
- the item ID and the commit;
- the change;
- before → after: the median, the number of runs, and the load average;
- the command that measured it;
- the decision: kept or reverted.

---

## 7. CI budget checks

Each check is cheap and deterministic: it checks sizes, counts and success, never timings.

### 7.1 Per-route JS budgets (C builds it in step 0; A and B ratchet the limits)

**What it reads.** `scripts/perf/budgets.mjs` uses only Node built-ins. It reads `apps/{admin,platform,web}/.next/diagnostics/route-bundle-stats.json` and the chunks under `.next/static`.

**What it computes.** Exactly what `scripts/perf/build.mjs` computes:
- for each route, gzip level 9 over the union of its first-load chunks;
- the set of chunks every route shares;
- the total raw CSS.

`/_not-found` and `/_global-error` are excluded.

**The budget files.** There is one file per app, so A and B never share one:

```json
{
  "shared": 204,
  "default": 450,
  "routes": { "/[locale]/products/[id]": 800, "/[locale]/analytics/orders": 657 },
  "css": 160,
  "forbiddenInFirstLoad": [{ "name": "tiptap", "marker": "ProseMirror" }]
}
```

**What fails the check:**
- a route above its limit; a route that is not listed uses `default`;
- the shared chunks above their limit;
- CSS above its limit;
- a forbidden marker inside any route's first-load chunks.

**Forbidden markers can't go blind.** Each marker must still appear somewhere in the app's chunks. A library that renames its marker string then fails loudly instead of passing silently.

**Tolerance.** The check allows 0.5% over a limit, to absorb zlib differences between Node versions. CI, dev and the images all run Node 26.3 since the integration.

**Raising a limit.** `--update` rewrites the limits to current size × 1.03. Use it only in a commit whose body says why a limit grew. The owner accepts every increase.

**Where it runs.** In the `build` job of `.github/workflows/check.yml`, right after `pnpm run build`:
- command: `node scripts/perf/budgets.mjs --check`;
- cost: a few seconds;
- output: a table of failing routes, also written to the step summary.

### 7.2 Static boundaries (lint, C11)

The panels may import `recharts` and `@tiptap/*` only from the modules designated as lazy, the same pattern as `raayti/composer-lazy-boundary`. The lint fails at the import, before a build runs.

### 7.3 API budgets (Japa, D0 and then each D item)

**SQL statements per request.** A helper counts the SQL statements one request runs. Each budgeted endpoint has a test that fails when its count grows. The starting budgets:
- the fixed cost of an authenticated GET, meaning the statements that run before the handler's own work: ≤ 3 after D2;
- `GET /admin/products?view=summary&limit=20`: ≤ 6;
- `GET /admin/reviews?limit=20` with product summaries: ≤ 5;
- `GET /admin/reviews/counts`: ≤ 4;
- `GET /admin/dashboard/summary`: ≤ 6 on a miss, ≤ 3 on a hit.

D sets each exact number when it builds the endpoint, and the number only goes down after that.

**Payload sizes.** Factory rows carry long descriptions, so a size test can catch a heavy field creeping back in:
- the product summary page of 20 rows: ≤ 40 KB;
- 20 reviews: ≤ 30 KB;
- the dashboard summary: ≤ 5 KB.

**Concurrency.** `pool.max × 2` concurrent authenticated GETs all return 200. The test connection's acquire timeout is a few seconds, so a regression fails fast.

**Where they run.** These tests run in the existing sharded Japa job, so they add only seconds.

### 7.4 Not in CI

Dev-loop, runtime-latency and Core Web Vitals lab numbers are too noisy and too slow for CI. They are local gates instead:
- each workstream records them in its results file;
- the owner can re-run `scripts/perf/run-all.mjs` at any time.

---

## 8. Measurement protocol

1. **Baseline.** Before changing code, merge `integration/dashboard`. Then run the relevant harness steps (`scripts/perf/run-all.mjs --apps … --steps …`, or the single scripts) into `<out>/before`.
2. **One change at a time.** Make one change, or one tight group, then measure again into `<out>/after-<id>`. Compare with `node scripts/perf/summarize.mjs --out <out>/after-<id> --compare <out>/before`.
3. **Noise.**
   - Time everything at least 3 times, and use the median.
   - Take the perf lock.
   - Note the load average and free memory (the harness records both).
   - Re-run an outlier rather than explaining it away.
4. **Data.** Shop `electro`, Persian routes, your own API on the database copy. Runtime scripts start with cold API caches unless they are given `--warm-api`.
5. **Record the result.** Add the row to the workstream's results file (§6.4). A change that doesn't move its metric is reverted.

---

## 9. Dependencies and owner decisions

**Dependencies.** This plan adds no dependency; the owner approves each one first. No bundle-analyzer package is needed: `next analyze` ships with Next 16.4.

| package or version | where | why | status |
|---|---|---|---|
| `web-vitals` (already in the catalog, 6.2.3) | `apps/admin`, `apps/platform` | Field interaction latency for the dashboards (A13); the storefront already uses it. | needs approval |
| `typescript7`, an alias of `typescript@7.0.2` | a devDependency (C7) | Typecheck is 6.6–10.3× faster, measured with 0 errors on admin, api and web. TypeScript 6 stays for Adonis assembler, typescript-eslint, the tsdown dts build and Next's plugin. | needs approval |
| `babel-plugin-react-compiler` | – | Not needed: Next 16.3+ has the Rust compiler built in. It is only a fallback if the Rust build misbehaves (A8). | not requested |
| `@next/playwright` | – | `instant()` navigation tests, which matter only once the panels use Cache Components (A16). | not requested |
| Caddy 2.11.x | `deploy/caddy/Dockerfile`, `CADDY_IMAGE` | Negotiates zstd/br first, streams SSE immediately under `encode`, and fixes GHSA-6365-7ppr-5r92 (D4). | version bump |
| Node 26 LTS | Dockerfiles, CI | JSON 2× faster; dev and production run the same Node (D11). | version bump |
| fonttools (`pyftsubset`) | a local tool | Builds the Persian subset (B1). The committed `.woff2` needs no runtime dependency. | none in the repo |

**Owner decisions:**

| # | decision | default if not answered |
|---|---|---|
| O1 | Wave order. | C and D in parallel, then A and B |
| O2 | Cache verified tokens for 30–60 s, evicted at once over the bus on logout or revoke. This is a security trade-off. | 30 s, after a security review |
| O3 | Restart production Postgres to load `pg_stat_statements` and `auto_explain` (a brief outage). | at the next maintenance window |
| O4 | The storefront's listing reveal option (B4). | decided with B's measurements |
| O5 | The fallback for the dev fork (F3, C6): a pnpm patch of Next, an upstream issue, or dropping the panels' locale `generateStaticParams`. | upstream issue plus the least invasive local fix that measures well |
| O6 | Skip the duplicate typecheck inside image builds (C13). | keep it |
| O7 | Approve the dependencies above. | not added |
| O8 | Where dashboard field vitals live: an API table like the storefront's, or logs only. | API table |
| O9 | Later, not this round: Cache Components and Partial Prefetching in the panels (A16), and letting the API validate the session cookie with a direct Caddy route. | spike only |

---

## 10. Sources

Dates are publication or last-updated dates. The bundled docs are the Next 16.4.6 copy under `node_modules/next/dist/docs/01-app/`; they match the installed version exactly.

**Next.js and Turbopack:**
- [Next.js 16.4][next-16-4] (2026-10-06): disk cache GC, lazy dynamic imports, lazy server HMR, `ensureStatic`, `navigation()`.
- [Next.js 16.3][next-16-3] (2026-08-03): the Rust React Compiler, Node streams.
- [Turbopack in 16.3][next-16-3-turbopack] (2026-06-29): memory eviction; the vercel.com dashboard dropped from 21.5 GB to 2 GB.
- [Next.js 16.2][next-16-2] and [Turbopack in 16.2][next-16-2-turbopack] (2026-03-18): Server Fast Refresh, faster RSC deserialization.
- [How Turbopack chunks your JavaScript][turbopack-chunking] (2026-09-03).
- [Ship less JavaScript][ship-less-js] (2026-10-28): eagerly loaded editors and dialogs cost 40–650 KB per page.
- [v0 navigation with 16.4][v0-nav] (2026-10-16); [Making v0 navigations instant][v0-instant] (2026-08-06).
- [App-like experiences with 16.3][app-like] (2026-08-18).
- [Inside Turbopack][inside-turbopack] (2026-01-20).
- Docs:
  - [local development][local-dev] (2026-09-02);
  - [memory usage][memory-usage] (2026-04-28);
  - [`turbopackGc`][turbopack-gc] (2026-10-06);
  - [`turbopackMemoryEviction`][turbopack-eviction] (2026-07-07);
  - [Turbopack API][turbopack-api] (2026-11-06);
  - [`compress`][next-compress];
  - [`next/font`][next-font] (2026-11-18).
- Bundled docs:
  - docs:prefetching: `02-guides/prefetching.md`
  - docs:staleTimes: `staleTimes.md`
  - docs:bff: `02-guides/backend-for-frontend.md`
  - docs:instant: `route-segment-config/instant.md`
  - `route-segment-config/ensureStatic.md`
  - docs:compiler: `reactCompiler.md`, `turbopackRustReactCompiler.md`
  - docs:lazy-imports: `turbopackLazyDynamicImports.md`, `turbopackLazyDynamicImportsSSR.md`
  - docs:chunking: `turbopackChunking.md`
  - docs:inlineCss: `inlineCss.md`
  - docs:image: `components/image.md`
  - docs:partial: `partialPrefetching.md`
  - docs:cli: `cli/next.md` (`next analyze`, `--internal-trace`, `--experimental-cpu-prof`, `KEEP_ALIVE_TIMEOUT`)
  - `turbopackPluginRuntimeStrategy.md`
  - `02-guides/interactive-apps.md`
  - `02-guides/package-bundling.md`
- `[source]`, in Next 16.4.6 `dist`:
  - `server/dev/next-dev-server.js` (the worker per request);
  - `cli/next-dev.js` (the default heap size);
  - `esm/server/lib/start-server.js` (`devMemoryThresholdRestart`);
  - `build/utils.js` (`KEEP_ALIVE_TIMEOUT`);
  - `lib/turbopack-cache-seed.js`;
  - `server/dev/hot-reloader-turbopack.js`.

**React and the client:**
- [React Compiler 1.0][react-compiler] (2025-10-07); [React 19.2][react-19-2] (2025-10-01); [React 19.3][react-19-3] (2026-09-09).
- [React Compiler at Meta and Wakelet][compiler-at-meta] (InfoQ, 2025-12); [How the React Compiler performs on real code][compiler-real-code] (2024).
- [TanStack Table v9 and the React Compiler][table-compiler].
- TanStack Query: [prefetching][tq-prefetch], [render optimizations][tq-render], [advanced SSR][tq-ssr], [optimistic updates][tq-optimistic].
- [Optimize INP][optimize-inp] (2025-09-02); [Web Vitals thresholds][vitals]; [`scheduler.yield`][scheduler-yield].
- [Recharts performance][recharts-perf]; [nuqs options][nuqs-options]; [Vazirmatn][vazirmatn].
- Base UI release notes 1.5–1.9 (cited as base-ui-releases), bundled in `@base-ui/react@1.9.0/docs/react/overview/releases/`. Version 1.5 made closed popups up to 50% faster to mount.

**Node.js and the runtime:**
- [Node 26.0.0][node-26] (2026-05-05); [CLI options][node-cli] (v26.14); [Understanding and tuning memory][node-memory].
- [V8's fast `JSON.stringify`][v8-json] (2025-08-04).
- [undici `Client`][undici-client]; [young-generation benchmarks, nodejs/node#42511][node-semi-space]; [Node.js memory in containers][node-containers] (Red Hat, 2025-10-10).
- [TypeScript 7.0][ts7] (2026-07-08).
- [WSL configuration][wsl-config] (2026-10-16); [Defender performance troubleshooting][defender-perf].
- [pino asynchronous logging][pino-async].

**Edge:**
- Caddy [`reverse_proxy`][caddy-rp], [`encode`][caddy-encode] and [releases][caddy-releases]: 2.11.4 prefers zstd/br; 2.11.7 streams SSE under `encode` and fixes GHSA-6365-7ppr-5r92.
- [sharp's memory allocator on Linux][sharp-alloc].

**API and database:**
- [Adonis access tokens][adonis-tokens]; [Adonis deployment][adonis-deploy].
- Throttling `last_used` writes: [Jira][last-used-jira], [GitLab][last-used-gitlab].
- [Knex pool exhaustion inside transactions][knex-pool].
- [RLS performance][rls-perf]; [JIT][pg-jit]; [`pg_stat_statements`][pg-stat-statements]; [`auto_explain`][auto-explain]; [node-postgres queries][pg-queries].

[next-16-4]: https://nextjs.org/blog/next-16-4
[next-16-3]: https://nextjs.org/blog/next-16-3
[next-16-3-turbopack]: https://nextjs.org/blog/next-16-3-turbopack
[next-16-2]: https://nextjs.org/blog/next-16-2
[next-16-2-turbopack]: https://nextjs.org/blog/next-16-2-turbopack
[turbopack-chunking]: https://nextjs.org/blog/turbopack-chunking
[ship-less-js]: https://nextjs.org/blog/ship-less-javascript-with-ai
[v0-nav]: https://nextjs.org/blog/improving-navigation-experience-in-v0-with-nextjs-16-4
[v0-instant]: https://nextjs.org/blog/making-v0-navigations-instant
[app-like]: https://nextjs.org/blog/building-app-like-experiences-with-nextjs-16-3
[inside-turbopack]: https://nextjs.org/blog/turbopack-incremental-computation
[local-dev]: https://nextjs.org/docs/app/guides/local-development
[memory-usage]: https://nextjs.org/docs/app/guides/memory-usage
[turbopack-gc]: https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackGc
[turbopack-eviction]: https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackMemoryEviction
[turbopack-api]: https://nextjs.org/docs/app/api-reference/turbopack
[next-compress]: https://nextjs.org/docs/app/api-reference/config/next-config-js/compress
[next-font]: https://nextjs.org/docs/app/api-reference/components/font
[react-compiler]: https://react.dev/blog/2025/10/07/react-compiler-1
[react-19-2]: https://react.dev/blog/2025/10/01/react-19-2
[react-19-3]: https://react.dev/blog/2026/09/09/react-19-3
[compiler-at-meta]: https://www.infoq.com/news/2025/12/react-compiler-meta
[compiler-real-code]: https://calendar.perfplanet.com/2024/how-does-the-react-compiler-perform-on-real-code/
[table-compiler]: https://tanstack.com/table/latest/docs/framework/react/guide/react-compiler
[tq-prefetch]: https://tanstack.com/query/latest/docs/framework/react/guides/prefetching
[tq-render]: https://tanstack.com/query/latest/docs/framework/react/guides/render-optimizations
[tq-ssr]: https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr
[tq-optimistic]: https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates
[optimize-inp]: https://web.dev/articles/optimize-inp
[vitals]: https://web.dev/articles/vitals
[scheduler-yield]: https://developer.chrome.com/blog/use-scheduler-yield
[recharts-perf]: https://recharts.github.io/guide/performance
[nuqs-options]: https://nuqs.dev/docs/options
[vazirmatn]: https://github.com/rastikerdar/vazirmatn
[node-26]: https://nodejs.org/en/blog/release/v26.0.0
[node-cli]: https://nodejs.org/api/cli.html
[node-memory]: https://nodejs.org/en/learn/diagnostics/memory/understanding-and-tuning-memory
[v8-json]: https://v8.dev/blog/json-stringify
[undici-client]: https://github.com/nodejs/undici/blob/main/docs/docs/api/Client.md
[node-semi-space]: https://github.com/nodejs/node/issues/42511
[node-containers]: https://developers.redhat.com/articles/2025/10/10/nodejs-20-memory-management-containers
[ts7]: https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
[wsl-config]: https://learn.microsoft.com/windows/wsl/wsl-config
[defender-perf]: https://learn.microsoft.com/defender-endpoint/troubleshoot-performance-issues
[pino-async]: https://github.com/pinojs/pino/blob/main/docs/asynchronous.md
[caddy-rp]: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy
[caddy-encode]: https://caddyserver.com/docs/caddyfile/directives/encode
[caddy-releases]: https://github.com/caddyserver/caddy/releases
[sharp-alloc]: https://sharp.pixelplumbing.com/install#linux-memory-allocator
[adonis-tokens]: https://docs.adonisjs.com/guides/auth/access-tokens-guard
[adonis-deploy]: https://docs.adonisjs.com/deployment
[last-used-jira]: https://jira.atlassian.com/browse/BSERV-13568
[last-used-gitlab]: https://gitlab.com/gitlab-org/gitlab/-/issues/410168
[knex-pool]: https://strapi.io/blog/strapi-knex-timeout-acquiring-connection-pool-full
[rls-perf]: https://supabase.com/docs/guides/database/postgres/row-level-security-performance
[pg-jit]: https://www.postgresql.org/docs/17/jit-decision.html
[pg-stat-statements]: https://www.postgresql.org/docs/17/pgstatstatements.html
[auto-explain]: https://www.postgresql.org/docs/17/auto-explain.html
[pg-queries]: https://node-postgres.com/features/queries
