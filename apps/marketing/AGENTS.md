<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# `apps/marketing` — raayti.com

The public landing for the apex `raayti.com`: one Persian, right-to-left, light-only page whose hero is a live DOM recreation of the «دانه و دم» admin dashboard. The implementation contract is `.claude/research/PLAN.md` in the owner's checkout (gitignored research bundle); this file holds the rules that outlive it.

```sh
pnpm dev:marketing                           # next dev on :3003 (not part of the default `pnpm dev`)
pnpm --filter @raayti/marketing test         # routes table, copy hygiene, token drift, contrast
pnpm --filter @raayti/marketing typecheck
pnpm --filter @raayti/marketing build        # heavy: run it alone, never next to another build or Playwright
```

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
- **Tokens are copied, not imported.** `src/styles/tokens.css` (P1) copies the admin's Calm Neutral light palette and semantic layer from `apps/admin/src/styles/globals.css` and names the line ranges it came from; `src/styles/tokens-sync.test.ts` fails when the copy drifts. Marketing-only tokens use the `--mk-` prefix.
- **No `@raayti/panel-kit`** (`raayti/no-panel-kit-in-web`), and no Base UI, Radix, class-variance-authority, TanStack, recharts or `motion` (`eslint/no-restricted-imports`). Components are hand-written Tailwind; button class strings are copied from panel-kit's variants. `motion` is approved but stays out of v1.
- **Violet means action** (`raayti/marketing-violet-scope`): violet classes only in `src/components/{cta,link,brand}`, `src/mocks` and `src/hero` (CTA fills, text links, the logo tile, selection or activity inside product mocks, the hero's floor light and shine). Nowhere else: no violet headings, discs or glows.
- Colours through semantic tokens only; logical utilities only (`ms-*`, `text-start`); icons only through `#/icons`.

## Hero and mocks

- The hero and every product shot are DOM recreations fed by frozen demo data in `src/mocks/demo-shop.ts`: no API call, no clock (the demo's "today" is a constant).
- Inside `[data-admin-mock]` sizes, radii and borders are the admin's own (13px UI, 1px borders) for fidelity.

## Links

Links come from `routes` in `#/lib/routes` (`routes.home.generate()`), never a path string (`raayti/no-raw-internal-path`); `src/lib/routes.test.ts` keeps the table equal to the pages under `src/app/[locale]`. In-page anchors (`#start`, `#faq`) are not routes. The site's own absolute origin comes from `siteUrl` in `#/lib/site`.

## Budgets

Enforced in CI from P7 (`scripts/perf/budgets/marketing.json`): `/` ≤ 150 KB gzip first-load JS, CSS ≤ 50 KB raw, HTML ≤ 60 KB compressed, ≤ 1,500 DOM nodes, lab LCP ≤ 1.8 s on a throttled Pixel 7, CLS ≤ 0.02, and no request leaves `raayti.com` (fonts are self-hosted through `next/font/local`; never Google Fonts).

## Art

Raster art lives in `public/art/` (owner-generated; neutral placeholders until delivered). The prompt for every file is kept in the research plan (`.claude/research/PLAN.md` §5), not in `public/`, so it is never served.
