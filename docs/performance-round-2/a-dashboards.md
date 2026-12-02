# Workstream A: dashboard runtime and bundles (results)

Branch `perf/r2-a`, from `perf/round-2` (`84ec525f`), with `integration/dashboard` merged at the start (`288aa000`) and again before the final gate (`0e6ece72`, which brought the calm-neutral dashboard). Plan: [`../performance-round-2.md`](../performance-round-2.md) §5.2.

## How it was measured

- **Machine.** The owner's WSL2 box (8 CPUs, Node 26.3.0). Workstream C was timing dev servers on the same machine, so every timing step took the machine-wide perf lock (`/tmp/raayti-perf.lock`, the format of C's `lib.mjs`). The 1-minute load average sat between 1.1 and 9 across these runs, against 1.3 for the round's baseline. Single runs swung by up to ±100 ms on hard loads.
- **Interleaved A/B, not before/after.** Every runtime comparison runs two or three saved production builds against each other in turns on one `next start`. Each turn is `--runs 2`, and there are 2–3 rounds, so all sides see the same machine state. Builds are parked outside the app. Inside the app tree, Tailwind's scanner reads a parked `.next-*` and the CSS grows by 8 KB of junk utilities.
- **Bundles, fonts and HTML size are deterministic.** They come from the build (`scripts/perf/build.mjs`), the font manifest and the payload phase.
- **Data.** Shop `electro` on a `pg_dump` copy of the spin database (`raayti_perf_a`, migrated to the merged schema), served by this checkout's API in production mode on its own port and Redis prefix. Persian routes only.
- **Artefacts.** These live in `…/scratchpad/perf2/ws-a/`:
  - `builds/<variant>/` holds the bundle stats and font counts;
  - `ab-a1/`, `ab-mid/`, `ab-rc/`, `ab-final/` are the pre-merge A/Bs;
  - `ab-m1/`, `ab-m2/`, `ab-close/`, `ab-thr/` and `ab-f2/` are the post-merge A/Bs;
  - `ui-f3/` holds the Persian UI check of the final admin build (screenshots, console errors, raw message keys), and `ui/` the console's.

  Compare with `node ws-a/abcmp.mjs <dir> <app> <variant…>` and `node ws-a/bundles.mjs <app> <variant…>`.

## A0: measurement

`scripts/perf/runtime-panel.mjs` gained four phases and two counters, selectable with `--phases` (and `--label` for side-by-side runs):

- **interactions**: four Event Timing probes (what INP is made of), on desktop and at 4× CPU, plus the wall time until the UI shows the result:
  - select-all on products;
  - a tab switch on orders;
  - typing 6 characters into the product search;
  - opening quick edit.

  The console has its own: typing into the tenants search, and a billing tab switch.
