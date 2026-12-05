<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# `apps/marketing` — raayti.com

The public landing for the apex `raayti.com`: one Persian, right-to-left, light-only page whose hero is a live DOM recreation of the «دانه و دم» admin dashboard. The implementation contract is `.claude/research/PLAN.md` in the owner's checkout (gitignored research bundle); this file holds the rules that outlive it.

```sh
pnpm dev:marketing                           # next dev on :3003 (not part of the default `pnpm dev`)
pnpm --filter @raayti/marketing test         # routes table, copy hygiene, token drift, contrast, fonts, money
pnpm --filter @raayti/marketing typecheck
pnpm --filter @raayti/marketing build        # heavy: run it alone, never next to another build or Playwright
```

Measuring a finished build (each one alone; a browser run never next to a build):

```sh
node scripts/perf/marketing-html.mjs [--selector "[data-admin-mock]"]   # / HTML: gzip/zstd KB, elements, elements under a selector
node scripts/perf/budgets.mjs --check --apps marketing                  # first-load JS + CSS vs scripts/perf/budgets/marketing.json
pnpm --filter @raayti/marketing exec playwright test --grep-invert @visual   # shell probes (starts `next start` on :3003)
node scripts/check-no-third-party.mjs --url http://localhost:3003/      # no request leaves the origin (needs a running server)
```

Committed visual baselines (`tests/visual.spec.ts` and the hero timeline in `tests/motion.spec.ts`, tagged `@visual`) come only from the `Marketing visual` workflow in CI's Linux image. A run outside CI compares against `tests/__screenshots__/local/<project>/`, which is git-ignored, so a laptop can generate and check its own set (`--update-snapshots=missing` the first time) without touching the committed ones. Build with `NEXT_PUBLIC_HERO_TEST_HOOK=1` for any Playwright run: the hero probes, the hero baseline and the axe pass open `/?hero=final`.

## QA (P10)

