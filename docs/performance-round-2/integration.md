# Performance round 2: integration results

Branch `perf/round-2`. It merges `integration/dashboard` (`0ed38c33`), then workstreams A (`perf/r2-a`), C (`perf/r2-c`), B (`perf/r2-b`) and D (`perf/r2-d`), each with `--no-ff`. Plan: [`../performance-round-2.md`](../performance-round-2.md) §6.3. Per-item results are in the four workstream files next to this one.

## How it was measured

- **Same machine, same harness.** `scripts/perf/run-all.mjs` ran on the owner's WSL2 box (8 CPUs, Node 26.3.0, load average 1.2–3.1), against this checkout's own API on a `pg_dump` copy of the spin database (`raayti_perf_integ`), shop `electro`, Persian routes. The copy was migrated to this branch's schema, including D10's `media` index.
- **The before** is the round's baseline: `92bba8f5`, measured the same morning. Raw files: `…/scratchpad/perf2/baseline/`. The after: `…/scratchpad/perf2/after/` (`summary.md` has every number with its before).
- **One difference in the harness.** The baseline ran `next start` with nothing in front of it. Since step 0, the runtime scripts put the edge emulator in front (D4 moved compression to the edge). That hop adds about 1–3 ms to every local request: TTFB on a cache hit, the BFF overhead column and the unthrottled crawls. Measured without it (`--no-edge`), the admin's BFF overhead is 1.7–2.6 ms p50, the same as the baseline's 2.0–2.5 ms.
- **Interleaved A/Bs** settle the questions a single before/after can't. Two builds swap in turns on one `next start`: `integration/dashboard` at `0ed38c33` (base) against this branch (after). Raw files: `…/scratchpad/perf2/integ/ab*`.

## Fixed during integration