- **throttled**: list hard loads and a navigation round on the Pixel-7-like profile (150 ms RTT, 1.6 Mbps, 4× CPU);
- **session**: script bytes on the wire over a 10-navigation session;
- **heavy** and **heavy-throttled**: hard loads of the pages whose heaviest part loads lazily (the analytics charts, the product editor, the console's charts), until that part is drawn, on desktop and on the throttled profile;
- the router's prefetch requests and their bytes, per hard load and per crawl, and every API request a crawl causes.

## Results per item

Bundle sizes are first-load JS, gzip -9, in KB. Runtime numbers are medians over all samples of the interleaved runs named in each row. `before` is the pre-workstream build (`perf/round-2` with `integration/dashboard` at `db11e80c`), and `final` is this branch after the second merge. The `before` → `final` dashboard rows compare the old dashboard page with the new calm-neutral one.

| ID | commit | change | before → after (median, runs, load avg) | measured with | decision |
|---|---|---|---|---|---|
| A0 | `1b589517`, `f09b5935` | Harness: interactions, throttled, session, prefetch counters; heavy-part timing (`heavy`, `heavy-throttled`) | – | `runtime-panel.mjs --phases …` | kept |
| A1 | `c67b7f31` (admin), `c764aec0` (console) | Admin: `loading.tsx` per section. Both panels: `staleTimes` 300 s and sidebar links that prefetch on intent | Admin revisit: RSC requests per step 1.1 → 0; settled p95 298 → 254 ms; throttled revisit URL change 254 → 175 ms, settled 634 → 550 ms. Crawl: router prefetches 1,198 → 135 (573 → 85 KB); settled p95 847 → 472 ms. Console throttled revisit settled 358 → 206 ms; crawl prefetches 474 → 234. 2 rounds × 2 runs, load 2.4–5.5 (`ab-close`); throttled 3 × 2 (`ab-thr`) | `ab.sh … before final` | kept. Console: no `loading.tsx` (measured slower: first-visit settled p50 109 → 146 ms in `ab-mid`) |
| A2 | `e041ea65` | Refetch on mount only when stale; families' `staleTime`s; date and money providers seeded from the layout | Admin BFF calls per hard load: products 12 → 10, orders 8 → 6, customers 9 → 7, coupons 9 → 7, reviews 14 → 12, pages 10 → 8. BFF calls per revisit step 2.9 → 0.6 (`ab-mid`, 2 × 2). Crawl API requests 506 → 460 | `ab-mid`, `ab-close` | kept |
| A9 | `80b8108a`, `9c9eb8b6` | Inter not preloaded | Font preloads 3 → 2, 126.1 → 78.8 KB, both panels | font manifest (`builds/*/fonts-*.txt`) | kept |
| A6 | `d158e2e0`, `b28ccdd9`, `28f2f7a7` | Per-route message namespaces (shared slicing helpers in `@raayti/shared`) | Admin HTML gzip 66–77 → 30–35 KB (raw 299–407 → 153–206 KB). RSC per client navigation 1.3–2.2 → 2.1–12.3 KB gzip: messages now ride with the page. Console HTML 25–27 → 16–24 KB | payload phase (deterministic) | kept; target ≤ 25 / ≤ 15 KB missed (see follow-ups) |
| A4 | `016b8c12` | tiptap lazily (`LazyRichTextEditor`) | `products/[id]`, `products/new` 776 → 629.4 KB | `bundles.mjs` | kept |
| A5 | `1fb95054`, `528ff366` | recharts lazily (analytics, console infrastructure and shop pages) | Analytics 636–643 → 499–507 KB; console `tenants/[id]` 590.8 → 465.1, `infrastructure` 570.5 → 444.8 KB | `bundles.mjs` | kept |
| A5b | `347c8c37`, `c88fd992`, `f83c7c4d`, `dc277320` | `lazyComponent` / `useLazyModule` (panel-kit) instead of `next/dynamic`: no Suspense, so no ~300 ms fallback-reveal throttle; the import starts on first render | Time to the drawn chart: revenue 651 → 333 ms, audience 777 → 467, console infrastructure 640 → 382, shop revenue 602 → 313. Product editor 561 → 539 (the first cut, which started the import after commit, measured 577; fixed by `dc277320`). 3 rounds × 2, load 1.1–2.2 (`ab-m1`, `ab-m2`) | `heavy` phase | kept |
| A5c | `4d0d4ddd`, `725eddd9`, `5ac05be0` | `lazyComponent(…, { preload: true })` for charts that mount only once their data is in | Throttled first chart: audience 2,502 → 2,215 ms, shop revenue 1,811 → 1,746, infrastructure 1,943 → 1,939. Against the pre-workstream static import (`ab-thr`): audience 2,150, shop 1,707, infrastructure 1,968, so lazy charts now cost about the same time to the chart and 125–137 KB less first load | `heavy-throttled`, 3 × 2 (`ab-f2`, `ab-thr`) | kept |
| A10 | `4b829dac` | Command palette mounted once the page is idle (or on the first ⌘K) | Every signed-in admin route −8.1 KB (`settings` 394.0 → 385.9; same tree with and without it, `m2` vs `m1`) | `bundles.mjs` | kept |
| A11 | `09c9b106` | List filters, tabs, sort and paging write the URL with `history.replaceState` (no server round trip; the list pages never read search params on the server) | Orders tab switch, until the UI shows it: 107 → 69 ms desktop, 455 → 232 ms at 4× CPU. 3 × 2, load 1.3–2.2 (`ab-m2`) | `interactions` phase | kept |
| – | `f0599e19` | Tab counts wait for hydration (`useHydrated`) | With loading boundaries, `/orders` hit React error 418 (hydration mismatch, page re-rendered client-side) on 2 of 4 hard loads; 0 of 12 after | `hyd.mjs` | kept (fix for A1) |
| – | `97db467c` | Budgets (`scripts/perf/budgets/{admin,platform}.json`) at the final build × 1.03; tiptap and recharts forbidden in any first load | – | `mkbudget.mjs` (same shape as `budgets.mjs --update`) | kept |

**Where the targets stand** (§3.2, §3.4):

| target | now | met? |
|---|---|---|
| admin shared ≤ 200 KB | 197.6 | yes |
| admin `settings` (shell) ≤ 330 KB | 385.9 (from 391.8) | no |
| admin `dashboard` ≤ 350 KB | 402.7 (new page) | no |
| admin `products` ≤ 480 KB | 611.1 (from 614.3) | no |
| admin lists ≤ 450 KB | 546–554 | no |
| admin `products/[id]` ≤ 600 KB | 629.4 (from 776) | no, −147 |
| admin `analytics/*` ≤ 480 KB | 499–507 (from 636–643) | no, −137 |
| console shared ≤ 220 KB | 242 | no |
| console `tenants/[id]` / `infrastructure` ≤ 440 / 420 KB | 465.1 / 444.8 (from 590.8 / 570.5) | no, −126 |
| sidebar click → URL change ≤ 50 ms p95 | p50 52–57 ms | about |
| first visit settled ≤ 150 ms p95 | admin p50 141, p95 251 (from 191 / 435) | p50 only |
| revisit settled ≤ 100 ms p95, no RSC request | admin p50 140 / p95 254, 0 RSC; console p50 73, 0 RSC | RSC yes; time no (the page's own queries refetch past `staleTime`) |
| hard load → first row ≤ 200 ms p50 | admin 342–616 ms; console 260–317 ms | no (A7 not done) |
| BFF calls per list hard load ≤ 4 | admin 6–12; console 2–3 | console only |
| admin HTML ≤ 25 KB gzip | 30–35 | no |
| crawl settled p95 ≤ 400 ms | admin 472 (from 847) | close |
| interactions ≤ 100 ms desktop / ≤ 200 ms at 4× CPU (worst event) | desktop 16–60; 4× CPU 24–228 (select-all 188, quick edit 228) | desktop yes; 4× CPU quick edit no |
| server RSS after the crawl ≤ 500 MB | admin 293–308 MB (from 409–418) | yes |

## Reverted or not done

- **A8: React Compiler** (`reactCompiler` with `turbopackRustReactCompiler`), trialled as build `rc` against `a45` (`ab-rc`, 2 × 2). At 4× CPU, select-all improved 168 → 144 ms worst (−14%) and quick edit 176 → 164 (−7%). The orders tab switch got slower (374 → 410 ms done). Every route grew 26–64 KB (`settings` 383.9 → 409.8, `products` 608.9 → 672.4). The adoption bar was two interactions at least 15% faster, so it was not adopted, and no commit carries it.
- **Console `loading.tsx`**: measured slower on first visits (see A1). Not added.
- **A command-palette revert** was tried during this round on a stale reading (pre-merge builds, −0.5 KB). A same-tree build then measured −8.1 KB per route, so the idle mount stays.
- **Not done: A3** (reviews, product summary view, picker). It needs D6 and D7, and workstream D has not run. The dashboard half of A3 (D8 summary endpoint, `useActiveProductsCount` gone) landed through `integration/dashboard`.
- **Not done: A7** (data before paint). List query keys are built from each view's table-view state, column state and extras. An intent prefetch with a key that misses would only add requests, so this needs per-list `queryOptions` factories first. The server-rendered first page also needs D3's internal URL.
- **Not done: A12–A18** (chunking, field INP, console shared chunks, media virtualisation, spikes). A13 needs `web-vitals` approved for the panels (O7).


## Follow-ups

- **A7.** Extract a `queryOptions` factory per main list (products, orders, customers) from the views. Then intent-prefetch the default list query from `IntentLink.onIntent` (the hook is already there), and hydrate the first page from the server (`HydrationBoundary`) once D3 lands. Hard load → first row is still 342–616 ms against a 200 ms target.
- **A3** after D6/D7: reviews (12 BFF calls, the 500-row lookup) and the product summary view for the list, picker and palette.
- **Signed-in shell** is 188 KB on top of the shared 197.6 KB. The palette was the only cheap cut. The rest is TanStack Query plus the IndexedDB persister, nuqs, the Base UI primitives the top bar and sidebar use, and the Jalali date tooling. Take a `next analyze` snapshot before choosing the next cut.
- **Console shared chunks (A14)**: 242 KB. Base UI menus and lucide are in every route, because the sign-in page's locale and theme menus use them.
- **Quick edit at 4× CPU** (worst event about 220 ms) is the one interaction over budget. Profile the sheet's first mount: the form and Base UI dialog mount together.
- **HTML on the admin** is 30–35 KB gzip. What remains is the shell namespaces and the RSC payload of the layout. Re-check after the shell trim.
- **Harness.** `stack.mjs` here takes `PERF_API_NAME` (uncommitted, measurement-only). C's `51d729ba` replaces it with `PERF_DB`. Use C's version on the integration branch.
- **Measurement caveat.** From the second merge until the UI check, the perf API on `:14601` was a pre-merge build (a stale process held the port and new starts failed to bind). Both sides of every post-merge A/B used it, so the comparisons stand. Only the new dashboard's summary call 404'd during the crawl phase of `ab-close`, which makes that crawl's dashboard step cheaper for `final`. Fixed before the UI check.

