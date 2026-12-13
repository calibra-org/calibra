# apps/admin

Next.js 16 admin panel for the storefront. App Router, Tailwind v4, next-intl (Persian default + English secondary). Talks to [`apps/api`](../api) via [`@raayti/sdk`](../../packages/sdk); shares the `cn()` helper and locale registry with the storefront through [`@raayti/shared`](../../packages/shared).

**Component library: shadcn/ui** (New York style). The admin uses shadcn primitives for speed and consistency with operator-tooling conventions. The storefront does NOT — it stays Tailwind-only.

## Layout

One admin host for every shop (`docs/multi-workspace.md` §2.1): `dashboard.<domain>/<shop>/…`, one sign-in per browser, the shop in the path.

```
apps/admin/
├── messages/{fa,en}.json        # Persian (default) + English
├── src/
│   ├── proxy.ts                 # nonce CSP, x-admin-url, next-intl locale routing
│   ├── app/
│   │   ├── [locale]/
│   │   │   ├── page.tsx                  # resolver: last-used shop (if still a member) → only shop → /shops
│   │   │   ├── login/ forgot-password/ reset-password/   # account sign-in, `?next=` sanitised
│   │   │   ├── invite/[token]/route.ts   # token → httpOnly cookie → 303 /invite (token never in the address bar)
│   │   │   ├── invite/page.tsx           # accept-invite card (ready / mismatch / attach email / register)
│   │   │   ├── (account)/                # outside any shop: header + account menu, no sidebar
│   │   │   │   ├── shops/page.tsx        # memberships, pending invitations, the cap meter
│   │   │   │   ├── shops/new/page.tsx    # create shop (verified phone first)
│   │   │   │   └── account/page.tsx      # profile: name, language, email/phone change, password
│   │   │   └── [shop]/
│   │   │       ├── layout.tsx            # membership check (404 / unavailable page)
│   │   │       ├── page.tsx              # → /<shop>/dashboard; a bare page path → last shop
│   │   │       ├── [...rest]/page.tsx    # bare deep paths (`/orders/12`) → last shop, else 404
│   │   │       └── (authenticated)/      # the shop shell: ShopProvider, sidebar + switcher, top bar
│   │   └── api/
│   │       ├── admin/[shop]/[...path]    # BFF: bearer from the cookie, X-Raayti-Tenant from the path
│   │       ├── staff/[...path]           # account-level BFF (allowlisted paths only)
│   │       ├── transmit/[shop]/…         # SSE per shop
│   │       ├── composer/[shop]/launch    # Composer handoff
│   │       ├── impersonate               # console "log in as" landing
│   │       └── signup-handoff            # signup → session, with the login-CSRF interstitial
│   ├── components/               # ui/ (shadcn primitives), Sidebar, Topbar, AccountMenu, nav/shop-switcher, …
│   ├── lib/
│   │   ├── i18n/                 # routing, navigation (shop-aware wrappers), shop-paths (pure rules)
│   │   ├── shop/                 # ShopProvider, capabilities, landing resolver, shop-storage keys
│   │   ├── session-cookies.ts    # the one writer of every cookie
│   │   ├── bff.ts                # proxy rules: path re-encoding, CSRF, staff allowlist
│   │   ├── csp.ts                # the nonce CSP
│   │   └── queries/              # TanStack Query hooks + the same-origin client
│   ├── test/shop-fixture.tsx     # `TestShop` / `testShopValue()` for component tests
│   └── styles/globals.css
├── tests/e2e/                    # Playwright (support.ts: `inShop`, `login`; auth.setup.ts: saved sessions)
└── playwright.config.ts          # baseURL = the admin host
```

**E2E sessions.** The API allows five staff sign-ins a minute per IP and per email, so specs never sign in per test: the `setup` project (`tests/e2e/auth.setup.ts`) signs each account in once (reusing a still-valid session from an earlier run) and every spec starts from it (`OWNER_STATE` by default, `TEAM_STATE` in `multi-shop.spec.ts`, `SIGNED_OUT` for a signed-out browser). Node cannot resolve a spin's multi-level `*.localhost` names, so `tests/e2e/localhost-loopback.ts` sends them to `127.0.0.1` in the runner, as Chromium does; the spin's edge URLs (`pnpm -s spin url <slug> admin|api|mailpit`) work for `BASE_URL`, `ADMIN_API_BASE_URL` and `MAILPIT_URL`.

## shadcn conventions

- **Add components via the CLI**: `npx shadcn@latest add <name>` (e.g. `add dialog`, `add sheet`, `add dropdown-menu`). The CLI writes into `src/components/ui/` and resolves `cn` from `#/lib/utils`. The first run may ask about Tailwind v4 — accept the v4 setup.
- **`cn` is centralised**: `src/lib/utils.ts` re-exports `cn` from `@raayti/shared` so workspace tailwind-merge config stays single-sourced. Never let the CLI redefine `cn` locally.
- **HSL CSS variables**: `globals.css` uses the canonical shadcn HSL token set (`--background`, `--foreground`, `--card`, `--primary`, …) plus the sidebar group. Don't add OKLCH or oklch-style tokens — shadcn components assume HSL.
- **Dark mode**: `useThemePreference` (`#/lib/use-theme-preference`) holds Light / Dark / System (the default); the account menu and the signed-out pages' `ThemeToggle` both use it. Explicit choices set `.dark` on `<html>`; System renders `data-theme="system"`, which `globals.css` resolves via `prefers-color-scheme` so first paint is right with no boot script. Use `dark:` utilities and `@variant theme-dark` for token blocks — never a bare `.dark` selector, which misses the System branch.

## App conventions

