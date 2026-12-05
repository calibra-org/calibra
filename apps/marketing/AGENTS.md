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

Visual baselines (`tests/visual.spec.ts`, `@visual`) are generated only by the `Marketing visual` workflow in CI's Linux image, never on a laptop.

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

Enforced in CI from P7 (`scripts/perf/budgets/marketing.json`): `/` ≤ 150 KB gzip first-load JS, CSS ≤ 50 KB raw, HTML ≤ 60 KB compressed, ≤ 1,500 DOM nodes, lab LCP ≤ 1.8 s on a throttled Pixel 7, CLS ≤ 0.02, and no request leaves `raayti.com` (fonts are self-hosted through `next/font/local`; never Google Fonts).

Open for P7 (owner decision): the built CSS is ~109 KB raw against the 50 KB line above (all four chapter shots and the craft band are in). Either raise the budget (as the admin's was, quality over CSS budget) or trim further (chapters 3–4 and the craft band already state their held state once, through `--mk-held` in `tokens.css`; the hero, the DM card and chapters 1–2 still repeat theirs); never strip polish to meet it. Shared first-load JS is also ~1 KB over its 135 KB line in `budgets/marketing.json`. The numbers here and in `budgets/marketing.json` must agree before sign-off: put both to the owner before P7, not after CI fails.

DOM budget, a P5 constraint: after a full scroll the page sits at ~1,477 of its 1,500 nodes (`tests/sections.spec.ts`), and P5 still swaps the FAQ and final-CTA previews for real content. P5 must pay for what it adds (trim a shot's repeated rows first: the map list is already down to four; chapter 3's messages log keeps its three rows, because with two the pre-SMS frame shows a single message over an empty band) or put the question to the owner (whether the line counts server HTML only, ~1,440), never more `data-*` pseudo-element tricks to dodge it.

## Art

Raster art lives in `public/art/` (owner-generated; neutral placeholders until delivered). The prompt for every file is kept in the research plan (`.claude/research/PLAN.md` §5), not in `public/`, so it is never served.