- **Projects** (`playwright.config.ts`): 390 (touch), 390 reduced motion, 768, 1440, 1440 reduced motion. A check that applies to one width or one motion mode skips itself elsewhere; `test.skip(({ reducedMotion }) => …)` is the pattern.
- **Specs**: `visual` (each section's final state, opened under reduced motion so no baseline depends on timing; the hero through `?hero=final`; overlays; result pages), `a11y` (axe-core with WCAG 2.2 A/AA plus best practice, zero violations; one `h1`; a focus ring on every Tab stop), `reduced-motion` (one test and one capture per row of PLAN §3.5), `rtl` (the P10.6 checklist), `console` (no error on any page). `tests/ready.ts` has `openReady`, `revealDeferred` (renders the `content-visibility: auto` bands) and `walkPage` (scrolls so every in-view script plays, then waits it out).
- **Evidence captures**: `capture()` in `tests/audit.ts` attaches a PNG to the report and, when `MK_AUDIT_DIR` is set, also writes it to `$MK_AUDIT_DIR/<project>/`. These captures are evidence for a person, not baselines.
- **Checklists**: `docs/a11y-checklist.md` (accessibility, reduced motion, RTL) and `docs/launch-checklist.md` (CI gates, cut-over, SEO, share cards). A machine-checked line is ticked and names its spec. A person's line stays unticked until the owner does it.
- **Demo data with Latin** (a model name such as «V60») renders through `IsolatedText` (`src/mocks/isolated-text.tsx`), which wraps each Latin run in `<bdi lang="en" dir="ltr">`; `tests/rtl.spec.ts` fails on any visible Latin letter or ASCII digit outside an isolated run.

## Rendering: static only

- `/` and every content page are prerendered at build time (`cacheComponents: true`; the home page exports `ensureStatic = "navigation"`, so a request-time read fails the build instead of making the page dynamic).
- No `cookies()`, `headers()`, `connection()` or server-side `searchParams` in `/` or a content page, and no clock or random value in server render code (`raayti/no-render-clock`): a static page bakes whatever it read at build time.
- The only dynamic routes are `/start` (the lead form's no-JS result page, P5) and `/signup` (P9). They never share a component that reads request data with `/`.
- The site sets no cookies: `localeDetection` and `localeCookie` are off in `src/lib/i18n/routing.ts`.
- There is no `NextIntlClientProvider`. Server components call `getTranslations`; a client island receives its strings as props, so no message catalog ships to the browser.

## Locale and copy

- Persian only (`fa`). No `/en`, no hreflang. `routing.locales` is a subset of `@raayti/shared/i18n`.
- All copy lives in `messages/fa.json`, one namespace per section (`nav`, `hero`, `rails`, `manifesto`, `dm`, `ch.*`, `craft`, `continuity`, `support`, `faq`, `final`, `lead`, `footer`). Register: شما.
- Tech terms and Latin brand names stay English inside `<bdi>…</bdi>` (ICU tags take no attributes; the renderer adds `lang="en" dir="ltr"`). Iranian brands are written in Persian.
- `messages/fa.test.ts` enforces: Persian ی/ک, no tatweel, ZWNJ in «می‌»/«‌ها», Farhangestan suffixes («فروشگاهتان», never «فروشگاه‌تان»; «اینجا» joined), Persian digits outside `<bdi>`, Latin only inside `<bdi>`, no arrow glyphs (arrows are `ArrowEnd` / `ArrowStart` from `#/icons`), and no absolute `http(s)://` URL in `src/` outside `src/lib/site.ts`.
- Bidi: LTR values inside Persian text are isolated with `<bdi>` (an ICU argument too: `<bdi>{masked}</bdi>`), never U+200E/U+200F marks, which do not isolate. The lead form's phone `<input>` is `dir="ltr"` with `inputMode="tel"`, `autoComplete="tel-national"` and `text-end`, so the number and its placeholder («۰۹۱۲ ۳۴۵ ۶۷۸۹») read left to right while sitting at the start edge of the RTL form; in an RTL input the spaced digit groups would reverse. P5's Playwright suite asserts the input's computed `direction` is `ltr`.
- Persian typography: no letter-spacing, no case transforms, no justify (`raayti/no-fa-tracking`); measures in `em`/`rem`, never `ch`; staged text splits by word, never by letter.

## Look

- **Light only.** No dark mode, no `dark:` variant, `color-scheme: only light`.
- **Tokens are copied, not imported.** `src/styles/tokens.css` copies the admin's Calm Neutral light palette, semantic layer, elevation, easing, admin type scale and fa line heights from `apps/admin/src/styles/globals.css` and names the line ranges it came from; `globals.css` copies the admin's `@theme inline` map. `src/styles/tokens-sync.test.ts` fails when either copy drifts (change the admin first, then copy). Marketing-only tokens sit below the `marketing-only` marker with the `--mk-` prefix. `contrast.test.ts` keeps the landing's text pairs at AA.
- **Type:** page sizes are `text-mk-*` (fluid between the 390 and 1440 values, PLAN §3.4); display lines add `font-display` (Estedad 600). The admin scale (`text-ui`, `text-kpi`, …) is for `[data-admin-mock]` only. Compose classes with `cn` from `#/lib/cn` (it knows the `mk-` sizes) in server components; client islands write class strings by hand so `tailwind-merge` never ships.
- **Fonts are self-hosted** through `next/font/local` (`src/lib/fonts.ts`): Vazirmatn's three subset files copied from `apps/web` (fa + latin preloaded) and an Estedad 600 subset built by `scripts/build-estedad-subset.mjs` (pinned release + sha256; rerun it to change the glyph set). `src/lib/fonts.test.ts` keeps the `unicode-range` literals equal to each `ranges.json` and the three critical files ≤ 84 KB.
- **Chrome:** `src/components/{layout,header,footer,brand,cta,link}`. Page buttons are pills (`#/components/cta/button`, class strings copied from panel-kit's variants); every «شروع رایگان» is `StartLink`; in-page anchors come from `#/lib/anchors`. Hovers sit behind the `mk-hover:` variant (`(hover: hover) and (pointer: fine)`), 100ms in / 150ms out.
- **No `@raayti/panel-kit`** (`raayti/no-panel-kit-in-web`), and no Base UI, Radix, class-variance-authority, TanStack, recharts or `motion` (`eslint/no-restricted-imports`). Components are hand-written Tailwind; button class strings are copied from panel-kit's variants. `motion` is approved but stays out of v1.
- **Violet means action** (`raayti/marketing-violet-scope`): violet classes only in `src/components/{cta,link,brand}`, `src/mocks` and `src/hero` (CTA fills, text links, the logo tile, selection or activity inside product mocks, the hero's floor light and shine). Nowhere else: no violet headings, discs or glows.
- Colours through semantic tokens only; logical utilities only (`ms-*`, `text-start`); icons only through `#/icons`.

## Hero and mocks

- The hero and every product shot are DOM recreations fed by frozen demo data in `src/mocks/demo-shop.ts`: no API call, no clock (the demo's "today" is a constant).
- Inside `[data-admin-mock]` sizes, radii and borders are the admin's own (13px UI, 1px borders) for fidelity.
- The hero story is data: `src/hero/director.ts` holds the beat table and only ever sets `data-step` and `data-paused` on `[data-hero]`; every visual state and transition lives in `src/hero/stage.css`, and a component names the beat it follows with `data-beat`, never by testing a step. The counters are the one WAAPI piece: integer figures roll digit by digit (`RollingNumber`, clipped to their line box with a soft mask while rolling) and the revenue counts up in six text steps (`CountingNumber`, craft §3.4 S3). The pause control is a plain button whose label («توقف» / «ادامه» / «پخش دوباره») carries the state, with no `aria-pressed` (a deliberate departure from PLAN §3.2: a changing name plus a pressed state contradict each other). The director is its own chunk, fetched at idle by `hero-control.tsx`, and never fetched under reduced motion or Save-Data. `motion.test.ts` fails when a step has no CSS rule.
- Every product shot below the hero (the DM card, the chapter shots) sits in `ShotStage` (`src/components/chapter/shot-stage.tsx`, styles in `src/styles/shot.css`), which owns the masks, the open-bottom radius, the lit corner, the floating-card slot and the fixed heights; a chapter's header, shot and feature list come from `Chapter`. A shot's script is a beat table handed to the stage: the shared clock (`src/lib/in-view-script.ts`, its own chunk) starts at 40% visible, plays once, and writes the played steps to `data-seen`, which the shot's CSS reads cumulatively (`[data-seen~="cart"]`). Reduced motion and Save-Data never start it; the same CSS shows the final state.
- Chapter 4's province paths are not in the page: `scripts/simplify-iran-map.mjs` (developer-run, no dependency) simplifies the admin's vendored geometry with shared borders kept intact into `public/data/iran-provinces.json` (≈ 3 KB gzip, budget 12 KB, `src/mocks/map/map-data.test.ts`), which the map island fetches once it is within 600px of the viewport. Rerun the script when the admin's geometry changes; the file is excluded from `oxfmt`.
- Every product claim a section or mock makes is listed with its evidence in `docs/claims.md`; add the row when you add the claim. `src/lib/claims.test.ts` keeps the registry's stub payment gateways out of every file of the app.
- Storefront labels inside the DM card are copied from `apps/web/messages` into `src/mocks/storefront-card/storefront-strings.ts`, drift-tested like the admin strings.
- Clip, don't hide, a box that parks content past its inline end: in RTL an `overflow: hidden` box is a scroll container whose scroll origin moves when that content slides in, and Chrome then reports a layout shift for everything inside it.

## Links

Links come from `routes` in `#/lib/routes` (`routes.home.generate()`), never a path string (`raayti/no-raw-internal-path`); `src/lib/routes.test.ts` keeps the table equal to the pages under `src/app/[locale]`. In-page anchors (`#start`, `#faq`) are not routes. The site's own absolute origin comes from `siteUrl` in `#/lib/site`.

## Budgets

Enforced in CI from P7 on every pull request (`check.yml` `build` job: `budgets.mjs --check`, whose default list now includes marketing and `scripts/perf/budgets/marketing.json`; `marketing-html.mjs --max-gzip-kb 60 --max-elements 2000 --selector ".mk-hero-frame" --max-selector-elements 500`; then `check-no-third-party.mjs` against `next start`), and again in `tests/sections.spec.ts`: `/` ≤ 150 KB gzip first-load JS, shared first-load JS ≤ 140 KB gzip, CSS ≤ 136 KB raw, HTML ≤ 60 KB compressed, the server HTML of `/` ≤ 2,000 elements with the hero frame ≤ 500, lab LCP ≤ 1.8 s on a throttled Pixel 7, CLS ≤ 0.02, and no request leaves `raayti.com` (fonts are self-hosted through `next/font/local`; never Google Fonts).

Rulings made by the build lead on 2026-12-05 (P5), for the owner to confirm or overturn. The owner prefers quality over CSS size (the admin's CSS may grow to 200 KB), so polish is never stripped to meet a number:

| Budget | PLAN §1 | Ruling | Measured after the HTML trim (P5 in brackets) | Why |
|---|---|---|---|---|
| CSS | 50 KB raw | **136 KB raw** (P7; 135 in P5) | P7, as `budgets.mjs` counts it (KiB, both sheets summed): **117.5 KB raw, 23.1 KB gzip** (the page sheet 114.9 KB raw / 22.0 KB gzip, the font-face sheet 2.6 / 1.0). Earlier rows said 117.6 + 2.7 KB: those were thousands of bytes, not KiB | the measured size rounded up plus 15% headroom (118 × 1.15 = 135.7 → 136); the limit is raw, `budgets.mjs` now prints the gzip size beside it because that is what travels. Dead CSS removed on the way (`.hx-fade`, unused since P3); a P7 sweep of every custom class in `src/**/*.css` against the components found none left |
| Shared first-load JS | 135 KB gzip | **140 KB gzip** | **139.4 KB** after the P7 fix (138.9 through P6 and P7, P5 138.7 KB) | the lead form and dialog islands; the error pages are kept free of `cn` and the route table, which had cost 12 KB. The P7 fix's stale-action reload (`src/lib/stale-action.ts`, see "Deploy, edge and spin") is inlined in both error chunks: +0.5 KB. 0.6 KB left: levers below |
| DOM | 1,500 nodes, after a full scroll | **2,000 elements in the server HTML of `/`**, hero ≤ 500 | 1,788 after P6 and P7 (P6's 23 head tags), hero 478 (1,765 before P6; P5 1,750) | what a crawler and the first paint get; the map's paths and the islands' client nodes come later |
| HTML | 60 KB compressed | **70 KB gzip (owner ruling, 2026-12-05)** | **59.0 KB gzip, 48.1 KB zstd after P6 and P7** (57.4 KB gzip before P6, 58.3 KB before the trim) | the closest line to its limit. P6's head tags and JSON-LD cost 1.6 KB gzip: every head tag is copied into the RSC payload at the end of the document, far past gzip's 32 KB window, so each string is paid twice. 1 KB of headroom is left; the levers are below |

The HTML trim before P6 (2026-12-05). Every element costs about twice, once as markup and once in the RSC payload Next inlines for hydration, and that payload sits more than gzip's 32 KB window away from the markup, so gzip cannot fold the two copies together:

- The map's zoom control and three province names (shown only from 1024 up) left the server HTML: the map island (`map-canvas.tsx`) now owns the well and draws them with the paths, from data props. That removed 17 elements.
- The map's before/after figures are one element each: the two renderings are the cell's `::before`/`::after` (`data-before`/`data-after`), like the KPI labels.
- `HeroIcon` no longer writes lucide's seven default attributes on each of the page's ~140 icons. `svg[data-g]` in `globals.css` `@layer base` sets them, under the utilities, and a `strokeWidth` prop goes to an inline style. That cut about 29 KB raw.
- Together: 58.3 → 57.4 KB gzip, 1,786 → 1,765 elements, pixel-identical full-page shots at all three widths (reduced motion). Next levers if P6 needs room: the FAQ JSON-LD, which is also copied in the payload, and long repeated class strings in the mocks. Never the mocks' own content.

P6 (2026-12-05) added only head tags, the crawl files and one JSON-LD block, and kept them lean: no `application-name`, no `og:image:type`, no `description` in the JSON-LD (the meta description says it), and a short Persian `og:image:alt`. Next copies the Open Graph title, description and image into `twitter:*` tags whatever `metadata.twitter` says, so those eight tags cannot be dropped. If a later phase needs room, the levers named above still stand (the FAQ JSON-LD, long repeated class strings in the mocks); never the metadata the share card and search need.

Two lines are nearly full after P6: HTML has 1.0 KB gzip left (59.0/60) and shared JS 1.1 KB (138.9/140; 0.6 KB, 139.4/140, after the P7 fix). P7 must fit inside them or bring a ruling change to the owner; `budgets/marketing.json` stays at these limits so CI fails loudly instead of the number creeping up. The levers, before any ruling change:

- **HTML**: the FAQ JSON-LD (copied into the RSC payload too) and long repeated class strings in the mocks. Never the mocks' content or the metadata the share card and search need.
- **Shared JS**: keep `cn`/`tailwind-merge` and the route table out of every client island and the error pages (the 12 KB already won); move any new client-only behaviour into a route-level or lazily imported island (`next/dynamic` or an `import()` on first interaction, as the lead dialog's form could be) instead of the layout; prefer native elements (`<dialog>`, `<details>`, CSS `:target`/`:has()`) over JS state; check `node scripts/perf/budgets.mjs --apps marketing` after any new `"use client"` import, since a single shared helper lands in every page's first load.

P7 (2026-12-05) added no UI: the numbers above are re-measured on the P7 build and unchanged, apart from the CSS limit, recomputed from the measured size by the ruling's own formula. The rulings stand for the owner to confirm or overturn: CSS 136 KB raw (owner prefers quality over size; the admin may reach 200 KB), DOM 2,000 elements on the server HTML of `/` with the hero ≤ 500, shared first-load JS 140 KB gzip.

P10 (2026-12-05) added tests, checklists and one markup fix: `IsolatedText` wraps «V60» in `<bdi>` in the hero's top products and the Composer, which costs 2 elements and 0.1 KB gzip. Re-measured on the P10 build: **1,790 elements, hero 479; HTML 59.1 KB gzip, 48.1 KB zstd; shared JS 139.4 KB; CSS 117.5 KB raw, 23.1 KB gzip**, all within the rulings, so the limits are unchanged. A build with `NEXT_PUBLIC_HERO_TEST_HOOK=1` (the visual workflow's build) measures the same. The rulings stand for the owner to confirm or overturn: CSS = the measured size rounded up plus 15% headroom (136 KB raw, gzip reported beside it); DOM = 2,000 elements on the server HTML of `/` with the hero ≤ 500; shared first-load JS = 140 KB gzip. No dead CSS was found in this pass, and no polish was stripped.

**Owner ruling (2026-12-05): the HTML limit is 70 KB gzip** — `check.yml` and `marketing-visual.yml` pass `--max-gzip-kb 70`. Shared JS stays at 140 KB until the owner rules on it.

**Headroom after P10, and an open decision for the owner (raised now, before a red CI run forces it).** Re-measured after the P10 fixes (the `/start` no-number success sentence adds one catalog string, under 0.1 KB): unchanged at the figures above. What is left under each limit:

| Budget | Measured | Limit | Left |
|---|---|---|---|
| Shared first-load JS | 139.4 KB gzip | 140 KB | **0.6 KB** |
| HTML of `/` | 59.1 KB gzip | 70 KB (owner, 2026-12-05) | **10.9 KB** |
| DOM, server HTML of `/` | 1,790 elements (hero 479) | 2,000 (hero 500) | 210 (hero 21) |
| CSS | 117.5 KB raw (23.1 gzip) | 136 KB raw | 18.5 KB |

The JS and HTML lines are effectively full: the next change that adds UI or one client import will fail CI, and the levers above (the FAQ JSON-LD, repeated mock class strings, lazy islands) buy perhaps 1–2 KB once. **Decision needed: should shared JS and HTML get the same treatment as CSS (measured size plus 15% headroom: JS 139.4 × 1.15 → 161 KB gzip, HTML 59.1 × 1.15 → 68 KB gzip), a smaller fixed margin, or stay at 140 / 60 with polish cut to fit?** The lead's recommendation, given the owner's quality-over-size preference: raise both to measured + 15% and keep the lab LCP ≤ 1.8 s and CLS ≤ 0.02 gates, which measure what the visitor feels, unchanged as the real guard. Until the owner rules, `budgets/marketing.json` and the CI flags stay at 140 / 60.

Re-measure after every phase that adds UI (`node scripts/perf/marketing-html.mjs`, `node scripts/perf/budgets.mjs --apps marketing`, each alone after a build) and move this table and `budgets/marketing.json` together.

## Lead form (P5, until self-serve signup opens)

- Every «شروع رایگان» is `StartLink`, a real link to `/#start` (the inline form in the final CTA) carrying `data-ref` (the CTA, recorded as the lead's `source_ref`). `src/components/lead/lead-dialog.tsx`, mounted once in the layout, catches those clicks after hydration and opens the same form in a native modal `<dialog>` (bottom sheet under 768). Without JavaScript, or without `showModal`, the link just jumps to the form.
- The form (`lead-form.tsx`) is a client island that renders in the server HTML. Without JavaScript it posts natively to the server action (`src/app/[locale]/actions/lead.ts`), which answers with a 303 to `/start?s=ok&m=…|invalid|down` (post/redirect/get). After a failed native submit the typed values ride to `/start` in a one-minute `httpOnly` flash cookie (`mk_lead_flash`), never in the address. With JavaScript it submits in place (`js=1`) and shows the result inline: a mistyped number in an `aria-live="polite"` line under the field (focus returns to it), "down" in one under the button (which is `aria-disabled` while pending, never `disabled`, so focus stays). `form_started_at` is the page's hydration time: the inline form stamps its own mount, the dialog passes the time it hydrated as `startedAt`, never the moment it opened, or the API's 2 s check drops a fast autofill submit as `too_fast`. `src/app/[locale]/actions/lead.test.ts` covers the action (headers, body caps, status mapping, redirects, flash).
- The action checks the number with `src/lib/phone.ts` (a copy of the API's `normalizeIranianMobile`), then calls `${API_BASE_URL}/api/v1/leads` with the browser's IP (`X-Real-IP` → `X-Forwarded-For`) and user agent (`X-Client-User-Agent`), per the caller contract in `apps/api/AGENTS.md`. `API_BASE_URL` is runtime-only (`.env.example`); in production it is the API on the internal `edge` network. Unset, or the API down, 429 or 5xx: the form shows its "down" copy.
- `/start` is the one blocking route (`instant = false`, no `<Suspense>` hole): a streamed hole needs a script to appear, and this page exists for the visitor without one. It accepts `m` only in the API's masked shape.
- Owner-gated content lives in `src/content/`: `support.ts` (no channel until real ones exist: the support section, the footer column and the Bale nudge stay hidden), `legal.ts` (each legal page `draft` → banner + `noindex`; the enamad seal `null` → no footer slot). The error pages copy their strings in `src/lib/error-copy.ts` (drift-tested) so the catalog never ships to the browser.
- Client islands (`"use client"`) and the error pages never import `cn` or the route table: `tailwind-merge` and the routes cost the shared chunk ~12 KB. Use the written-out class constants (`components/cta/button-classes.ts`, `components/link/text-link-classes.ts`) and take strings as props (there is no `NextIntlClientProvider`).

## SEO and the share card (P6)

- **Metadata** is built once, in `#/lib/metadata` (`siteMetadata`), from the `meta` and `brand` strings, and returned by the layout's `generateMetadata`: title, description, the `fa_IR` Open Graph card, `twitter.card`, and `robots` that say `index` only when `indexable` (`#/lib/site`: `NEXT_PUBLIC_SITE_URL` is `https://raayti.com`). There is no canonical in the layout, because every page would inherit it. Each indexable page sets its own with `canonical(routes.x.generate())` (the home page, and the legal pages through `legalMetadata`). No hreflang.
- **Crawl files**: `src/app/robots.ts` and `src/app/sitemap.ts` are thin wrappers over `#/lib/crawl`. Robots allow everything on the production build and disallow everything elsewhere. The sitemap lists `/` plus each legal page once it is `final` in `content/legal.ts`. `src/app/manifest.ts` is `dir: "rtl"`, `lang: "fa"`, `display: "browser"`.
- **Icons** are the logo slot's placeholder tile: `src/app/icon.svg` (hand-written, the favicon), plus `src/app/apple-icon.png` (180) and `public/brand/icon-512-maskable.png`, both rendered from it by `scripts/render-icons.mjs` (developer-run, Playwright, no image library). Replace all three, and the logo slot, when the owner's logo lands.
- **Structured data**: `#/lib/structured-data` (`siteGraph`) is one `@graph` holding the `Organization`, the `WebSite` and the `SoftwareApplication`, rendered at the top of the home page's `main` through `jsonLdText` from `@raayti/shared/json-ld`. It never has `offers` (C17). `Organization.logo` appears only once `brandFiles.logo512` (`content/brand.ts`) names a real file. The FAQ renders its own `FAQPage`.
- **The share card** is `public/og/home.png`, 1200×630 and ≤ 200 KB, linked as `/og/home.png?v=<hash>` because messengers cache previews per URL. It is a screenshot of the dev-only page `/og-preview` (`notFound()` in production, but still in the route table), taken by `scripts/render-og.mjs`. Run that script against `next dev`, never in a build. It rewrites `src/content/og-image.ts` with the PNG's hash, and `metadata.test.ts` fails if the file and the hash drift apart. The card is DOM only until the owner's R4 art arrives. Persian is rendered by a real browser, never by `next/og`/Satori, which has no bidi.
- **The card's centre square**: WhatsApp's compact preview and Instagram DM's thumbnail crop the centre 630×630 (x 285–915). The logo and the whole H1 must sit inside it (`CARD` in `og-preview/page.tsx`); after every re-render, crop that square and check. The dashboard runs off the left and bottom edges on purpose, its last rows fading out.
- **One image per origin (P7 requirement)**: `indexable`, `siteUrl`, canonicals, `og:image` and the `robots.txt` sitemap URL are inlined at build time from `NEXT_PUBLIC_SITE_URL`. The marketing image is built once per origin and never promoted from staging to production: a staging image on `raayti.com` would serve `noindex, nofollow`, disallow everything and point canonicals at staging, with no error anywhere. `images.yml` passes `NEXT_PUBLIC_SITE_URL=https://$RAAYTI_DOMAIN` (the production environment's `raayti.com`) for the marketing image, and `deploy.sh` (`marketing_origin`) and `deploy/rehearsal/smoke.sh` fail on production when `/robots.txt` contains `Disallow: /` or the home canonical is not `https://raayti.com`.
- The manual half (owner copy sign-off, Rich Results, OG debuggers, messenger previews, Lighthouse) is `docs/launch-checklist.md`.

## Deploy, edge and spin (P7)

- **Image**: `apps/marketing/Dockerfile` (standalone, `PORT=3003`, healthcheck on `/api/health`, `node apps/marketing/server.js`). Build args: `NEXT_PUBLIC_SITE_URL` (required; the image build stops without it), `NEXT_PUBLIC_DEFAULT_LOCALE=fa`, `NEXT_PUBLIC_SIGNUP_OPEN` (default `false`), `RAAYTI_TAG`. Runtime env: `API_BASE_URL` only. `images.yml` builds `raayti-marketing` with `NEXT_PUBLIC_SITE_URL=https://$RAAYTI_DOMAIN` per GitHub environment, so production's image comes from the production environment and staging's never gets promoted (see "One image per origin").
- **Edge**: the `{$RAAYTI_DOMAIN}` block in `deploy/caddy/Caddyfile` proxies the apex to `marketing:3003` with `X-Real-IP {client_ip}` (the lead limiter's key), the CSP from PLAN P7.6 plus `X-Frame-Options: DENY`, `Cache-Control: public, max-age=300, stale-while-revalidate=300` on GET pages except `/start`, `/api/*` and `/_next/*` (Next's own headers stay: `/start` echoes a visitor's number, `/_next/static` is immutable), and a day on `/og/*`, `/brand/*` and the icons. `www.` and a separate shop apex 301 to the apex. The CSP has `'unsafe-inline'` for scripts and styles (Next's inline bootstrap, the JSON-LD, the hero's inline styles); a new third-party origin (the enamad seal) must be added there and to `check-no-third-party.mjs --allow` together. `deploy/rehearsal/edge-layouts.sh` asserts all of it against a stub upstream.
- **Version skew (decision)**: every image has its own `deploymentId` (`RAAYTI_TAG`) and server-action ids, so a document from an older image posts the lead form to an action the new container does not know. Next 16.4 answers it with `x-nextjs-action-not-found: 1`, and the client throws `UnrecognizedActionError` into the nearest error boundary (verified in `next/dist/client/components/router-reducer/reducers/server-action-reducer.js`). Two layers, both kept: (a) the edge's stale window for documents is five minutes, not the plan's day (P7.6), because returning visitors are both who a day-long window serves and who it breaks, once per browser per deploy; (b) `error.tsx` and `global-error.tsx` (the header's lead dialog lives in the layout) call `reloadOnceIfStaleAction` (`src/lib/stale-action.ts`), which reloads the page once for that error, a minute's sessionStorage guard against loops, so a tab left open across a deploy gets the current document instead of a retry that posts the same unknown id. The typed number is lost on that one reload; the form is two fields.
- **Production origin check**: on production `deploy.sh` (`marketing_check` → `marketing_origin`) fails the landing when the apex `robots.txt` disallows `/` or the home canonical is not `https://<domain>`; `smoke.sh` checks the same.
- **The landing never vetoes a release (decision)**: compose runs the image as `raayti-marketing:${RAAYTI_MARKETING_TAG:-${RAAYTI_TAG}}`, and `deploy.sh` gates it after the commerce release is recorded. A broken landing rolls back alone to its previous image and the run exits non-zero; a tag without a marketing image (anything before P7) rolls api, panels and shops while the apex keeps its landing. `deploy/rehearsal/deploy-rollback.sh` rehearses every path against stub docker/curl in seconds.
- **Spin**: `pnpm spin <slug> --with-marketing` / `just spin --with-marketing` runs this app as `next dev` at `https://www.<slug>.raayti.localhost:<caddy>` with a rendered `.env.local` (spin's API, the Caddy host as site URL). Off by default; `pnpm dev:marketing` on :3003 is the spin-free loop. `packages/spin/README.md` explains why an older spin's marketing port comes from 13989–13999.

## Art

Raster art lives in `public/art/` (owner-generated; neutral placeholders until delivered). The prompt for every file is kept in the research plan (`.claude/research/PLAN.md` §5), not in `public/`, so it is never served.