- **Path alias.** `#/*` resolves to `src/*`. Always import `cn` from `#/lib/utils` (the shadcn convention) — internally it re-exports from `@raayti/shared`.
- **Locale-aware navigation.** Always import `Link`, `redirect`, `useRouter`, `usePathname`, `getPathname` from `#/lib/i18n/navigation`. Never the bare `next/link` / `next/navigation` equivalents.
- **Links come from the routes table; never write a path string.** `routes` in `#/lib/routes` holds the shop pages, written **shop-relative** (`routes.orders.list.generate()` is `/orders`); the navigation wrappers put the current shop in front (`/aurora/orders`) and `usePathname()` strips it again, so no call site spells the shop. `accountRoutes` holds the pages outside any shop (login, `/shops`, `/account`, `/invite`): link to them with `AccountLink` / `useAccountRouter()`. Server code passes the shop explicitly: `getPathname({ href, locale, shop })` (`shop: null` for an account page). A link into another shop is a full navigation through `crossShopHref(slug, path, locale)`, never a client `Link`. `shopRoutes` (`#/lib/shop-routes`) + `absoluteHref` are storefront links; `raayti/no-raw-internal-path` enforces the rule, and `src/lib/routes.test.ts` keeps both tables equal to the app's pages. A query-only `?sheets=` link is `sheetsHref(stack)`; a page link that opens a sheet passes `{ sheets: [...] }` in its search.
- **`setRequestLocale(locale)`** at the top of every server component under `[locale]` (page, layout). Required by next-intl's static optimization.
- **Component tests render inside a shop.** Anything that calls `useShop()` / `useShopSlug()` (every mutation hook) needs `<TestShop>` from `#/test/shop-fixture` around it; `testShopValue({ role, capabilities: testCapabilities([refused]) })` sets up a gate.
- **Persian default.** `localePrefix: "as-needed"` keeps `/aurora/dashboard` etc. as Persian routes; English lives under `/en/aurora/dashboard` (the locale comes before the shop). Update `messages/fa.json` first; treat English as a translation.
- **RTL is automatic.** Tailwind v4 logical utilities (`ms-*` / `me-*` / `text-start`) flip per direction; never hand-write `mr-2` / `pl-4`.
- **Server SDK clients come from `lib/api.ts` only** (the `no-direct-sdk-imports` rule): `apiServer(shop?)` for the cookie session, `staffAuthApiServer(locale)` for sign-in and other pre-session calls (it forwards the browser's IP to the API's per-IP limits), and `bearerApiServer({ token, locale, shop })` for a bearer already in hand (a just-issued session, an impersonation token, the membership check in `auth.ts`).
- **A server action that writes or clears cookies redirects itself.** Next re-renders the current page in the same response when an action touches cookies, so a page whose content depends on that cookie (the invite page, an impersonated shop) unmounts before a client effect could navigate to a returned path. Call `redirect()` after the cookies are written (see `registerAndAcceptAction`, `stopImpersonationAction`).
- **API calls forward locale.** Use `apiServer()` in server components — it reads `useLocale()` and passes it to `createApiClient` as the `locale` option, which the SDK sends as `Accept-Language`. Localized error messages and validator output flow back automatically.
- **Typed admin client.** `(await apiServer()).admin` is an `openapi-fetch` client typed against `admin.v1.yaml`. Paths, params, request bodies, and response shapes are all inferred — `await api.admin.GET("/api/v1/admin/orders/{id}", { params: { path: { id } } })`. Pull schema types via `AdminSchemas["schemas"]["…"]` from `@raayti/sdk` when you need to name a response shape. Non-2xx responses throw `BackendError`.
- **Server-rendered page data goes through `lib/server-repos.ts`.** Server pages never call `apiServer()` directly — they import `listProducts`, `getOrder`, etc. from `#/lib/server-repos`. Those functions call the SDK and adapt the response into the camelCase view types in `#/lib/types`. When a server-rendered screen needs a new endpoint, add a function to `server-repos.ts` rather than putting the SDK call in the page.
- **Client-side reactive data goes through `lib/queries/`** (TanStack Query). The dashboard fetches client-side so each widget streams in independently with its own skeleton and Refresh button. Hooks live in `lib/queries/<resource>.ts` and call the same-origin proxy at `/api/admin/...` (see below) — never the AdonisJS origin directly, and never the SDK from the browser. The `QueryClientProvider` is mounted by the shop shell (keyed by the shop, so a switch starts a fresh cache) and by the `(account)` layout; the login page stays out of the React Query bundle.
- **Every new list page composes its server query as a `TableViewQuery`** via [`#/lib/table-view`](src/lib/table-view) — the FE twin of the server primitive. Build one `TableViewQuery` object from the toolbar state (sort, facets, date chips), pass it to the list-query hook (`useOrdersList`, `useCustomersList`, …) which forwards it to the SDK as `filter[]=field:op:value&filterOr[]=…&sort[]=field:dir&page=&limit=`. The date-picker primitive plugs in via `dateFilterValueToTableViewFilter(field, value)`. Don't reach back to per-facet param-keys on the SDK — the unified grammar is the contract.
  - Use server-repos when the data shapes the initial paint (SEO, no-flash render, server-only secrets).
  - Use `lib/queries/` when the widget benefits from focus revalidation, a manual refresh, or per-widget loading states.
- **Same-origin proxies (BFF).** The browser never holds a bearer. `src/app/api/admin/[shop]/[...path]/route.ts` reads the session cookie server-side and forwards to `/api/v1/admin/<path>` with `Authorization: Bearer act_…`, `X-Raayti-Tenant: <shop>` from the path, and `Accept-Language`; every method is proxied, and a mutation must echo the CSRF cookie in `X-CSRF-Token` (double submit). Path segments are decoded and re-encoded (`safeUpstreamPath`), so `..%2F` can never climb out of the admin prefix. `src/app/api/staff/[...path]` does the same for the account-level paths in `isAllowedStaffPath` only (profile, invitations, shop creation, re-auth); sign-in, sign-out, the handoff and impersonation have their own actions and routes. Client code builds URLs with `adminProxyUrl(path, query, shop)` / `staffProxyUrl` from `#/lib/queries/api-client`, never by hand.
- **Mutations capture their shop.** Every `apiMutate` / `apiUpload` names `shop` explicitly: a hook reads `const shop = useShopSlug()` when it renders and passes it, so a settle-then-persist flush that lands after a switch still writes to the shop it was made in (`requireExplicitShop` throws otherwise). Reads may use the active shop `ShopProvider` sets.
- **Browser storage that names records is per shop.** Recent picks, the media picker's folder, a tracked export: key them with `shopStorageKey(base)` (`#/lib/shop/shop-storage`). View preferences (columns, density, open sidebar groups) stay global. The query cache's IndexedDB store is per origin, account and shop (`queryStoreName`), and sign-out deletes them all.
- **Auth is one global account session.** `loginAction` posts to `/api/v1/staff/auth/login` and writes the session cookie (`{ token, accountId, email, displayName }`, httpOnly, host-only, `SameSite=Lax`, `__Host-` names in production) plus a script-readable CSRF cookie, all through `#/lib/session-cookies`. The shop shell calls `requireMembership(locale, shop)` (`GET /admin/membership` + `GET /staff/me`): a non-member and an unknown shop get the same 404, a suspended or archived shop the unavailable page. A background 401 sends the browser to `/login?next=…`; a 404 `E_TENANT_NOT_FOUND`, 403 `E_ROLE_REQUIRED` or 503 `E_TENANT_UNAVAILABLE` reloads once a minute at most so the server decides again (`queryErrorAction`). Console impersonation lives in its own cookie, used only on its pinned shop's paths, so it never replaces the person's own session. A server guard's 401 goes through `/api/session/expired` (`redirectToSignInAgain`), which clears the refused cookie first: a server component cannot, and the sign-in page bounces a browser with a working session cookie back to `next`. Every sign-out revokes a live impersonation on the API (`revokeImpersonation`) before clearing its cookie. Any member, staff included, leaves a shop from `/shops` (the team page is admin-only). Dev logins: `team@raayti.dev` (owner of aurora, admin of mehr, staff of kasra) and each shop's owner (`admin@bulk.raayti.dev` on aurora, `admin@<slug>.raayti.dev` elsewhere), all `Passw0rd1!`.
- **Role gates come from the API's capabilities, never a role check.** `useShop().capabilities` (from `GET /admin/membership`) drives everything: nav links and settings tabs declare a `capability` and `useGatedNav()` drops the ones the member lacks; a control the member can see but not use is disabled with the reason (`useRefusal(capability)` → `Roles.requires`); a gated page calls `requireCapability(await shopCapabilities(locale, shop), "…")` server-side, which renders `(authenticated)/not-found.tsx` (a plain "page not found" inside the shop chrome, the same as a missing record). The matrix itself lives in `apps/api/app/authz/capabilities.ts`; nothing in the admin restates which role holds what.
- **CSP.** `proxy.ts` mints a nonce per page request and sends `contentSecurityPolicy(nonce)` (`#/lib/csp`): nonce + `strict-dynamic` scripts, no `object`, `base-uri 'none'`, `frame-ancestors 'self'`, `form-action 'self'`. One origin holds every shop's session, so never add an inline script without the nonce, and never render API HTML without the sanitiser.

