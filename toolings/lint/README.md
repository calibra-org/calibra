# `@calibra/lint`

Custom oxlint rules that enforce the repo invariants [`AGENTS.md`](../../AGENTS.md) states in prose.

The rules are plain ESLint-compatible modules. oxlint loads them through the `jsPlugins` entry in [`.oxlintrc.json`](../../.oxlintrc.json); the same modules run under ESLint's `RuleTester` in `tests/`, so a rule can be unit-tested without booting a linter over the whole repo.

## Rules

| Rule | Enforces | Severity today |
|--- |--- |--- |
| `calibra/semantic-tokens` | No raw Tailwind palette utilities (`text-red-600`) outside `globals.css` — use semantic roles. | `error` in `apps/{admin,platform,web}/src` |
| `calibra/logical-utilities` | RTL-safe logical utilities (`ms-*`, `me-*`, `text-start`) over direction-locked ones. | `warn` |
| `calibra/icons-via-proxy` | Icons come from the `#/icons` proxy, never `lucide-react` directly. | `warn` — see below |
| `calibra/no-panel-kit-in-web` | `apps/web` never imports `@calibra/panel-kit`. | `error` in `apps/web/src` |
| `calibra/no-direct-sdk-imports` | SDK client factories are called only in an app's `lib/api.ts`. | `warn` |
| `calibra/overlay-open-state` | An overlay's `open` is never always-on (`open` / `open={true}` on a conditionally mounted root) nor derived from a nullable payload (`open={x !== null}`); use `useOverlay()` (bazaar) or `OverlayTarget` (panel-kit). | `error` in `apps/web/src/templates`, `apps/web/src/app/bazaar`, `apps/{admin,platform}/src` |
| `calibra/field-font-size` | Storefront form fields (`input` / `textarea` / `select`, `…Input` / `…Select` components) never set text under 16px on touch screens — use `text-field`, or scope a denser size with `pointer-fine:`. | `error` in `apps/web/src/templates`, `apps/web/src/app/bazaar` |
| `calibra/no-raw-spinner-icon` | Loading states use the `<Spinner>` component, never a raw `Loader` / `Loader2` / `LoaderCircle` icon. | `error` in `apps/{admin,platform}/src` and `packages/panel-kit/src` |
| `calibra/composer-lazy-boundary` | Composer editor code, `@dnd-kit/*` and `@tiptap/*` are imported only inside `src/composer/editor/**`; everything else renders the lazy mounts (`#/composer/editor/mounts/*`). Type-only and dynamic imports are fine. | `error` in `apps/web/src` (off in `src/composer/editor`) |
| `calibra/composer-client-import` | A `"use client"` module outside the lazy editor never imports `@calibra/composer` (it would ship to shoppers). | `error` in `apps/web/src` (off in `src/composer/editor`) |
| `calibra/bazaar-shop-link` | Bazaar links use `ShopLink` (`templates/bazaar/ui/link.tsx`), never the raw `Link` from `#/lib/i18n/navigation` or `next/link`, so routes prefetch on intent through one shared gate instead of on sight. | `error` in `apps/web/src/templates`, `apps/web/src/app/bazaar` (off in `ui/link.tsx`) |
| `calibra/no-render-clock` | Server render code of the bazaar (files without `"use client"`) never calls `Date.now()`, `new Date()` or `Math.random()` outside a `'use cache'` scope: the pages are prerendered shells cached per shop, and a clock read there is a 500 on every request to that URL that the build does not catch. Read time on the client (`useNow()`), inside `'use cache'`, or in an editor-only branch with a suppression. | `error` in `apps/web/src/{app/bazaar,templates/bazaar,composer/runtime,lib/page-models}` |
| `calibra/no-request-api-in-cache` | A shared `'use cache'` / `'use cache: remote'` scope never calls a request API (`cookies`, `headers`, `draftMode`, `connection`, `getLocale`) or the storefront's wrappers around them (`apiServer`, `sessionToken`, `currentTenant`, …): read the value outside and pass it in, so it becomes part of the key. `'use cache: private'` is exempt. | `error` in `apps/web/src` |
| `calibra/public-loader-shape` | The public data layer imports nothing that reads the request (`next/headers`, `next-intl/server`, `#/lib/session`, `#/lib/api`, `#/lib/data`, the ambient tenant), and every cached loader takes `tenant: TenantKey` first. | `error` in `apps/web/src/lib/data/public` |
| `calibra/personal-read-in-hole` | A storefront route component (`page.tsx` / `layout.tsx` body or `generateMetadata`) never calls a personal loader (`#/lib/account-data`, the session/cart/order/list/alert loaders of `#/lib/data`, the personal page models, `cookies()` / `headers()` / `connection()`) or awaits `searchParams` outside a live hole: wrap it in `ShopperHole` / `LiveHole` (`#/lib/live-hole`). Skipped for a page with its own `loading.tsx` and for a route that exports `instant = false`. | `error` in `apps/web/src/app/bazaar/**/{page,layout}.tsx` and the default template's account and sign-in pages |
| `calibra/no-native-date-input` | No `<input>` / `…Input` with `type="date" \| "datetime-local" \| "time" \| "month" \| "week"` — use `DatePicker` / `DateTimePicker` / `TimePicker` (`@calibra/panel-kit/date-picker`) in the panels or the Composer's `DateTimeField`. A justified exception: `// oxlint-disable-next-line calibra/no-native-date-input -- <reason>`. | `error` in `apps/{admin,platform,web}/src` |

