# `@raayti/lint`

Custom oxlint rules that enforce the repo invariants [`AGENTS.md`](../../AGENTS.md) states in prose.

The rules are plain ESLint-compatible modules. oxlint loads them through the `jsPlugins` entry in [`.oxlintrc.json`](../../.oxlintrc.json); the same modules run under ESLint's `RuleTester` in `tests/`, so a rule can be unit-tested without booting a linter over the whole repo.

## Rules

| Rule | Enforces | Severity today |
|--- |--- |--- |
| `raayti/semantic-tokens` | No raw Tailwind palette utilities (`text-red-600`) outside `globals.css` — use semantic roles. | `error` in `apps/{admin,platform,web,marketing}/src` |
| `raayti/logical-utilities` | RTL-safe logical utilities (`ms-*`, `me-*`, `text-start`) over direction-locked ones. | `warn`; `error` in `apps/marketing/src` (new code, no backlog) |
| `raayti/icons-via-proxy` | Icons come from the `#/icons` proxy, never `lucide-react` directly. | `warn` — see below; `error` in `apps/marketing/src` (off in its `src/icons`) |
| `raayti/no-panel-kit-in-web` | Only the operator panels import `@raayti/panel-kit`: the storefront and the marketing site never do. | `error` in `apps/web/src`, `apps/marketing/src` |
| `raayti/no-direct-sdk-imports` | SDK client factories are called only in an app's `lib/api.ts`. | `warn` |
| `raayti/overlay-open-state` | An overlay's `open` is never always-on (`open` / `open={true}` on a conditionally mounted root) nor derived from a nullable payload (`open={x !== null}`); use `useOverlay()` (bazaar) or `OverlayTarget` (panel-kit). | `error` in `apps/web/src/templates`, `apps/web/src/app/bazaar`, `apps/{admin,platform,marketing}/src` |
| `raayti/field-font-size` | Storefront form fields (`input` / `textarea` / `select`, `…Input` / `…Select` components) never set text under 16px on touch screens — use `text-field`, or scope a denser size with `pointer-fine:`. | `error` in `apps/web/src/templates`, `apps/web/src/app/bazaar` |
| `raayti/no-raw-spinner-icon` | Loading states use the `<Spinner>` component, never a raw `Loader` / `Loader2` / `LoaderCircle` icon. | `error` in `apps/{admin,platform}/src` and `packages/panel-kit/src` |
| `raayti/composer-lazy-boundary` | Composer editor code, `@dnd-kit/*` and `@tiptap/*` are imported only inside `src/composer/editor/**`; everything else renders the lazy mounts (`#/composer/editor/mounts/*`). Type-only and dynamic imports are fine. | `error` in `apps/web/src` (off in `src/composer/editor`) |
| `raayti/panel-heavy-lazy-boundary` | The panels import `recharts` and `@tiptap/*` only in their designated lazy modules (reached through `next/dynamic` / `import()`, and switched off for the rule in `.oxlintrc.json`), so neither lands in a route's first load. Type-only and dynamic imports are fine. The bundle budgets' `forbiddenInFirstLoad` markers check the built result (docs/performance-round-2.md §7.2). | `error` in `apps/{admin,platform}/src`; off in the lazy modules listed in `.oxlintrc.json` (`apps/admin/src/components/charts`, the rich-text editor, the analytics and console plots) |
| `raayti/composer-client-import` | A `"use client"` module outside the lazy editor never imports `@raayti/composer` (it would ship to shoppers). | `error` in `apps/web/src` (off in `src/composer/editor`) |
| `raayti/bazaar-shop-link` | Bazaar links use `ShopLink` (`templates/bazaar/ui/link.tsx`), never the raw `Link` from `#/lib/i18n/navigation` or `next/link`, so routes prefetch on intent through one shared gate instead of on sight. | `error` in `apps/web/src/templates`, `apps/web/src/app/bazaar` (off in `ui/link.tsx`) |
| `raayti/no-raw-internal-path` | Links come from the app's route table (`routes.<page>.generate(params, search)` from `#/lib/routes`, built on `@raayti/shared/routes`), never a path string: a string or template literal starting with one `/` in an `href` (JSX attribute or object property, `{ pathname }` objects included), `router.push` / `replace` / `prefetch`, `redirect`, `permanentRedirect` or `revalidatePath` is flagged, through conditionals, `??` / `\|\|`, `+` and casts. Absolute, protocol-relative, `mailto:` / `tel:`, `#anchor`, query-only `?…` and `/api/…` host routes pass. | `error` in `apps/admin/src`, `apps/platform/src`, `apps/web/src`, `apps/marketing/src` (off in tests) |
| `raayti/no-render-clock` | Server render code of the bazaar (files without `"use client"`) never calls `Date.now()`, `new Date()` or `Math.random()` outside a `'use cache'` scope: the pages are prerendered shells cached per shop, and a clock read there is a 500 on every request to that URL that the build does not catch. Read time on the client (`useNow()`), inside `'use cache'`, or in an editor-only branch with a suppression. | `error` in `apps/web/src/{app/bazaar,templates/bazaar,composer/runtime,lib/page-models}`, `apps/marketing/src` (its pages are prerendered once, so a clock read bakes the build time) |
| `raayti/no-request-api-in-cache` | A shared `'use cache'` / `'use cache: remote'` scope never calls a request API (`cookies`, `headers`, `draftMode`, `connection`, `getLocale`) or the storefront's wrappers around them (`apiServer`, `sessionToken`, `currentTenant`, …): read the value outside and pass it in, so it becomes part of the key. `'use cache: private'` is exempt. | `error` in `apps/web/src` |
| `raayti/public-loader-shape` | The public data layer imports nothing that reads the request (`next/headers`, `next-intl/server`, `#/lib/session`, `#/lib/api`, `#/lib/data`, the ambient tenant), and every cached loader takes `tenant: TenantKey` first. | `error` in `apps/web/src/lib/data/public` |
| `raayti/personal-read-in-hole` | A storefront route component (`page.tsx` / `layout.tsx` default export) never calls a personal loader (`#/lib/account-data`, the session/cart/order/list/alert loaders of `#/lib/data`, the personal page models, `cookies()` / `headers()` / `connection()`) or awaits `searchParams` outside a live hole: wrap it in `ShopperHole` / `LiveHole` (`#/lib/live-hole`). Skipped for a page with its own `loading.tsx` and for a route that exports `instant = false`. | `error` in `apps/web/src/app/bazaar/**/{page,layout}.tsx` and the default template's account and sign-in pages |
| `raayti/no-native-date-input` | No `<input>` / `…Input` with `type="date" \| "datetime-local" \| "time" \| "month" \| "week"` — use `DatePicker` / `DateTimePicker` / `TimePicker` (`@raayti/panel-kit/date-picker`) in the panels or the Composer's `DateTimeField`. A justified exception: `// oxlint-disable-next-line raayti/no-native-date-input -- <reason>`. | `error` in `apps/{admin,platform,web,marketing}/src` |
| `raayti/single-primary-action` | A module renders at most one filled primary button (`variant="primary"`, a conditional branch of it, or `buttonVariants({ variant: "primary" })`) outside overlays — a primary inside a `…Dialog` / `…Sheet` / `…Drawer` / `…Popover` / `…Popup` / `…Menu` / `…Confirm` element or one of its props is that overlay's own. A toned fill (`tone="danger"`) is a confirm, not the page primary. Also reports the deprecated `variant="default"` (renamed `primary`) with an autofix. Two branches that never render together: `// oxlint-disable-next-line raayti/single-primary-action -- <why>`. Spec: `apps/admin/docs/design-system.md` §5, §7. | `error` in `apps/{admin,platform}/src` |
| `raayti/no-primary-in-chrome` | The shell renders no primary at all (no overlay exemption): Customize / View shop and the bell are `ghost`, an empty state's action `secondary`, so the page header's primary is the one loud action. A separate rule rather than an option because no `@raayti/lint` rule takes options. | `error` in the admin top bar, sidebar, mobile nav, account menu and `components/composer/**`, the platform top bar, sidebar and user menu, and `packages/panel-kit/src/empty-state` |
| `raayti/no-token-alpha` | No opacity modifier on a semantic colour token (`bg-muted/40`, `border-border/60`, `bg-success/10`): every tint is its own token (`bg-inset`, `border-border-subtle`, `bg-success-subtle`, `bg-accent-subtle`, …; translucent washes carry their alpha inside the token). Focus halos (`ring-ring/*`, `ring-danger/*`), blur chrome (`bg-card/{80,90,95}`, `bg-background/*`, `bg-popover/95`, `bg-dialog/95`) and overlays on images or the inverse surface (`bg-foreground/*`, `text-background/*`) are allowed. Spec: `apps/admin/docs/design-system.md` §2.8, §7.4. | `error` in `apps/{admin,platform,marketing}/src` and `packages/panel-kit/src` |
| `raayti/one-language-fields` | Admin forms edit shop content one language at a time (`apps/admin/docs/localized-content.md`): no text field pinned to a literal `lang` (`<Input lang="en">`), no field registered under a language-suffixed name (`register("titleEn")`) and no language-suffixed label key (`t("descriptionFa")`, «عنوان (انگلیسی)»). Use `LocalizedInput` / `LocalizedTextarea` or `useLocalizedControlProps()` + `localizedName()` from `#/components/localized`. Only content-field stems match, so an unrelated language option (`t("headerEn")`) never fires. | `error` in `apps/admin/src` |
| `raayti/sheets-through-registry` | A record or sub-task sheet is a URL sheet declared with `defineSheet` in the app's `#/lib/sheets` (typed params, `?sheets=` history, stacking, not-found, the unsaved-changes guard), never a sheet root opened from component state: JSX for `Sheet` / `SheetRoot` / `SheetContent` from `#/components/ui/sheet`, `@raayti/panel-kit/sheet` or `@raayti/panel-kit` is reported, and so is importing `@raayti/panel-kit/sheets` outside the sheets module. A non-record overlay (the mobile nav drawer, a picker's bottom sheet) disables it with a reason. | `error` in `apps/{admin,platform}/src` (off in `src/lib/sheets`, the `ui/sheet` re-exports, the admin design-system showcase and tests) |
| `raayti/no-fa-tracking` | Persian text takes no letter-spacing: no `tracking-*` class (except `tracking-normal`, which resets it) or `[letter-spacing:…]`, no `uppercase` / `lowercase` / `capitalize` / `text-justify`, and no style object setting a `letterSpacing` other than a literal 0 / `normal`. Arabic script is joined, so tracking pulls words apart. | `error` in `apps/marketing/src` |
| `raayti/marketing-violet-scope` | On raayti.com violet means action (`apps/marketing/AGENTS.md`): `{bg,text,border,…}-primary`, `-primary-hover`, `-link`, any `violet-*` step (arbitrary values included) and `brand-purple` appear only in the CTA, text-link, logo, mock and hero modules. `-primary-foreground` and `ring-ring` are not violet-as-brand. The rule reports every violet class; config switches it off where violet belongs. | `error` in `apps/marketing/src`; off in `src/components/{cta,link,brand}`, `src/mocks`, `src/hero` |
| `raayti/orders-listed-scope` | An API module that reads `orders` (`Order.query()`, `.from("orders")` / `.join("orders")`, SQL with `FROM orders` / `JOIN orders`) references the shared predicate that hides the unpaid order of a sales invoice (`listedOrders`, `ORDER_LISTED_SQL`, `ORDER_LISTED_O_SQL`, `orderListedSql(alias)` from `#services/orders/listed_orders`), or carries a suppression that says why that order cannot appear or must be included. Per query: the predicate stands in the same statement, or in the same function when the statement stores the query in a variable (`docs/invoices.md` §4.2). | `error` in `apps/api/app/{controllers,services}` |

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
pnpm --filter @raayti/lint test
```

Prefer `lib/match.js` for anything that scans class strings or import specifiers: `stringScanner` visits real string values (so a match inside a comment cannot fire) and `importScanner` covers static imports, re-exports, and dynamic `import()` in one pass.