## Design system: one primary per view

The look of this panel — tokens, type scale, density, the action hierarchy and component rules — is specified in [`docs/design-system.md`](docs/design-system.md). The rules that bite while writing code:

- **`<Button>` defaults to `secondary`.** A filled violet button is written `variant="primary"` on purpose, and a view has at most one (`raayti/single-primary-action`; overlays are their own scope). The top bar, sidebar and empty states hold none (`raayti/no-primary-in-chrome`). The dev-only `PrimaryActionAudit` warns in the console when a rendered view shows more than one.
- **Every page header is `PageHeader`** (`#/components/PageHeader`): `title`, `subtitle`, `back`, `help`, `badges`, `overflow`, `actions` (secondary, `sm`) and the single `primaryAction` (`variant="primary" size="sm"`), last at the inline end. A workbench swaps its primary with the inspector commit instead of showing two.
- **Text sizes are the scale** (`text-micro` 11, `text-meta` 12, `text-ui` 13, `text-body` 14, `text-heading` 16, `text-page` 18, `text-kpi` 22), not `text-sm` / `text-2xl`. Accent text is `text-link`, never `text-primary`; selection is `bg-selected`, never a ring.

## Overlays driven by a target

A dialog, sheet, alert or confirm that opens for *something* (a row being edited or deleted, a request, `"new"`) MUST mount through `OverlayTarget` from `@raayti/panel-kit`. Never write `{target ? <XDialog open … /> : null}`, never drive `open={target !== null}` while the content reads `target?.name`, and never put a `key` on an overlay root (or a wrapper around it) computed from live state.

```tsx
<OverlayTarget target={editing} identity={(row) => row.id}>
    {(row, { open }) => <TaxClassDialog open={open} taxClass={row} onClose={() => setEditing(null)} />}
</OverlayTarget>
```

It renders nothing before the first open, keeps the overlay mounted with the last target while it animates out, remounts once per opening so forms re-seed, and (with `identity`) remounts when another target is swapped in while open. It owns the React key and derives it only from the frozen target, so a param or state that clears on close can never remount the root mid-exit. Plain boolean overlays (`open={helpOpen}`) stay as they are. This is for dialogs and confirms: sheets are URL sheets (next section), whose stack has its own frozen layer.

## Sheets