| change | commit | before → after | decision |
|---|---|---|---|
| Hashed build assets get `zstd best` / `gzip 6` at the edge | `44d66891` | D4 moved compression to Caddy, and Caddy's default zstd level made static JavaScript 5.6% larger than Next's own gzip. Storefront chunks through a real Caddy 2.11.9: 1,578 KB default → 1,471 KB `best` (Next's gzip was 1,494). JavaScript on the wire per phone page −14 to −19 KB. Phone LCP, same build: home 1,636 → 1,580, `/products` 1,244 → 1,236, product page 1,260 → 1,192, `/deals` 1,264 → 1,192, `/cart` 1,632 → 1,596 ms. Cost: about 20 ms of CPU per 450 KB chunk, once per visitor (the files are cached for a year); HTML, RSC and JSON keep the cheap default level | kept |
| The admin's `/settings`, `/shipping`, `/tax`, `/branding` and `/banners` redirect in the routing layer | `14eb72a1` | Under A1's store-config loading boundary, a page-level `redirect()` streamed the skeleton first and redirected in the browser. Hard load (crawl A/B, 2 × 2): `/settings` 200 → 325 → 214 ms, `/shipping` 175 → 306 → 209, `/branding` 157 → 254 → 169 (base → merged → fixed). Hard and client redirects both answer 307 to the right page | kept |
| CI budgets | `e3b0d9c9`, `c02daebf`, `ad828886` | see below | kept |
| CI on Node 26.3 | `8be51449` | D11 moved every image to 26.3; CI now runs the same Node, so the budget check's zlib output matches dev | kept |
| Harness | `da63a322`, `47f9cfa7`, earlier | the summary shows B0's hydration INP and HTML on the wire; the admin navigation loop clicks the sidebar's real settings link | kept |

**Checked and not a regression:**
- **Admin first click after the dashboard.** In the A/B without a crawl first, the first click to `/orders` settled 255 → 495 ms. A trace with 2.5 s of idle time before the click shows rows at 220–225 ms (after) against 212–251 ms (base), with the skeleton painted at 65 ms instead of nothing until 142–175 ms. The harness clicks 300 ms after the dashboard settles, while the dashboard's deferred chunks (command palette, charts) still load.
- **Admin throttled lists.** A's own A/B suggested they got slower. The 3 × 2 A/B here says otherwise: `/products` first row 2,583 → 2,578, `/orders` 2,729 → 2,513, `/customers` 2,480 → 2,144 ms.
- **Console hard loads.** Against the baseline, the console's lists look 10–40 ms slower to the first row. The 3 × 2 A/B against `integration/dashboard` shows no difference: `/tenants` 249 → 243, `/billing` 215 → 212, `/plans` 207 → 208 ms. The gap to the baseline is the edge hop.
- **Dev: admin `/dashboard` warm load 418 → 998 ms.** The cold load now finishes before the BFF route handlers compile, so their first compile (about 450 ms) lands in the warm load. The other five routes' warm loads didn't change (382–417 ms).
- **Production build wall time** (admin 25.6 → 31.3 s). The same commit measured 24.3 s and 31.5 s on this machine on the same day. That spread is larger than any change here.

## Before → after, every budget

Medians. Targets are the plan's (§3). "met" means the after number meets the target.

### Dev loop (§3.1)

| metric | admin | storefront | console | met |
|---|---|---|---|---|
| ready | 273 → 301 ms | 939 → 324 | 279 → 292 | yes, all |
| slowest cold route of the 6 | 2,553 → 2,631 ms | 21,464 → 7,389 | 1,805 → 2,360 | no, all |
| slowest warm route | 423 → 417 ms (998 with the BFF compile above) | 3,329 → 2,912 | 351 → 317 | no, all |
| first load after a restart with the disk cache (slowest) | 2,380 → 1,058 ms | 3,200 → 3,801 | 1,784 → 540 | no (console within 40 ms) |
| HMR, edit → DOM | 195 → 202 ms | 1,859 → 819 | 95 → 96 | console only; admin at the limit |
| `generate-params` per warm request | 42–51 → 1.2–1.4 ms | 44–133 → 1.4–1.7 | 27–36 → 1.2–1.6 | yes, all |
| `generate-params` p50 over the session | 287 → 235 ms | 58 → 1.4 | 41 → 1.4 | storefront and console |
| RSS after the 30-page crawl | 5,151 → 4,698 MB | 5,840 → 4,972 | 2,729 → 2,649 | no, all |
| peak heap / heap limit | – / 24,087 → 436 / 4,192 MB | – → 736 / 4,192 | – → 276 / 4,192 | yes (no dev server above 6 GB) |
| sign-in, first compile | 8.1 → 8.0 s | – | 5.9 → 6.6 | no |
| production build wall time | 25.6 → 31.3 s | 24.3 → 27.6 | 12.5 → 14.8 | no (within this machine's noise) |

The admin's session `generate-params` (235 ms) is `generateStaticParams` running once per route per session; it is C's hand-off to A (the panels' `[locale]/layout.tsx` export it although every page is dynamic).

### Production bundles (§3.2, enforced in CI)

First-load JavaScript, gzip -9, KB.

| app | route or group | before → after | target | met |
|---|---|---|---|---|
| admin | shared by every route | 197.5 → 197.6 | ≤ 200 | yes |
| admin | `login` | 253 → 253 | ≤ 255 | yes |
| admin | `settings` (the signed-in shell) | 391.8 → 385 | ≤ 330 | no |
| admin | `dashboard` | 409.5 → 401.5 | ≤ 350 | no |
| admin | `products` | 614.3 → 588.7 | ≤ 480 | no |
| admin | `orders`, `customers`, `coupons`, `pages`, `products/reviews` | 550–560 → 509–523 | ≤ 450 | no |
| admin | `products/[id]`, `products/new` | 776 → 597.9 | ≤ 600 | yes |
| admin | `analytics/*` | 636–643 → 415–456 | ≤ 480 | yes |
| console | shared by every route | 241.6 → 214.7 | ≤ 220 | yes |
| console | `tenants/[id]` / `infrastructure` | 590.8 / 570.5 → 442.2 / 402.7 | ≤ 440 / ≤ 420 | `infrastructure` yes; `tenants/[id]` 2 KB over |
| console | overview, `tenants`, `billing`, `plans`, `settings` | 424–450 → 386–428 | ≤ 390 | overview and `settings` |
| storefront | shared by every route | 132.6 → 132.6 | ≤ 135 | yes |
| storefront | bazaar home | 263.3 → 247.9 | ≤ 240 | no |
| storefront | bazaar `products`, `deals`, `search`, `collections/[slug]` | 303 → 297 | ≤ 270 | no |
| storefront | bazaar `category/[slug]` | 316.2 → 310 | ≤ 280 | no |
| storefront | bazaar `product/[slug]` | 342.1 → 337.2 | ≤ 300 | no |
| storefront | bazaar `cart` / `checkout` | 263.5 / 347.4 → 249.7 / 341.9 | ≤ 250 / ≤ 320 | `cart` yes |
| storefront | bazaar `checkout/success`, `checkout/failed` | 352.5 → 353.1 | ≤ 280 | no |
| storefront | bazaar `account/*` | 248–351 → 230–345 | ≤ 300 | no (the lists and addresses pages) |
| all | CSS, raw | admin 154.7 → 160.3, storefront 400.2 → 400.7, console 111.9 → 113.4 | held at × 1.03 | yes; the admin's growth is the calm-neutral redesign from `integration/dashboard` |

### Storefront runtime (§3.3, lab, behind the edge emulator, phone = Pixel 7, 150 ms RTT, 1.6 Mbps, 4× CPU)

| metric | before → after | target | met |
|---|---|---|---|
| phone LCP, first visit, 6 routes | 1,256–1,668 → 1,192–1,596 ms | ≤ 1,400 | 4 of 6 (home 1,580, `/cart` 1,596) |
| phone FCP | 884–1,264 → 832–1,192 ms | ≤ 1,000 | 4 of 6 |
| home HTML on the wire | 155.7 → 61.2 KB | ≤ 90 | yes |
| other HTML on the wire | product page 100 → 57, `/products` 54.3 → 41.6, `/cart` 55.5 → 32.4 KB | – | – |
| JavaScript on the wire per phone page | 314–379 → 313–401 KB | ≤ 300 | no (the toast host, about 20 KB, now loads after `load` and is counted) |
| hydration INP (B0's method) | – → 120–504 ms | ≤ 200 | 1 of 6 (`/cart`); product page 504 |
| server-cold TTFB, home | 850 → 895 ms | ≤ 600 | no |
| TTFB on a cache hit / CLS | 5–6 → 7–9.5 ms / 0 → 0 | ≤ 15 / ≤ 0.01 | yes |
| server RSS after the crawl | 681 → 633 MB | ≤ 700 | yes |

### Dashboards runtime (§3.4, `next start` behind the edge emulator)

| metric | admin before → after | console before → after | target | met |
|---|---|---|---|---|
| sidebar click → URL changes | 25–88 → 39–72 ms | 14–67 → 17–75 | ≤ 50 p95 | no (p50 is 50–55) |
| click → settled, first visit | 33–212 → 82–182 ms | 42–205 → 48–206 | ≤ 150 p95 | no |
| click → settled, revisit | 81–202 → 57–154 ms, 0 RSC requests | 20–129 → 13–127, 0 RSC requests | ≤ 100 p95, no RSC | RSC yes; time no |
| hard load → first row | 335–532 → 318–447 ms | 190–220 → 208–257 | ≤ 200 p50 | no |
| reviews page, hard load → settled | 1,374 → 407 ms | – | ≤ 400 | 7 ms over |
| BFF calls per list hard load | 8–14 → 6–10 | 2–3 → 2–3 | ≤ 4 | console only |
| HTML document, gzip | 66–77 → 29.6–34.7 KB | about 26 → 16.6–24.4 | ≤ 25 / ≤ 15 | no |
| hard-load crawl, settled p95 | 807 → 461 ms | 280 → 274–347 (3 runs) | ≤ 400 / ≤ 250 | no |
| interactions, worst event, desktop | – → 16–48 ms | – → 24 | ≤ 100 | yes |
| interactions, worst event, 4× CPU | – → 24–200 ms | – → 48–72 | ≤ 200 | yes (select-all 200, quick edit 184) |
| throttled hard load → first row | – → 2,012–2,250 ms | – → 1,292–1,449 | ≤ 2,500 | yes |
| server RSS after the crawl | 454 → 297 MB | 289 → 236 | ≤ 500 / ≤ 350 | yes |

### API and database (§3.5)

| metric | before → after | target | met |
|---|---|---|---|
| fixed statements per signed-in GET | 6 → 5 | ≤ 3 | no (needs O2, token caching) |
| token writes per signed-in GET | 1 → 0 within a minute | ≤ 1 per token per minute | yes |
| concurrent signed-in requests before failures | 19 → ≥ 160 with 0 errors | ≥ 4 × `pool.max` | yes |
| admin chrome GETs, API p95 | ≤ 16.8 → 4.6–8.5 ms (settings, shop, counts, profile, notifications) | ≤ 10 | yes |
| admin list GETs, API p95 | – → 8.9–20.2 ms | ≤ 25 | yes |
| admin GETs with 40 in flight, p95 | fail → 176–190 ms (D) | ≤ 75, 0 errors | errors yes; time no |
| BFF overhead p50, production path | 2 → 1.7–2.6 ms (no edge hop) | ≤ 2 | about |
| `products?limit=20` for lists and pickers | 311 → 16 KB (`view=summary`) | ≤ 40 | yes |
| reviews page payload | 12.9 MB → 534 KB | ≤ 100 KB | no (509 KB is the facet's product lookup) |
| dashboard KPI data | 94 KB → 2.3 KB in one call | ≤ 5 | yes |
| console crawl: database time of the per-shop `media` sums | 350.6 → 50.9 ms (47 calls; D10's index) | ≤ 30 | no |
| storefront API p95 during the cold crawl | 97 → 114 ms | ≤ 80 | no |

## CI budget checks (plan §7)

| check | where | thresholds |
|---|---|---|
| per-route first-load JS, shared chunks, CSS, forbidden libraries | `node scripts/perf/budgets.mjs --check` in the `build` job, after `pnpm run build` | every limit is the lower of its old value and the integrated build × 1.03, so no limit went up; tiptap and recharts are forbidden in any admin first load, recharts in any console first load |
| heavy imports only through the lazy modules (§7.2) | `raayti/panel-heavy-lazy-boundary`, now `error` in both panels, off only in the six lazy modules listed in `.oxlintrc.json` | 0 violations |
| SQL statements per request (§7.3) | Japa | fixed cost ≤ 5 (D); `products?view=summary` ≤ 10 total (D); reviews list ≤ 3 of its own, one product read; `reviews/counts` ≤ 1 of its own; dashboard summary ≤ 5 of its own on a miss, 0 on a hit |
| payload sizes (§7.3) | Japa | product summary page ≤ 40 KB (D); 20 reviews ≤ 10 KB (8.4 now); dashboard summary ≤ 3 KB (2.3 now) |
| concurrency (§7.3) | Japa | `pool.max × 2` concurrent signed-in GETs all return 200 (D) |

## Still open

The workstream files list each follow-up. The biggest remaining gaps against the targets:
- **Admin bundles.** The signed-in shell is 188 KB above the shared chunks. Lists are 509–589 KB against 450–480. Take a `next analyze` snapshot first.
- **Admin hard load → first row** (318–447 ms against 200): A7, data before paint.
- **Storefront hydration INP** (product page 504 ms): smaller hydration areas (B follow-up 2).
- **Dev memory** (admin 4.7 GB after the crawl against 3 GB) and cold compiles: C's follow-ups. TypeScript 7 (C7) needs the owner's approval.
- **API:** O2 (token cache) for ≤ 3 fixed statements; the reviews facet lookup; D14 (indexes) and D16 (streaming BFF bodies).