Severities and per-directory scoping live in `.oxlintrc.json` `overrides`, not in the rules — a rule never inspects its own file path, which keeps it portable and keeps every exemption visible in one file.

`icons-via-proxy` stays at `warn` because ~145 call sites predate it; that was Biome's severity for the same rule too. Flip it to `error` once the sweep lands.

## Why these are rules and not review

Each one fails silently and late:

- A raw palette utility looks correct until the theme changes under it.
- A physical utility renders fine in English and mirrors wrongly in Persian — the default locale.
- A raw `Loader2` handed the Spinner's `size="sm"` falls back to lucide's 24px and never spins — a big static glyph that only shows while something loads.
- A 14px input looks right on a laptop; on an iPhone, focusing it zooms the whole shop in and leaves it zoomed.
- A dialog mounted as `{editing ? <Sheet open … /> : null}`, or opened with `open={x !== null}` while its body reads `x`, closes with no exit animation or animates out blank.
- A raw `Link` in a product grid asks the server for one render per card the moment the grid scrolls into view.
- A `cookies()` call inside a `'use cache'` loader either fails the render or caches one shopper's data for the whole shop; a cached loader without the tenant in its arguments serves one shop's catalog to another.
- A shopper's orders read in the account page itself turn the cached page into a blocking route: every click into the account waits for the API, and only `next dev`'s overlay says so, on a page someone happened to open signed in.
- A native `type="time"` renders AM/PM and a Gregorian `mm/dd/yyyy` in the laptop's zone — correct-looking to an English developer, wrong for every Persian shop.
- A hand-built SDK client drops `Accept-Language`, so the API answers in the wrong language while the page around it looks right.

None of those throw. They ship.

## Adding a rule

1. Write `rules/<name>.js` exporting `{ meta, create }`. Report through `messageId`, never a raw string.
2. Register it in `index.js`.
3. Add `tests/<name>.test.js` with `valid` and `invalid` cases — cover the near-miss that should *not* fire, not just the hit.
4. Scope it in `.oxlintrc.json` `overrides` with an explicit severity.

```sh
pnpm --filter @calibra/lint test
```

Prefer `lib/match.js` for anything that scans class strings or import specifiers: `stringScanner` visits real string values (so a match inside a comment cannot fire) and `importScanner` covers static imports, re-exports, and dynamic `import()` in one pass.