**A record or a sub-task view is a URL sheet; a confirmation is not.** Every sheet that shows a record (a deal, an order, a review, a product's quick edit, a media item, a taxonomy term, a shipping method) or a sub-task (add deals, test a coupon, set an expiry, edit a product's choices or one version, create a customer) is a layer in the `?sheets=` stack, declared with `defineSheet` from `#/lib/sheets`. Opening pushes a history entry, so Back closes the top sheet, Forward reopens it, leaving the page and coming Back restores the whole stack, a reload or a shared link restores it, and sheets stack (a review's product opens above the review). Confirm dialogs, small menus, a picker's popup and the mobile nav stay local overlays. `raayti/sheets-through-registry` reports a sheet root (`Sheet` / `SheetRoot` / `SheetContent`) rendered outside `src/lib/sheets`; a non-record overlay disables it with a reason. Design note and full API: [`packages/panel-kit/src/sheets/README.md`](../../packages/panel-kit/src/sheets/README.md).

Adding one:

1. Add the id to `SHEET_IDS` (`src/lib/sheets/ids.ts`, dotted kebab: `deals.detail`) and the definition to `SHEETS` in `src/components/sheets-catalog.ts` (a missing entry is a compile error; `sheets-catalog.test.tsx` round-trips every one and renders its URL and not-found states).
2. Declare it in a small `*-sheet-definition.tsx` next to the view, so openers never import the content:

    ```tsx
    export const dealSheet = defineSheet({
        id: "deals.detail",
        params: sheetParams.id(),          // or .create() (~new), .idOrNew(), .key(), .custom({ parse, serialize, example })
        scope: "page",                     // "global" only if it must open over ANY page
        load: () => import("./deal-sheet"),
        exportName: "DealSheet",
        shell: { width: "35rem", withCloseButton: false, className: "overflow-hidden p-0" },
    });
    ```

3. Mount the host: a `page` sheet is mounted by each page that opens it (`<dealSheet.Host />`, with page-only state as props, e.g. `<reviewDetailSheet.Host rows={rows} onApprove={…} />`), and its message namespaces ship with that page. A `global` sheet goes in `GLOBAL_SHEETS` (`src/components/sheets-global.ts`, mounted by `SheetsHost` in the layout) and its namespaces in `ADMIN_SHELL_MESSAGES`; keep that list short (the order preview, taxonomy terms, the new-customer form).
4. Write the content without a sheet root: read `dealSheet.useParams()`, load the record, render `<SheetLoading />` while it loads and `<SheetNotFound />` on a 404, then the header (`SheetBackButton` at its start, a `SheetTitle`) or `SheetFrame title description footer`. Annotate the export's return type (`: ReactNode`): the definition's types read the module, and an inferred return type that reads the definition back is a cycle.
5. Open it with typed helpers: `dealSheet.useSheet().open({ id })` from a row, `dealSheet.useOpen()(params)` from anywhere (inside a sheet it stacks above the caller; `{ mode: "push" }` stacks on top of everything), `SheetLink to={dealSheet.entry(params)}` for a real link, `routes.x.generate(undefined, { sheets: [dealSheet.entry(params)] })` for a link from another page.
6. Prev / next: the list calls `dealSheet.usePublishSequence(rows.map(({ id }) => ({ id })))`, the content reads `dealSheet.useNeighbours()` and steps with `useOpen()(next, { mode: "replace" })` (a history replace, so Back leaves the sheet). Keyboard steps listen only while `useIsTopSheet()`.
7. Forms: wrap them in `<SheetGuard when={isDirty}>` (or `useSheetRecordGuard(record.guard)` with `useRecordForm`), close with `useCloseSheet()` — `close()` asks while dirty, `close({ discard: true })` after a save or an explicit «انصراف». Use `useSheetScrollMemory()` on a custom scroll body and `useSheetViewState(key, initial)` for a tab, so a restored sheet comes back as it was.

## Picking products

Every place a product is chosen uses `ProductPicker` (`#/components/business/product-picker`, see its README), never a combobox of its own: `value` / `onChange` for a set of ids (`display="sortable"` when order matters, `"none"` when the host lists the selection itself), `mode="add"` + `variations` for order lines. It searches `GET /admin/products/picker` (ranked, Persian-aware, typo-tolerant), keeps a fixed popover box and 64px rows so nothing shifts, and disables rows with a reason (`unavailable`, e.g. `useOrderLineAvailability` for sold-out lines).

## Picking icons

Picking an icon uses `IconField` / `IconPicker` (`#/components/icon-picker`, see its README); never build another. Pass `suggestions`, `categories` and a `recentKey` of your own; the catalogue and its rules are `@raayti/shared/icon-catalogue`.

## Assigning categories, brands and tags

Every place a record gets categories, a brand or tags uses `TaxonomyField` (`#/components/business/taxonomy-field`, see its README): `CategoryField` / `BrandField` (`mode="single"` for one) / `TagField` bound with `value` / `onChange`, never a combobox of its own. Chips show the path and open the term's `?sheets=taxonomy.detail~<kind>:<id>` sheet (`linkToSheet={false}` inside a modal); rule-like values pass `emptyMeansAll`. A host with its own trigger (a filter chip, the parent picker) uses `TaxonomyPicker`; tree, search and token rules live in the pure `taxonomy-model.ts`.

## Localized content: one language at a time

Forms edit shop text (titles, names, descriptions, SEO) in ONE language, the editing language from `useEditingLocale()` (`#/components/localized`; the shop's main language, `fa` today, never hardcoded). Never put «عنوان (فارسی)» beside «عنوان (انگلیسی)»: bind the field with `LocalizedInput` / `LocalizedTextarea` or `useLocalizedControlProps()` + `localizedName()`, seed it from the API's `translations` (never the `Accept-Language`-resolved string), label it without the language, and send only the editing language on save (a replace-semantics API gets the other languages back as stored, never `null` or `""`). Lists show the main language. Model, save rule per API and the future «زبان ویرایش» switcher: [`docs/localized-content.md`](docs/localized-content.md). `raayti/one-language-fields` and `lib/i18n/one-language-labels.test.ts` guard it.

## Ordering is drag and drop

Any setting that controls display order is set by dragging rows via `<SortableList>` (`#/components/ui/sortable-list`) — or `DataTable`'s `sortable` prop, which wraps it — **never** a numeric "order" / «ترتیب» field, column or input. Persist with `useSortableOrder` (`#/lib/queries/use-sortable-order`: optimistic, settle-then-persist, rollback + toast) feeding a reorder mutation that posts every id in its new order to the resource's `POST …/reorder` endpoint (`#services/reorder_service` on the API: contiguous positions, tenant-checked, no-op when unchanged). Keep the DB column; drop the field from forms.

## Third-party providers show their logo

Third-party providers (payment gateways, SMS providers, carriers, any integration a screen names) always appear with `<ProviderLogo>` from `#/components/ui/provider-logo` beside the name: list rows, cards, detail headers, segmented controls, select options, filter options. Pass the provider's machine code (`gateway.code`, the SMS driver id, a delivery's `provider`). The logo is decorative next to visible text; pass `alt` only when it stands alone. Raayti's own options (COD, bank transfer, the platform account, the mock gateway) resolve to icons, and unknown codes render a monogram, so it is always safe to render.

A new integration adds its official logo to `packages/shared/src/provider-logos/logos/` (the one registry the panels and the storefront share), a row in `logos/SOURCES.md` (source URL and retrieval date), and an entry in `packages/shared/src/provider-logos/index.ts`. Logos are bundled locally. Never hotlink a provider's asset or add a `next/image` remote pattern for it.

## Lists and count tabs never shift

- **List queries use `useListQuery`** (`#/lib/queries/list-query`) instead of `useQuery` — every list, table, leaderboard or report whose key changes with tab / filter / sort / page / search. It bakes in keep-previous-data, so a switch keeps the old rows (and every count on the envelope) on screen while the next page loads; pass `isPlaceholderData` to `DataTable`'s `isRefetching` to dim them. Skeletons (`isLoading={isPending}`) only show on the very first load. Lists that belong to one record pass `scope: id` so another record's rows are never borrowed. Never use it for single-record / detail queries or settings.
- **Load more = the next page, via `useInfiniteListQuery`** (`#/lib/queries/infinite-list-query`). A "Load more" button or scroll sentinel calls `fetchNextPage()`, which requests `page=N+1` at a fixed page size and appends it. **Never grow `limit`** (`setLimit(current + PER_PAGE)` re-downloads every loaded row on each click and 422s once it passes the API's `limit` maximum of 100). The helper gives you flattened, id-deduped `items`, `total`, `hasNextPage`, `isFetchingNextPage` (the button's spinner — no `previousLimit` refs) and the same keep-previous no-flash switch as `useListQuery`; the filters are the query key, so a filter change restarts at page 1 with no manual reset. Mutations patch the cached pages with `patchInfiniteLists` / `restoreInfiniteLists` and then invalidate. `infinite-list-query.test.tsx` and `views/media/media-view.test.tsx` guard this.
- **Links into a list come from its route** (`#/lib/routes`, a `defineListRoute`): `routes.products.reviews.generate(undefined, { filter: [scopeFilter("product_id", id)] })` speaks the list's own grammar (and `extras` for a list's declared params, e.g. `/products`' `category`). Never hand-write `?product=` / `?customer_id=` style params: a list silently ignores what its grammar doesn't declare and shows everything. Each list translates its old params once on load with `useLegacyListParams` (replace, not push). `list-links.test.ts` scans `src/` for hand-built list links.
- **A record scope is shown, not implied.** A list narrowed to one record (one product's reviews, one customer's or coupon's orders, one tax class's rates, one category's / brand's / tag's products) renders `<ListScopeBar>` (`#/components/list-scope`) between the header and the tabs: the kind, thumbnail, the record's name linking back to it, the scoped total and «نمایش همه». The header title and back arrow name the scope, the status-tab counts are scoped (the counts endpoints take the list's `filter[]`), the scope is never a toolbar chip or a filter-panel facet, «پاک کردن همه» keeps it, and an empty scoped list says so in the record's words with the next step. Ordinary filters show as removable chips under the toolbar (`DataTableToolbar chips={…}`, the same `buildFilterChips` array the grid's empty state gets).
- **Count tabs use `<CountTabs>`** (`#/components/CountTabs`), built on panel-kit's `TabCount` + `useStableCounts`. The count slot is always rendered (muted placeholder until known), counts are remembered across refetches, and active / inactive triggers share one font weight and padding. **Never conditionally render a count badge** (`count !== undefined && …`) — use `TabCount` for any other count chip. `CountTabs.test.tsx` guards this.
- **Tables keep their height across switches.** Both `DataTable`s run panel-kit's `useStableHeight`: while `isRefetching` the rows area is frozen at its height, it eases to the new height when the rows land (instant under reduced motion), keeps a full page's height while `meta.total` exceeds one page (so the pager stays put on a partial last page), and a switch that lands empty keeps the height it replaced. The body is keyed by the settle generation, so rows shared by both views mount fresh instead of sliding. Feed it by passing `isRefetching={isPlaceholderData}` (and the simple `DataTable`'s `page` for paginated lists). A hand-rolled list wraps its table *and* empty state (never the pager) in `<StableHeight busy page hold>` and renders rows through `SettledTableBody`; pass `settle="slide"` when the pager sits outside any clipping card, so it glides by `transform` instead of the frame easing. `stable-height.test.tsx` guards this.

## List pages fill the viewport

A list / table / grid page (products, orders, reviews, media, the taxonomy workbenches, …) renders its root as `<FillPage>` from `@raayti/panel-kit` instead of a `<section className="flex flex-col …">`. On a screen at least `md` wide and 40rem tall, `<main>` stops scrolling (it switches to a flex column through `:has([data-fill-page])`) and the page gets exactly the height left under the banner and top bar: title, tabs and toolbar keep their natural height, the table card takes the rest, the rows scroll inside it under a sticky header, and the pager stays pinned at the card's foot. There is one vertical scrollbar, and it belongs to the table. Below that size the page scrolls as a document.

- **The grid does it for you.** `DataTable` (data-grid) and the simple `DataTable` carry the fill classes; make them a **direct child** of `<FillPage>`. A wrapper in between breaks the flex chain — give it `fillGrowClass` or drop it. Any other growing child (a card around a hand-rolled list) uses `fillGrowClass`, its scroller `fillScrollClass`, a `StableHeight` frame `fillFrameClass`. A hand-rolled scroller is also `relative`: otherwise an absolutely positioned descendant (an `sr-only` cell) resolves against `<main>`, escapes the scroller's clip and makes `<main>` scroll too. A broken chain degrades to page scroll, never to clipped content.
- **Short lists keep the full card.** The card always fills the height (empty space under three rows), so the pager sits in the same place on every page and page size. `StableHeight` still freezes / eases the rows while a view loads; in fill mode its reserved floor is overridden because the flex height already keeps the pager still. A list with zero rows keeps the full card too: the empty state centres in it, the pager hides and the grid never scrolls sideways (owner's call, 2026-12-03).
- **The bulk bar docks in the card**, just above the pager, instead of floating over the viewport.
- **Documents keep page scroll.** Dashboards, analytics reports, settings forms, detail pages and wizards stay plain pages — never wrap them in `<FillPage>`.
- **All rows in a table share one height, and it fits the content.** The height is the density (`comfortable` / `cozy`, the default / `compact`) times the table's line count: one-line tables are 52 / 44 / 36px, and a table with any two-line cell is 64 / 56 / 48px for **every** row. The line count comes from the column definitions, never a per-page class: a data-grid column that stacks a primary line over a muted second line (name + SKU, price + old price, start + end date, count + bar) declares `meta: { lines: 2 }`; a simple `DataTable` column declares `lines: 2`. A visible two-line column makes the table two-line (`tableRowLines`); hiding it drops back. Each cell's content sits in a clamp (36px one-line, 28px compact one-line, 40px two-line) inside a type scope that runs `text-ui` on an 18px line and `text-meta` on 16px, so a two-line stack is 34px and centres in its row. Every cell kind (text, stacks, pills, switches, thumbnails, action buttons) is vertically centred on the row's middle; don't add top alignment or per-cell `leading-*`. Text is one line with `truncate` and a `title`; two lines is the most a cell holds. Long text — a review body, a note, a message — shows as a one-line excerpt, and the full content opens in a detail sheet on row click (`onRowOpen`): a URL sheet (§ Sheets) like the reviews detail sheet.
- **Pinned and hover-revealed cells use the row's surface.** The row paints an opaque `bg-card` (or `bg-selected`) with the translucent hover / focus tint as a background *image*; pinned cells inherit both (`bg-inherit [background-image:inherit]`), and their scroll fade inherits the cell's paint through a mask. Never give a pinned or reveal cell its own `bg-card` or a fade from a fixed token: it shows as a white block on a hovered or selected row.
- **One table header, with column separators** (owner, 2026-12-03: the bare header read "barebone"; this replaces the earlier no-band / no-ticks rule). Grid, simple `DataTable`, panel-kit `Table` and every hand-rolled table render their header cells through panel-kit `TableHead` (`TABLE_HEAD_CLASS` for the label, `table-head.css` for the paint, keyed on `data-slot="table-head"` and imported by both panels' `globals.css`; one CSS rule instead of kilobytes of repeated arbitrary classes, which broke the CSS budget); never a raw `<th>` with its own classes (only the print documents keep theirs; `table-header.test.tsx` scans for them). Anatomy, all painted on each `<th>` so it survives a sticky header and a pinned cell: an opaque tinted band (`--table-header`), a 1px `--table-rule` at its foot, a 1px `--table-separator` tick on each cell's inline-end edge inset to half the band's height (none after the last cell; it flips under RTL and sits exactly where the resize handle grabs), `text-meta` 500 labels in `--table-header-foreground`. The body gets **no** vertical separators: the header's ticks already mark the columns, and ruling every row would turn a hairline list into graph paper and fight the pinned-edge shadows. Height follows the density: 44 / 40 / 32px (`DENSITY_CLASSES[density].head`).
  - **Interactive headers** put label and glyph in one control with `TABLE_HEAD_TRIGGER_CLASS` + `data-table-head-trigger`: its hit area stretches over the whole cell, the band steps to `--table-header-hover` under the pointer, keyboard focus draws an inset `--ring` outline around the cell, and `title` says the state. The sorted column's arrow (`tableSortGlyphClass(true)`) always shows beside a high-text label; a sortable column's neutral double arrow and a menu-only column's chevron appear on hover or focus (always on touch). The cell carries `aria-sort`. In a grid, this trigger opens the column menu (sort, move, pin, fit / reset width, hide).
  - **Alignment.** A column that end-aligns its figures end-aligns its header too (`text-end` on a simple column or `TableHead`, `meta.align: "end"` in the grid, which sets both); the glyph then sits before the label so the label meets the figures.
  - **Resize** (grid): an 8px handle on the inline-end edge. Hovering the header draws that edge full-height in `--border-strong`, the handle itself thickens it to 2px `--control` with a `col-resize` cursor, and only keyboard focus or a live drag draws it in `--ring`. Select and actions columns don't resize (the select column's old 6px violet hover slab, right beside the select-all checkbox, is the likeliest source of the stray inline-start bar the owner saw). Pinned header cells only add `sticky` and the edge shadow; never a fill of their own.

## Pages sit in a content column

On a very wide screen a page doesn't stretch: it is centred in a column no wider than `--content-max` (96rem, 1536px) for documents (dashboard, analytics, settings, record pages, design, templates) or 112rem (1792px) for list / grid pages (any page with a `<FillPage>`), and the canvas fills the rest. Owner's call, 2026-12-03 ("a big width container to avoid this much stretching"). The rules live in panel-kit `content-width`: `content-width.css` (the token, the shell, the fill-page cap; both panels import it) and `content-width-options.css` (the opt-outs and the `bleed-*` utilities; the admin imports it, the console not until a console page needs it, because its CSS budget is tight). `content-width.test.ts` guards the token, the wiring and the opt-out.

- **The shell does it, once.** `<main>` carries `contentShellProps` and `px-4` (phones); from `md` an unlayered rule owns its inline padding (it beats any `md:px-*`): the 24px gutter or half of what the cap leaves, whichever is larger. There is no wrapper element, so the fill-page flex chain, sticky offsets (`--record-header-height`, the analytics toolbar's `-top-4`) and `min-h-full` pages see the same `<main>` as before, and the scrollbar stays at the window edge. Below the cap nothing changes: phone, tablet and a 1440px laptop look exactly as they did. The top bar and sidebar are never capped.
- **Never cap a page yourself** with `max-w-(--content-max)` or a hand-written `data-content-width`. A page's own narrower measure (record pages' 80rem / 48rem, settings forms) still applies inside the column.
- **One opt-out.** Spread `contentWidthProps("document" | "list" | "full")` (`@raayti/panel-kit/content-width`) on the page's or the section layout's root; it wins over a `FillPage`'s automatic `list`. `full` removes the cap; use it only for a page that genuinely needs the whole screen (none does today; the Composer is a separate app). A section whose tabs mix documents and lists pins one width in its layout so a tab switch never moves the column: analytics (the stock report is a fill page) and store configuration (sent messages) pin `document`.
- **Chrome that spans the page spans all of `<main>`, its content stays in the column.** The page-tabs rule (`PAGE_TABS_RULE` = panel-kit `bleed-rule`), the analytics toolbar's sticky band and the import wizard's action bar (`bleed-band`, colour in `--bleed-band`, optional top rule in `--bleed-band-rule`) paint out to `<main>`'s edges through a `border-image` outset: ink overflow, so it never adds scroll width, and `<main>`'s `overflow-x: hidden` clips it. Never bleed with negative margins (`-mx-6`): they stop 24px past the column on a wide screen. A bleed only reaches the nearest clipping ancestor, so keep bleeding chrome out of cards and the settings rail's column.

## Navigation and payload performance

Measured in `docs/performance-round-2/a-dashboards.md`; keep these when adding screens.

- **Every section has a `loading.tsx`** that renders `ListPageSkeleton`, `DocumentPageSkeleton` or `DetailPageSkeleton` (`#/components/page-skeletons`), matching the page's final geometry. It is the boundary the router prefetches up to, and the page area swaps to it the moment a link is clicked. A new section (or a `[id]` / `new` folder under a list section, which would otherwise inherit the list skeleton) gets its own.
- **A section whose tabs switch routes keeps its chrome in the layout.** `loading.tsx` never wraps its own segment's `layout.tsx`, so analytics renders the title row, the report tabs and the toolbar in `analytics/layout.tsx` (`AnalyticsChrome`, per-report settings in `REPORT_CHROME`) and its `loading.tsx` is the report body alone (`ReportBodySkeleton`, in the opened report's shape). The tab and title switch on the click (`useLinkStatus`), report pages hand up their freshness with `useReportFreshness`, and the map reads its metric from the toolbar with `useMapMetric`. `analytics-chrome.test.tsx` guards this. The toolbar's refresh calls `refetchFresh` (`#/lib/queries/fresh-refetch`) on the active report queries (`isReportQuery`) only; each report `queryFn` adds `freshParam(queryKey)` so that fetch sends `fresh=1` past the API's report cache. The freshness label sits in a fixed-width slot (`FRESHNESS_SLOT_CLASS`) from the first paint and ticks on its own; `analytics-refresh.test.tsx` guards both.
- **Visited pages are reused for 5 minutes** (`experimental.staleTimes`); their data stays TanStack Query's job. Query defaults in `QueryProvider`: 30 s fresh for lists, records and counts, 2 min for `["analytics", …]`, 10 min for `["admin", "settings", …]`; only the persisted `["dashboard", …]` refetches on every mount. Set a hook's own `staleTime` only when its data really changes faster. A query that comes back 401 sends the browser to `/login?next=…`.
- **Chrome links prefetch on intent** (`IntentLink`, `#/components/nav/intent-link`): pointer over, focus or touch. Never let a list of chrome links prefetch on sight.
- **The browser gets only the messages its client components use.** The root layout ships `ADMIN_ROOT_MESSAGES`, the shop shell (`[shop]/(authenticated)`) `ADMIN_SHELL_MESSAGES` (`#/lib/i18n/client-namespaces`), and each page wraps its view in `<ClientMessages namespaces={[…]}>` with its own namespaces. When a client component starts using a new namespace, `client-namespaces.test.ts` names the page that must ship it; a missing one renders raw keys.
- **Heavy libraries load lazily**: tiptap through `LazyRichTextEditor`, recharts through `lazyComponent` / `useLazyModule` (`@raayti/panel-kit/lazy-module`) behind a skeleton of the plot's height (`report-series-plot`, `vital-trend-plot`, `device-trend-chart`), the command palette once the page is idle. A part that mounts only once its query resolves passes `{ preload: true }`, so its chunk downloads beside the data, not after it. Prefer `lazyComponent` to `next/dynamic` for anything drawn above the fold: a suspended boundary reveals its content no sooner than React's fallback throttle (about 300 ms). Don't import `recharts` or `@tiptap/*` from a page's static graph.

## Shop design (Online store → Shop design)

`/design` (`views/settings/design`) is the hub for the shop's look; it only reads and opens the editor. Header: «مشاهدهٔ فروشگاه» (outline) and the one primary «ویرایش ظاهر فروشگاه» (the launch form on `home`, off while the template is not composable). Body, in reading order (archetype A; below `xl` the aside dissolves with `contents` + `order-*`): the preview (the template's screenshot in a frame with the shop's own address, name and logo, then name, tagline, brand colour and template; the shop cannot be framed, `frame-ancestors 'self'`, so the caption says it is the template's sample), status (live version, draft, who holds the edit lock), the last five versions, one tile per page type (home / product / listing submit the launch form with that `page`; content pages link `/pages`), the template card («تغییر قالب» → `/templates`) and what else shapes the look (pages, deals, collections, design media). Everything comes from `GET composer/status` (`draft_updated_by`, `editing`, `version_count`, `recent_versions`, `look`, `page_sections`), `GET storefront/templates` and `GET pages/counts`. Publishing, versions and rollback stay in the editor. Pure rules: `design-model.ts` (tested).

## Rich-text editor (product description)

`LazyRichTextEditor` → `components/ui/rich-text-editor.tsx`, with its parts in `components/ui/rich-text/` (tiptap, listed lazy in `.oxlintrc.json`; nothing outside the editor imports that folder).

- **Stored HTML is a contract** (`rich-text/model.ts`): `p` / `h2`–`h4` (optional `style="text-align: center|end"`), marks, lists, quote, `hr`, tables, and images as `<figure data-size="small|medium|full" data-align="start|center|end"><img src alt width height><figcaption>`. `rich-text/sanitize.ts` allows exactly that and nothing else; the storefront's `apps/web/src/lib/sanitize-html.ts` mirrors it. A new node changes all three, plus both templates' rich-text CSS.
- **Images** come from the shared `MediaPicker` or the library's own upload (`useUploadMedia`, also on drop and paste), never inline bytes; alt text is required (the dialog asks for it, a chip marks an image without one). The media library's «کاربردها» finds them by `<img src>`.
- **The toolbar sticks** under the record header through `--record-header-height`, which `RecordHeader` publishes on the record page; anything else that sticks under the header can use the same variable.

## Shop template (Online store → Shop template)

`/templates` (`views/templates`): one card per storefront template from `GET storefront/templates` (screenshot from `public/template-previews/`, name, pitch, features, composable chip, «فعال» on the current one). «پیش‌نمایش» opens the shop with `?template=<key>` in a new tab only when the API sends a `preview_url`; «فعال‌سازی» opens a `ConfirmDialog` (through `OverlayTarget`) that says what changes (the look), what does not (products, orders, customers, settings) and the Composer story (the current design is kept; the target has its own design or a fixed layout), then `PUT storefront/template` and refetches the Composer status. Its own page rather than a section of Shop design: it is a whole-shop decision, and Shop design keeps its one primary («ویرایش ظاهر فروشگاه»); Shop design links here when the template is not composable. No primary on the page.

## Pages (Online store → Pages)

The merchant's content pages (spec [`apps/web/docs/pages.md`](../web/docs/pages.md) §8). The admin edits a page's **meta** (titles, slug, SEO, `noindex`, OG image, visibility, trash); its **body** is designed in the storefront Composer.

- **Screens.** `views/pages/list` (fill-height data-grid, `CountTabs` from `GET pages/counts`, search, no order column), `views/pages/create` (preset radio cards → titles → slug), `views/pages/detail` (`DetailPageShell`: title + address, SEO with soft counters and a snippet preview, social image, visibility, "Linked from", details). Hooks live in `lib/queries/pages.ts`; pure helpers (slug state, error envelopes, reference grouping, SEO guidance) in `lib/pages/page-helpers.ts`, and the settings PATCH body in `views/pages/detail/form.ts`, all unit-tested.
- **Slugs** are Latin or Persian and are normalized as they are typed with `@raayti/links` (`normalizePageSlug`, `pageSlugProblem`, `pageSlugPath`), the same code the API runs; `SlugField` previews the address and asks `GET pages/slug-check` (debounced, never for a locally invalid slug). Show a slug with `<bdi dir="ltr">` and never in a monospace font (it breaks Persian joining).
- **Opening the Composer on a page** posts the launch form with `page=page:<id>`. `CustomizeShopForm` takes a `ComposerTarget`; from a menu item or after an async create use `launchComposer` / `reserveComposerTab` (`components/composer/launch-composer.ts`), which reserve the tab on the click so it is never blocked as a popup. The launch route parses `page` with `parseDesignTarget` (`lib/composer/launch.ts`).
- **Bulk actions** (`views/pages/list/bulk-actions.tsx`, pure rules in `lib/pages/bulk.ts`): the shared data-grid selection (checkbox column, `x` on a focused row) and bulk bar, one `POST pages/bulk` per action. Active tabs offer Show / Hide (where they can change something), Duplicate and Move to trash; the trash offers Restore and Delete permanently. No bulk publish. Trash and delete confirm with the references (delete lists the linked pages and how to fix them); `useBulkPages` patches the cached lists optimistically and refetches after; one toast reports done + skipped with the reason, and skipped pages stay selected. Switching tab clears the selection.
- **Saving** is one discrete PATCH of the changed fields; the "Visible on store" switch is the only settle-then-persist control. Trash and hide warn with the page's references; "Delete permanently" stays blocked while anything links to the page (and shows the references a 409 `E_PAGE_REFERENCED` returns).
- **Templates that cannot be composed** (`default`): the presets list is empty and `AdminPage.composable` is false, so creating is off with a notice; existing pages stay manageable.

## Media library (`/media`)

- **Grid first.** The tile grid is the default view; a folder rail sits at its inline start (collapsible, a select on phones). Pure rules live in `components/media-library/library-model.ts` (scopes, folder tree, sorts, Jalali date presets, drag payloads, grid keyboard steps) and `components/media-library/references.ts`, both unit-tested.
- **One library, two hosts.** The building blocks live in `components/media-library/` (rail, toolbar, date menu, filter chips, grid + tiles with keyboard roving, skeleton, empty states, lightbox, upload queue + dropzone, queries); `/media` (`views/media`) and the media picker both render them. Extend a block with a prop (`editable={false}` on the rail, `pick` / `columnsClassName` on the grid, `typeOptions` / `end` on the toolbar) instead of copying it.
- **Folders vs smart groups.** A file sits in at most one owner folder (`media.folder_id`, two levels, drag to reorder via `POST media/folders/reorder`, drop tiles on a folder to file them, `POST media/move`). Smart groups (products, banners, shop design, pages, categories and brands, unused) are filters over where files are used (`group=`), never moves. The rail's selection is `?folder=` / `?group=`.
- **Counts come from `GET media/overview`**, never from the loaded page of the grid.
- **Dates** go through the TableView `filter[]=created_at:…` grammar from the Jalali date menu (presets, recent months, years, a custom range through the shared `DatePickerDialog`).
- **Where used.** `GET media/:id/references` feeds the sheet's «کاربردها», the delete warnings and the tile's «استفاده‌نشده» badge (`usage_count` on list rows).
- **One image viewer.** Every lightbox is `MediaViewer` (`#/components/media-viewer`): zoom by wheel / pinch / double-click / ± keys, pan when zoomed, RTL-aware steps, filmstrip, an optional details column. Its maths is `zoom-model.ts` (unit-tested). The library sheet's «بزرگ‌نمایی» and the product gallery both open it; never build a second one.
- **Product gallery** (`views/products/detail/cards/images-card.tsx`): cover 2 × 2 + an even grid through `SortableList layout="grid"` (tiles hold still, the hovered tile shows an insertion bar), uploads through `useUploadMedia` with in-place progress tiles, metadata from `useMediaByIds` (`filter[]=id:in:…`). Order rules and soft checks live in `images-model.ts`.

## Picking media

Every place that attaches files uses `MediaPicker` (`#/components/media-picker`): the library in "choose" mode, never a picker of its own. Image fields go through `MediaFieldPreview`. Only the dialog shell is in a form's first load; the body (`media-picker-body.tsx`) downloads once the form mounts.

- **Props.** `open`, `mode` (`single` | `multiple`), `value` (preselected ids), `onOpenChange`, `onSelect` (one row, or the rows in selection order), plus `accept` (`any` by default; `image` locks the type filter, the file chooser and drops to images), `initialScope` (a folder or smart group to open on; otherwise the last one of this tab, from session storage) and `title`.
- **Behaviour.** The selection is an ordered id list that survives folder, filter and search changes (numbered tiles, the footer tray and «انتخاب‌شده‌ها (N)»); preselected rows off the loaded page are fetched by id (`filter[]=id:in:…`). Enter or a double click picks at once in single mode, Space or the eye previews in the library's lightbox, Ctrl / ⌘ A selects the loaded tiles. Uploads (header button or a drop on the grid) go into the folder on screen and are selected as they land. Pure rules: `selection-model.ts` and `scope-memory.ts`; keyboard and selection: `media-picker.test.tsx`.

## AI governance (`/ai/*`)

The AI section (`docs/mcp.md` §2.4) is four routes under one link strip (`AiSectionTabs`, `views/ai/ai-section-tabs.tsx`): connected apps and tokens (`/ai`), activity (`/ai/activity`), approvals (`/ai/approvals`, `/ai/approvals/mpl_…`) and the owner's policy (`/ai/policy`). Hooks live in `lib/queries/ai.ts`, typed from `AdminSchemas`.

- **The four tabs share a layout** (`ai/(tabs)/layout.tsx` → `AiSectionChrome`, `views/ai/ai-section-chrome.tsx`): the section title, the open tab's subtitle and the link strip stay on screen across a switch, and `(tabs)/loading.tsx` skeletons the tab's content only (`AiSectionBodySkeleton`). A tab puts its header buttons in through `<AiHeaderActions>` (a portal into the header's action row); views never render their own `PageHeader` or `AiSectionTabs`. The approval detail sits outside the group with its own back-arrow header and `loading.tsx`.

- **Approvals render only what the API rendered** (`rendered`, rebuilt from the stored operations and the database). `plan-parts.tsx` prints values by field (`plan-model.ts`: money by field name, dates, lists); the AI app's `ai_note` sits apart in a box labelled as not checked by Raayti, printed as plain text through `aiNoteText` (bidi overrides dropped, from the app's self-chosen name too). Fixed vocabularies (`status`, `discount_type`) print through `KNOWN_VALUES` and `ai.approvals.values`. Approve takes a re-auth bound to `ai.approve:<mpl_id>`; `can_approve` from the API is the only gate, and `approverReason` only explains it in words.
- **Policy**: switches and segments settle-then-persist (one PATCH per control, `flushOnUnmount` so leaving right after turning AI off still saves it, a toast on refusal); the host list and the budget table save from the header primary behind a leave guard. `policy-model.ts` mirrors the API's checks (hostnames, ceilings, staff ≤ admin ≤ owner) so the page refuses before sending.
- **Review replies written by an AI app are drafts** (`AdminReview.replyDraft`): the review sheet shows a draft pill and «انتشار پاسخ» (`usePublishReviewReply`, `POST reviews/:id/reply/publish`).

## Deployment

```sh
docker build -f apps/admin/Dockerfile \
    --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com \
    --build-arg NEXT_PUBLIC_ADMIN_ROOT=admin.example.com \
    --build-arg NEXT_PUBLIC_CONSOLE_URL=https://console.example.com \
    -t raayti-admin .
docker run -p 3001:3001 raayti-admin
```

`NEXT_PUBLIC_*` values are inlined at build time — passing them to `docker run` does nothing. The production stack lives in [`deploy/`](../../deploy).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
