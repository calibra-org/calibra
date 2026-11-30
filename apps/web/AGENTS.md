# apps/web

The storefront app. It serves every shop template as its own route tree: the **starter template** (`template_key: default`, described first below) and the **bazaar** marketplace template (see **Bazaar template**). The starter template is a complete, working shop on top of the storefront API — browse, search, product page, cart, coupons, checkout, online payment through the shop's gateways, phone OTP sign-in, account, orders, addresses, downloads, and reviews. It is meant to be cloned and extended per client, and to be the reference a larger template (e.g. a Digikala-style one) is built from. Next.js 16 App Router, Tailwind v4, next-intl (Persian default + English).

Repo-wide rules in the root [`AGENTS.md`](../../AGENTS.md) apply. Storefront specifics:

- **Per-template UI rules.** The `default` template (`src/components/**`, `src/app/[locale]/**`) stays pure Tailwind with hand-written components: no shadcn, no Radix, no Base UI, no class-variance-authority (lint-enforced by a `no-restricted-imports` override). The `bazaar` template (`src/templates/bazaar/**`, `src/app/bazaar/**`) may use **Base UI** (`@base-ui/react`) for headless primitives, **TanStack Query** (through `src/lib/client/*`) and **embla-carousel**; **motion** is approved too (in the pnpm catalog) but not installed until an animation needs more than CSS transitions. Both templates keep: Tailwind v4 only, semantic tokens, logical utilities, `lucide-react` icons, JSDoc-only comments, never `@calibra/panel-kit` (lint-enforced), light-only (no `dark:`), and the shared data plane (`lib/data.ts`, `src/actions/*`, BFF route handlers). `cn()` comes from `@calibra/shared` in the default template and from `#/templates/bazaar/lib/cn` in bazaar (it knows the bazaar type scale — see **Bazaar template**).
- **Semantic colour tokens only** (`bg-background`, `text-accent`, `bg-danger-soft`, …) — raw palette utilities are a lint error. **Logical utilities** (`ms-*`, `pe-*`, `start-*`, `text-start`) so RTL just works.
- **JSDoc comments only**, no inline `//` (pragmas excepted, with a reason).
- **Money is never computed here.** Every amount is the API's (Rial minor units); the UI only formats it through the shop's own currency config (`GET /currency` → `formatPrice`). Totals boxes list the API's numbers (`lib/cart.ts#totalRows`); they are not re-added.

## Structure

```
src/
├── proxy.ts                  # Host → tenant → template (registry) → next-intl locale routing → rewrite into the template's tree
├── app/
│   ├── bazaar/[locale]/      # the bazaar template's route tree (see "Bazaar template"); never addressed directly
│   ├── [locale]/             # the default template: every shop page (fa at /, en at /en/…)
│   │   ├── layout.tsx        # <html lang/dir>, theme stylesheet, header/footer/bottom nav, providers
│   │   ├── page.tsx          # home: branded hero, categories, product rails
│   │   ├── products/ search/ categories/ category/[slug]/   # catalog (CatalogView)
│   │   ├── collections/[slug]/   # a public collection as a plain catalog listing (CatalogView + `fixedCollection`)
│   │   ├── product/[slug]/   # PDP (slug or numeric id → redirects to the localized slug)
│   │   ├── cart/  checkout/  checkout/success/  checkout/failed/
│   │   ├── login/            # phone OTP
│   │   └── account/          # overview+profile, orders, orders/[id], addresses, downloads (auth-gated layout)
│   ├── platform/             # shop not found / closed / misrouted (no tenant, bilingual)
│   └── api/                  # route handlers: health, search suggestions, products (client listing reads), visit (Audience beacon → API; see apps/api AGENTS.md "Audience analytics")
├── actions/                  # server actions — the ONLY write path (cart, checkout, auth, account)
├── components/               # default template presentation: layout/ product/ catalog/ cart/ checkout/ account/ auth/ ui/ money.tsx
├── templates/bazaar/         # bazaar template presentation (styles.css, ui/, product/, shell/, views/, lib/)
├── lib/
│   ├── templates/            # template registry + the proxy's pure rewrite builder (+ route-parity test)
│   ├── client/               # shared client data layer (TanStack Query hooks, pure client helpers)
│   ├── page-models/          # shared multi-call server loaders both templates render from (deliver-to, …)
│   ├── api.ts                # the only SDK client factory (locale + tenant + bearer + cart cookie)
│   ├── data.ts               # read loaders (React cache), typed from @calibra/sdk schemas
│   ├── session.ts            # storefront cookies: session token, mirrored cart_token, theme
│   ├── tenant/               # resolve-host, current tenant, branding → CSS variables
│   ├── i18n/                 # routing / request / navigation (always import Link etc. from here)
│   └── format.ts cart.ts variations.ts catalog-query.ts sanitize-html.ts phone.ts errors.ts …
└── styles/globals.css        # default template design tokens (@theme) + .rich-text
messages/{fa,en}.json         # UI copy (payment reason texts mirror apps/api/resources/lang/*/payments.json)
messages/bazaar/{fa,en}/<area>.json   # bazaar copy, one file per area, loaded under `bazaar.<area>`
```

## Data flow

- **Template.** Each shop's `template_key` (`GET /storefront/tenant`, edited in the console) picks a route tree from `lib/templates/registry.ts`: `default` → `app/[locale]`, `bazaar` → `app/bazaar/[locale]`. After next-intl's locale routing, `buildTemplateRewrite()` prefixes the internal path (`/product/x` → `/bazaar/fa/product/x`); the visitor's URL never changes, and a public path starting with a reserved segment (`/bazaar/…`) renders the template's 404. An unknown key renders "misrouted". `TEMPLATE_KEYS` (server-only, read at runtime; comma list, default: all; a list with no valid key serves `default` only) narrows what a deployment serves. In dev (or with `TEMPLATE_PREVIEW=1`), `?template=bazaar` sets the `calibra_template_preview` cookie and previews another template on any shop; `?template=` clears it.
- **Tenant.** `proxy.ts` resolves the `Host` (`<slug>.<NEXT_PUBLIC_SHOPS_ROOT>`, the spin's `<slug>.web.<spin>.calibra.localhost`, or a custom domain), validates it with `GET /storefront/tenant`, and either rewrites to `/platform/{not-found,unavailable,misrouted}` or passes the tenant on as request headers. `apiServer()` forwards it as `X-Calibra-Tenant` on every call. Route handlers under `/api` (outside the proxy) resolve it from the Host themselves.
- **Branding.** The root layout injects the shop theme as a `<style>` before first paint — derived from the shop accent (`lib/tenant/branding.ts`, see **Theme**).
- **BFF.** The browser never calls the API. Server components read through `lib/data.ts`; mutations are server actions in `src/actions/*`. `apiServer()` forwards `Accept-Language`, the bearer token (httpOnly `calibra_session` cookie), and the API's own `cart_token` cookie, which it mirrors onto the shop domain whenever the API sets or clears it (server actions / route handlers only — renders are read-only and **never create a cart**: no cart cookie and no session → `getCart()` returns `null` without calling the API).
- **Auth.** `POST /auth/otp/request` → `/auth/otp/verify` → token stored in `calibra_session`; the action then touches `GET /cart` so the API merges the guest cart into the shopper's. Guests can check out without signing in.
- **Addresses + deliver-to.** The address book (`components/address/*`, pure rules in `lib/address.ts`) is the smart form: label chips, province → city (`GET /storefront/regions/{id}/cities`), street, optional plaque + unit, 10-digit postal code, recipient ("I'm the recipient" by default for a signed-in shopper: a summary of the profile name + phone instead of fields — a nameless OTP profile is asked for its name once and the API stores it; unticked, the recipient's name + mobile are required). `latitude` / `longitude` pass through untouched and `AddressFields#locationSlot` is the seam for a future map picker. The header's "ارسال به …" bar keeps the shopper's choice in the httpOnly `calibra_deliver_to` cookie (`lib/deliver-to.ts`: a saved address id, or a guest's province + city); checkout preselects from it (then last used, then default) and the product page prices shipping with `GET /storefront/shipping-estimate`.
- **Checkout.** A signed-in shopper with saved addresses never retypes: the preselected address is a compact card with "change address" (a sheet of saved addresses + add new), sent as `shipping_address_id`. Others get the smart form; a signed-in shopper's typed address is saved to the book, and a guest's typed address survives the inline OTP sign-in (sessionStorage) and is filed into their new book. When the chosen method books delivery time slots, `GET /cart/delivery-slots` feeds the Digikala-style day + window picker (`POST /cart/delivery-slot`; the surcharge comes back in the cart totals) and a slot is required. Province → `POST /cart/customer` → `shipping_rates` → `POST /cart/shipping-rate`; then `placeOrder`: `PUT /checkout` (address, gateway, note; the API re-syncs the draft from the cart) → `POST /checkout/submit` with an `Idempotency-Key` generated once per checkout visit (double clicks and retries replay the same order) → the PSP's `redirect_url`, or `/checkout/success` for offline methods. The gateway returns the shopper to the shop's configured return URLs with `order_number`, `order_key`, and (on failure) a `reason` code; `/checkout/failed` translates it and offers **pay again** via `POST /checkout/orders/{order_key}/pay`. `verify_pending` renders a "confirming" state, not a failure.
- **Slugs are per-locale.** Product/category pages register a locale-neutral path (`/product/{id}`, `/category/{id}`) with `<LocaleAlternate>`; the language switch goes there and the page redirects to its localized slug.
- **Cart truth + errors.** Cart lines carry the API's live `stock_status` / `max_quantity` / `current_price` / `purchasable`; `lib/cart.ts#lineIssues` turns them into per-line problems (sold out, unavailable, more units than are left, repriced) that block checkout until resolved. The quantity stepper is optimistic + debounced (one request per burst of taps) and adopts the cart the API returns on failure (`CartFailure.cart`), so a refused change snaps back to server truth. Every action failure is mapped from its API code to an `errors.*` message in the shopper's language (`lib/error-messages.ts` — coupon reasons included); API developer messages never reach the UI. Client components call actions through `useActionRunner()` (`lib/use-action.ts`) so a failed action request is a retryable failure, not an exception. `apiServer()` times calls out after 15s. The cart and checkout pages load through `loadCart()`, which throws on an outage (their `error.tsx` offers a retry) instead of pretending the cart is empty.
- **Theme — light only.** Shops have **no dark mode**: no theme toggle, no `prefers-color-scheme` switching, no `dark:` variants (a shop's brand palette is designed for one appearance; the admin and console keep their dark modes). A shop brands only its accent: `themeStylesheet()` derives the neutral ramp (tinted with the brand hue) and an accent family with AA contrast (`--color-accent`, `-hover`, `-foreground`, `-ink` for accent-as-text, `--color-ring`). Use `text-accent-ink` for accent-coloured text, never `text-accent`; status colours have `-ink` (text) and `-soft` (fill) pairs. Future templates (e.g. the Digikala-style one) follow the same rule.
- **Money labels.** `getMoneyConfig()` labels the currency per locale (`تومان` / `Toman` — English never shows Persian script).
- **Rich text.** Operator HTML (descriptions) goes through `lib/sanitize-html.ts` (allowlist, rebuilt markup, URL-scheme checks) before `dangerouslySetInnerHTML`.

## Run it

In the spin (storefront served through Caddy with HMR):

```sh
just spin --with-web          # or: pnpm spin <slug> --with-web
# https://aurora.web.local.calibra.localhost:13143  (shop "aurora"; mehr / kasra too)
# https://web.local.calibra.localhost:13143         (bare apex → "shop not found", by design)
```

Spin writes `apps/web/.env.local` (`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SHOPS_ROOT=shops.localhost`, …). Without Caddy, `pnpm --filter @calibra/web dev` and open `http://aurora.shops.localhost:3000` (`*.localhost` resolves to loopback). `allowedDevOrigins` covers `*.calibra.localhost` at every depth Next needs (`*` is one label: `web.local…` → `*.*.calibra.localhost`, `aurora.web.local…` → `*.*.*.calibra.localhost`).

Env: `NEXT_PUBLIC_API_BASE_URL` (required), `API_BASE_URL` (optional server-side override, e.g. an internal URL), `NEXT_PUBLIC_SHOPS_ROOT`, `NEXT_PUBLIC_DEFAULT_LOCALE`, `TEMPLATE_KEYS` (optional runtime allow-list of served templates, default all; no valid key → `default` only), `TEMPLATE_PREVIEW=1` (allow `?template=` previews in production builds), `NEXT_PUBLIC_MEDIA_URL` (production bucket/CDN origin for `next/image`; dev allows `localhost`).

Checks: `pnpm --filter @calibra/web typecheck`, `pnpm --filter @calibra/web test` (Node's built-in test runner with a small resolve hook in `tests/register-ts.mjs` — pure helpers only: money/locale formatting + currency labels, cart totals rows + line issues/limits, API error → message mapping, checkout validation, theme contrast derivation, variation matching, catalog URL state, sanitizer, phone, host resolution), `pnpm --filter @calibra/web build`.

Phone feel (bazaar, needs a running shop): `node apps/web/scripts/native-feel.mjs --base <shop url> [--device "Pixel 7" | "iPhone 13"] [--signin] [--only <step>] [--out <dir>]` drives Playwright's phone descriptors with real CDP touch sequences: edge swipe vs carousels, back-navigation scroll + loaded pages, re-tapping the active tab, sheet follow/settle/flick/rubber-band and detents, field font sizes (login, search, filters, OTP, address editor with `--signin` via the mock SMS inbox), press feedback and tap targets. A dev script, not CI: `@playwright/test` resolves from the repo root. Exit code 1 on any failed check.

## Try a real purchase locally

1. `just spin --with-web`, then open the admin for aurora (`https://aurora.admin.local.calibra.localhost:13143`, `admin@bulk.calibra.dev` / `Passw0rd1!`).
2. **Settings → Payments → درگاه آزمایشی (mock PSP)**: enable it. Cash on delivery is on by default; bank transfer shows its IBAN at checkout once filled in.
3. **Settings → Advanced → checkout return URLs**: success `https://aurora.web.local.calibra.localhost:13143/checkout/success`, failed `…/checkout/failed`. Left empty, dev returns land on the API's own `/__mock/shop/checkout/*` pages instead of the shop.
4. Open the shop, add something to the cart, try a code (the bulk seed has `BULK_WELCOME10`, `BULK_SUMMER15`, …), go to checkout.
5. Sign in with any `09…` number (avoid numbers ending `0000`–`0003`: those are the mock SMS gateway's failure receptors). The code is in the **mock SMS inbox**, `http://localhost:13134/__mock/sms` (the login and checkout pages link it in dev).
6. Fill the address, pick a delivery rate and **درگاه آزمایشی**, pay. On the mock page pick an outcome: **success** → order success page; **insufficient funds / cancel / …** → failure page with the reason and "pay again"; **delayed settlement** → "confirming payment".
7. See the order under **Account → Orders** (status timeline, totals) and in the admin's order list.

## Templates (one app, one route tree each)

- Templates are **route trees in this app**, not separate deployments: `app/[locale]` (default) and `app/bazaar/[locale]` (bazaar), each with its own root layout, stylesheet, loading/error/not-found. The proxy rewrites a shop's requests into its tree (see **Template** above). Switch a shop in the console (Edit shop → template key) or `PATCH /api/v1/platform/tenants/{id}` `{ "template_key": "bazaar" }`.
- **Adding a template:** a new tree `app/<key>/[locale]/**`, one line in `TEMPLATES` (`lib/templates/registry.ts`), its own stylesheet imported only by its root layout, and `@source not` for its folders in the other templates' stylesheets. `lib/templates/route-parity.test.ts` fails until the tree serves every public path the default template serves (emails, gateway return URLs, the language switch and merchandising links such as banners → `/collections/<slug>` point at them). A template may serve extra paths (bazaar's `/deals`); a new public path the default does not serve yet goes into the default tree first, even as a plain listing.
- **Keep** (template-agnostic plumbing): `proxy.ts`, `lib/api.ts`, `lib/session.ts`, `lib/data.ts`, `lib/tenant/*`, `lib/i18n/*`, `lib/templates/*`, `lib/client/*`, `lib/page-models/*`, `src/actions/*`, and the pure helpers in `lib/` — they carry the business rules (never recompute money, idempotent submit, cart-cookie mirroring, slug locale switching, sanitizer).
- **Replace freely** (presentation): a template's components, tokens and page layouts. Pages are thin compositions of loaders + components.
- Add shop-facing copy to both locales (`messages/*.json` for the default template, `messages/bazaar/<locale>/<area>.json` for bazaar); new API needs go into `docs/api/reference/openapi/storefront/**` + `pnpm --filter @calibra/sdk codegen`, never hand-written fetches.

## Bazaar template

A dense, mobile-first marketplace experience (`template_key: bazaar`). Spec: [`docs/templates/bazaar.md`](docs/templates/bazaar.md). It takes the reference marketplace's patterns and quality bar, never its brand: colour from the shop accent, logo/name from branding, `lucide-react` icons, icon-based empty states, original copy.

```
src/app/bazaar/[locale]/
├── layout.tsx                # <html>, bazaar theme <style>, providers (direction, query cache seed, money, toasts)
├── not-found.tsx             # 404 above the route groups (no chrome)
├── (shop)/                   # full chrome: header, footer, bottom nav — every browsing + account page
│   ├── layout.tsx  loading.tsx  error.tsx  not-found.tsx  [...rest]/
│   ├── page.tsx  products/  search/  categories/  category/[slug]/  product/[slug]/(review/)  deals/  brands/  collections/[slug]/
│   ├── cart/  verify-email/  alerts/unsubscribe/
│   └── account/              # layout.tsx = auth gate; orders, returns, reviews, addresses, profile, lists, …
└── (focus)/                  # minimal header (back · logo · secure): checkout, checkout/success|failed, login
src/templates/bazaar/
├── styles.css                # Tailwind entry + tokens (light only); scans only templates/bazaar + app/bazaar
├── providers.tsx             # client providers for the tree
├── lib/                      # pure helpers (+ tests): cn, tokens, category-tree, product, rail, mega-menu, menu-aim
├── ui/                       # primitives (Base UI underneath where interactive; Carousel on embla): Button, Sheet, Dialog, Tabs/LinkTabs, Select, QuantityStepper, Notice, Amount, Pager, Expandable, Toast, Countdown, Rail, ScrollArea (the template scrollbar for any panel that scrolls on its own), …
├── home/                     # home sections (hero, shortcuts, offer grids, banners, ranked list, brands, trust) + their loaders
├── product/                  # ProductCard (5 variants), PriceBlock, DiscountBadge, Rating, Stars/StarPicker, HeartButton, AddToCartButton, ProductRail, DealsRail, RecentlyViewedRail/RecordView, BrandTile
├── address/                  # AddressCard, AddressFields, AddressEditor (sheet on useAddressForm), AddressPicker — shared by checkout and the address book
├── catalog/ pdp/ cart/ checkout/ account/ auth/   # page sections, one folder per page family
├── shell/                    # Header, MegaMenu, SearchPanel/SearchOverlay, DeliverTo, BottomNav, Footer, TrustBadges, CategoryBrowser/Sheet, FocusHeader, ShellHide, LocaleSwitch, getBazaarShell()
└── views/                    # one view per route; page files stay thin (params → loaders → view)
```

Rules:

- **Page files are thin:** params → `setRequestLocale` → loaders (`lib/data.ts`, `lib/page-models/*`, `getBazaarShell()`) → `<SomeView/>`. Views and components never call the SDK; writes go through `src/actions/*` (client: `useCartAction` / `useCartActions` / `useFavorite`), client reads through `/api/*` route handlers (`useSuggest`, `useInfiniteProducts`, `useProductList`, `useProductTotal`).
- **`cn` from `#/templates/bazaar/lib/cn`**, never `@calibra/shared`: plain `tailwind-merge` reads the custom `text-<size>` names as colours and silently drops `text-accent-foreground` next to `text-body`.
- **Tokens:** the default template's semantic names (branded per shop by `bazaarThemeStylesheet()`), plus `deal` / `deal-strong` / `deal-foreground` / `deal-ink` (accent-derived, AA on both gradient stops), `fast`, `divider`, `band`, `scrim`, `chip` / `chip-active`, `toast`. Type: `text-caption` 11, `text-body-sm` 12, `text-body` 14, `text-title-sm` 16, `text-title` 18, `text-headline` 20, `text-display` 28, `text-price-sm|price|price-lg`. Radius: `rounded-control|card|tile|banner|sheet|pill`. Shadow: `shadow-xs|header|card-hover|float|popover|bar`. Layers: `z-sticky-bar` 30 < `z-header`/`z-bottom-nav` 40 < `z-overlay` 50 < `z-toast` 60. Sticky offsets: `top-(--sticky-top)` (header + desktop nav row, follows the nav collapse); page ends pad with `pb-bottom-nav`.
- **Shell control from a page:** `<ShellHide parts={["mobile-header" | "bottom-nav" | "footer"]}/>` — pure CSS (`:has()`), correct in the server HTML. The PDP hides the mobile header (own toolbar) and bottom nav (sticky buy bar); the cart hides the bottom nav.
- **Money and "on sale":** prices only through `PriceBlock` (one formatting path with the default template); "on sale" is the API's `on_sale`, never `sale_price` alone (it can outlive the window); deal deadlines via `soonestSaleEnd()` / `offerEndsAt()` (a live curated deal's `deal.ends_at` beats `sale_ends_at`); countdowns get the server's `now` so they render real time without a placeholder.
- **Deals and collections:** the deals band and `/deals` read the API's deals block (`getDeals()` → `GET /storefront/deals`): `source: curated` pins `deal=live` (the shop's drag-and-drop order), `automatic` pins `on_sale` (the fallback), `none` hides the band. A capped deal shows its "X% sold" bar through `ui/meter.tsx` (Base UI `Meter`); the PDP deal strip adds the units left and the per-order limit. The cart's `deal_limit` caps the stepper and raises the `dealLimit` line issue. `/collections/<slug>` is the shared listing with `{ collection }` fixed; home collection rails come from `getHomeCollections()` and replace the automatic picks rail (which returns when none is live, unless the shop turned that fallback off).
- **One component per job.** Before adding a part, check `ui/`, `product/` and `address/`: one `QuantityStepper` (cart, PDP, returns), one `Notice`, one `Amount` (money that is not a product price), one `AddressCard` / `AddressEditor`, one `Stars` / `StarPicker`. Extend with a prop rather than forking a page-local copy.
- **Overlays (sheets, dialogs, popovers):** motion comes only from the `motion-*` utilities in `styles.css` (tokens `--motion-*`; enter decelerates, exit is shorter, reduced motion fades). An overlay whose content depends on what opened it (which alert, address, image) is driven by `useOverlay<T>()` (`ui/overlay.ts`): render it while `payload !== null`, spread `props` on the `Sheet` / `Dialog`, read title and body from `payload`, key the form with `session`. The payload survives the exit animation. Never `{x ? <Sheet open … /> : null}` or `open={x !== null}` (lint: `calibra/overlay-open-state`).
- **Category icons:** every category glyph is `ui/category-icon.tsx` (`<CategoryIcon node={…}/>`): the merchant's lucide pick, else a name-based default (`@calibra/shared/category-icons`), else the grid. Its SVG geometry is resolved on the server (`withCategoryIconNodes()`, already applied to `getBazaarShell().tree`), so a tree you build yourself must go through it too — no icon catalogue ever reaches the browser.
- **Native feel on phones** (the "built like a website" tests; check with `scripts/native-feel.mjs`):
  - **Press:** every pressable reacts the moment a finger lands. The recipes in `ui/styles.ts` (`buttonClasses`, `iconButtonClasses`, `chipClasses`) already carry it; a hand-built pressable adds `pressable()` / `PRESSABLE` (`control` scales 0.97, `card` 0.985 for whole cards, `row` tints a list row) and drops `transition-colors` (the utility owns the transition). Anything else dims via the base fallback. Never put `filter` on a link: it shrinks a stretched link's `::after`, and taps miss.
  - **Fields:** text in an `input` / `textarea` / `select` is `text-field` (16px under a finger, 14px with a mouse; `fieldClasses` uses it), so iOS never zooms (lint: `calibra/field-font-size`). Never `maximum-scale` / `user-scalable=no`. Give every field its `type`, `inputMode`, `autoComplete` and `enterKeyHint`.
  - **Edges:** the screen's side strips belong to the system back swipe. An embla carousel passes `watchDrag: edgeSafeWatchDrag()` (`lib/touch.ts`); never capture horizontal touches at the edges or set `overscroll-behavior` on the page.
  - **Sheets:** `Sheet` follows the finger and settles on Base UI Drawer's own swipe (no custom touch handlers); `detent="half" | "full"` adds snap points; bottom sheets get `Drawer.VirtualKeyboardProvider`, full layers pad by `--keyboard-inset`. A horizontal control inside a sheet (a slider) carries `data-base-ui-swipe-ignore`.
  - **Tabs + back:** the bottom nav re-tapped on a tab's root scrolls to the top, deeper in the tab it returns to the root (`lib/tab-tap.ts`). Back/forward restores the scroll offset per URL (`lib/use-native-feel.ts`); infinite lists come back with their loaded pages from the query cache.
  - **Safe areas:** fixed bars use `pb-[env(safe-area-inset-bottom)]` + `px-safe`, sticky headers `pt-[env(safe-area-inset-top)]`; heights use `dvh`, never `vh`; hover-only reveals are scoped to `pointer-fine:`.
- **Copy:** `useTranslations("bazaar.<area>")`; each page builder owns its area file(s) (`common` and `shell` belong to the shared layer). Business vocabulary reuses the shared namespaces (`errors`, `status`, `accountNav`, `delivery`, `wishlist`, …).
- **Adding a page:** create `views/<page>.tsx` (server by default, `"use client"` islands only where needed), point the route's `page.tsx` at it, add `loading.tsx` where the default has one, and reuse `ui/` + `product/` parts. **Adding a component:** a primitive goes in `ui/` (Base UI underneath for anything interactive: focus, keyboard, ARIA), with variants as lookup maps in `ui/styles.ts` (no cva); a page section goes in that page's own folder (`home/`, `catalog/`, `pdp/`, `cart/`, `checkout/`, `account/`, `auth/`). Put its pure logic in `lib/*.ts` with a `*.test.ts` next to it.

### Shared client hooks (`src/lib/client`)

| Hook / helper | What it gives you |
| --- | --- |
| `useCart()` | `{ cart, count, refetch, isFetching }` — seeded from the layout, replaced by every cart mutation |
| `useCartAction(action)` / `useCartActions()` | `{ run(...args) → CartResult, isPending }` per action (`add`, `updateLine`, `removeLine`, `acceptCurrentPrice`, `saveForLater`, `moveSavedToCart`, `removeSaved`, `applyCoupon`, `removeCoupon`, `setDestination`, `selectShippingRate`, `selectDeliverySlot`); success writes the cart, a failure adopts `CartFailure.cart`; never throws |
| `useLineQuantity(line)` | optimistic, debounced stepper: `{ value, setValue, remove, error, isSyncing }` |
| `useCartLineFor(productId, variationId?)` | the line already in the cart, or `null` |
| `useFavorite(productId, onSettled?)` / `useFavoriteIds()` | settle-then-persist heart (`{ on, toggle, signedIn }`); guests go to sign in |
| `useSession()` | `{ session: { name, phone } \| null, signedIn }` |
| `useSuggest(q)` | debounced `/api/suggest` hits (`keepPreviousData`) |
| `useInfiniteProducts(query, initial)` | continues a server-rendered first page through `/api/products` |
| `useProductList(query, { limit, enabled })` / `useProductTotal(query)` | small lazy lists; "show N results" counts |
| `useRecentSearches()` | localStorage recents (guarded), `{ items, add, remove, clear }` |
| `useCountdown(endsAt, serverNow)` / `useNow()` | one shared 1s clock for every countdown on the page |
| `useCities(regionId)` | province → cities (cached per visit) |
| `useRecentlyViewed(initial, excludeId?)` / `useRecordView(id, signedIn)` | recently viewed cards: the server list for signed-in shoppers, else this browser's list loaded after hydration (`RecentlyViewedRail` renders it) |
| `toCardProduct()`, `cardRating()`, `soonestSaleEnd()`, `remainingTime()`, `keys` | pure helpers (tested) |

## Composer (on-site storefront customizer)

A shop owner (any of the shop's owners; there are no staff or permissions) opens the live shop in edit mode and arranges it in place: draft → publish → versions, curated sections and theme only. Spec + ownership: [`docs/composer.md`](docs/composer.md). The rules live in [`@calibra/composer`](../../packages/composer) (types, manifests, validator, commands, hints); this app renders compositions and hosts the lazy editor.

```
src/composer/
├── runtime/      # template-agnostic, server-side (plus pure helpers): resolve-design, render-zone (Zone, SectionFrame, editable), plan, types, bff (editor allowlist + checks), editor-cookie, interstitial, section-boundary
└── editor/       # LAZY ONLY (never imported statically outside this folder; lint-enforced)
    ├── mounts/   # the two entries: shell-mount (/__editor) + frame-agent-mount (canvas frame) — `next/dynamic` only
    ├── shell.tsx # the editor shell: top bar, the sidebar (outline / gallery / settings / panels), canvas, overlays (publish, versions, lock, tour, shortcuts)
    ├── canvas/ toolbar/ outline/ gallery/ panels/ fields/   # on-canvas chrome over the iframe, floating toolbar, dnd outline, "+" gallery aside, settings, field controls
    ├── publish-ui/ versions-ui/ lock-ui/ history-ui/ hints-ui/ device/ tour/ shortcuts/ a11y/   # the rest of the editor UX (see below)
    ├── frame-agent/  # runs inside the canvas frame: rects, hover/select, inline text, the shell's patches (order, visibility, removals: its own stylesheet; texts: React's own text nodes), refresh only when a saved change needs the server
    ├── state/    # store (dispatch/undo/redo/autosave/lock/publish), delta (doc change → frame patch / render), history, api (BFF client), frame-bridge, context hooks
    ├── protocol.ts   # shell ↔ frame messages (validated both ways) + EDITOR_SENTINEL
    ├── registries.ts # registerField(kind, Control), registerPanel({ key, label, icon, Component })
    ├── ui.ts     # the bazaar primitives the editor builds with
    └── editor.css
src/app/%5F%5Feditor/        # `/__editor` (own root layout, outside the proxy): start/route.ts (handoff), page.tsx (shell)
src/app/api/editor/[...path]/ # the editor BFF → `/api/v1/composer/*`
src/templates/bazaar/composer/  # bazaar renderers (registry.ts, home/, banners/, product/, listing/), kit.tsx (classes the runtime needs)
messages/composer/{fa,en}/*.json  # `composer.*` copy: common (pages, zones, fields, options, reasons, hints, shell), editor, theme, sections-*, banners
```

- **Rendering.** A composed page calls `resolveDesign(template)` (draft in the editor's canvas frame, else the published design from `GET /storefront/design`, else the manifest's default composition = the classic layout) and renders a zone with `<Zone page zone design context renderers={BAZAAR_RENDERERS} kit={BAZAAR_KIT} eager={n}/>`. Every section's `load()` starts at once (memoize with React `cache`), the first `eager` visible sections are awaited, the rest stream behind their own `Skeleton`; unknown types and sections hidden on both devices are skipped; each section is wrapped in `SectionFrame` (`contents`, per-device hiding, divider bands, `data-cmp-*` in edit mode) and an error boundary. A section renderer is `{ Component, load?, Skeleton? }` (`SectionRenderer`), receiving `{ section, settings, context, data, ordinal, zone }`; `context` is `PageContext` (page, locale, now, refs, edit, shell). Mark inline-editable text with `{...editable(context, section.id, "title")}`; in edit mode an empty section renders `EmptySectionPlaceholder` (`templates/bazaar/composer/kit.tsx`). A new renderer goes in `templates/<key>/composer/<family>/` + `registry.ts` + `registry-pages.ts`; `registry.test.ts` checks renderer ↔ manifest parity for the pages in `RENDERED_PAGES`.
- **Edit mode.** The canvas is the real page in a same-origin iframe with `?_cmp=frame`. The proxy marks the render (`x-calibra-composer: frame`, always overwritten) only when an editor cookie is present; `editorContext()` then validates the session with the API before a draft is shown. In edit mode the bazaar layout renders the draft theme (`themeCss()`), mounts the frame agent and loads `composer.*` messages; shoppers get none of it. Responses to a browser with an editor cookie are `private, no-store`, `noindex` and get `Vary: Cookie` appended at the edge (`deploy/caddy/Caddyfile`; Next replaces any `Vary` a page sets); every shop response carries `frame-ancestors 'self'`, the editor itself `frame-ancestors 'none'`. A version preview is the same frame with `&_cmpv=<id>` (proxy → `x-calibra-composer-version`, read-only, rendered from `GET /composer/versions/{id}`).
- **Entry + session.** Admin "Customize shop" → `apps/admin` `POST /api/composer/launch` (form: `csrf`, `page`, `locale`) → API mints a 60 s one-time token → the launch answers a self-submitting form that POSTs `t` + `locale` to `<shop>/__editor/start` (the token never sits in a URL) → the route exchanges it server-side, forwarding the browser's `Origin` (the API only accepts this shop's admin origin, so a forwarded link signs nobody in; a GET start link is refused) and sets `__Host-calibra_editor` (httpOnly, Secure, SameSite=Strict, host-only; a production build is always `Secure`; `calibra_editor` without it only on a dev server or with `CALIBRA_EDITOR_INSECURE_COOKIE=1`) plus `calibra_editor_ui` (the admin's language: the editor interface speaks it) → a same-origin interstitial navigates to `/__editor` (never framable: `frame-ancestors 'none'`). The browser editor only calls `/api/editor/*` (allowlisted routes; writes need `Sec-Fetch-Site: same-origin`, an `Origin` equal to the Host (never `X-Forwarded-Host`), `x-composer: 1`, the right content type and size; bodies are read as a stream up to the route limit; the only client IP passed on is the edge's `X-Real-IP`).
- **Product + listing pages.** The product page's buy box (gallery → buy bar) is locked (its key features follow the page's `key_features` setting); its `details` zone renders in the column beside the mini buy box (the sticky tabs follow the order of its description / specs / reviews blocks: `composer/product/nav.ts`) and its `rails` zone below. Details blocks draw the band before themselves (not the zone's first), rails only when they have products, so PDP sections carry no divider settings. The category landing is the `landing` zone (under the fixed breadcrumbs + title); a leaf or filtered category renders `above_grid` between its title and chip bar (in the editor's frame the landing shows it too, framed). `listingDesign()` / `withDefaultSort()` / `effectiveSort()` / `sortChange()` (`catalog/design-settings.ts`) apply `default_sort` only without a URL sort (`sort=default` is the explicit shop order) and `card_style` (`standard` grid, `dense` compact cards, `list` rows on phones) on categories, `/products`, search, deals and collections.
- **Editor extension points.** `useEditor(selector)` / `useEditorStore()` (`state/context.tsx`): `dispatch(command, label, { coalesceKey })` (returns the `ConstraintReason` when refused), `can(command)`, `undo()` / `redo()`, `select()` / `hover()`, `setPage()`, `setDevice()`, `flush()`, `publish(note)`, `acquireLock()` / `takeOver()`, `dispose()`, `api` (the BFF client, e.g. `api.request("GET", "versions")`), `frame` (`frame.on(kind, handler)`, `frame.send(message)`, `frame.rects()`). State: `doc`, `refs`, `revision`, `page`, `device`, `selection`, `hover`, `history`, `saveState`, `warnings`, `lock`, `hasUnpublished`, `publishedVersion`, `notice`. Field controls: `registerField(kind, Control)`; top-bar panels: `registerPanel(...)`.
- **Editor UX.** The shell draws every piece of chrome in an overlay over the iframe (geometry in `canvas/geometry.ts`: frame boxes → overlay pixels, drop index, auto-scroll, toolbar placement); a desktop preview narrower than the `lg` step keeps 1024px and is scaled down, the phone preview is a 390px frame. Every section action goes through `toolbar/use-section-commands.ts` (one place for availability + reasons, announcements, the delete toast with Undo); deleting asks first (`toolbar/delete-dialog.tsx`, `ui.confirmRemove`). The settings sheet renders a section's `FieldDefinition[]` through the field registry (`fields/index.ts` registers the generic kinds; `slides` is the banners builder's). Text is checked with the package's plain-text rule as it is typed; inline text (`editable()` + `inline: true`) is edited in the frame and committed as one undoable step. The "add a section" gallery (`gallery/gallery.tsx`, `ui.openGallery(point)`) takes the sidebar like settings do (a bottom sheet on a phone-sized editor) while the canvas draws the insertion marker; unavailable types sit in a collapsed "Not available here" group (`catalog.ts#splitGallery`); an insert opens the new section's settings in its place. Hints (`hints-ui/collect.ts`) merge the package rules with the server's save warnings, one hint per section field (rule beats server warning), toned `setup` (untouched section: neutral) / `warning` / `tip`, laid out by `sectionHintView` (one summary card, quiet per-field captions); dismissals and the first-run tour are remembered in `localStorage` (guarded). Keyboard: `shortcuts/keys.ts` (also installed on the frame's window), outline rows (`Alt+↑/↓`, `S`, `H`, `Delete`, `Ctrl/⌘+D`), dnd-kit's keyboard sensor with localized announcements; every move is read out by the live region (`a11y/announcer.tsx`). Select stable references in `useEditor` selectors (a selector that builds a new object each call loops the store); derive objects with `useEditorDerived` / `useEditorEqual`. **Performance contract:** an edit never re-renders the frame from the server unless `state/delta.ts` says it needs server data; scrolling re-renders nothing (the overlay layer follows the frame with a transform); outline rows, settings fields, the toolbar and theme groups are memoized on the slice they show; hints are computed when idle (`useSectionHints`); the outline's drag state lives outside the UI context (`panels/outline-drop.ts`).
- **Links.** Every link setting (`link` fields, slide links) uses the link picker (`editor/fields/link-picker/`): a chip field (kind icon / thumbnail, name, path preview, open + remove) that opens the lazily loaded picker panel — a popover from 48rem, a bottom sheet below. Its list, keyboard and search logic are `@calibra/links`'s (shared with the admin's `LinkPicker`); data comes through the BFF's `links/search` + `links/resolve`. Renderers turn a stored link into a URL with `templates/bazaar/composer/links.ts#sectionHref` (the design's `refs.links`, legacy strings included); a missing or unpublished target renders no link.
- **Lazy boundary (lint).** `calibra/composer-lazy-boundary`: outside `src/composer/editor/**` nothing statically imports editor code or `@dnd-kit/*` (only the mounts). `calibra/composer-client-import`: no `"use client"` module outside the editor imports `@calibra/composer`. Verify with `node apps/web/scripts/composer-bundle-check.mjs --shop <url> [--admin <url> --email … --password …]` against `next build && next start`.
- **Scripts (dev, need a running stack).** `composer-parity.mjs capture|compare` (the home must look identical before / after a change to the default composition; captures masked countdowns, fake clock), `composer-flow.mjs` (admin → Customize → move → autosave → publish → shopper sees it), `composer-editor.mjs` (the editor UX at 1440 / 390: tour, hover + toolbar, gallery insert + undo, keyboard moves, phone preview, publish summary, rollback, take-over; publishes once and restores), `composer-bundle-check.mjs`, `composer-perf.mjs` (fps, long tasks, script / layout / style / paint, React commits and RSC / action / BFF requests per interaction, in the editor and the frame; `--via` opens a build on another port; `--components` counts renders per component).

## Known API gaps (not faked in the UI)

- Merchandising banners: `getPlacements()` (`GET /storefront/placements`) still feeds the bazaar banner sections whose `source` names a legacy placement (`home_hero`, `home_promo`, `home_duo_*`); a shop without live hero banners gets the generated product hero (`home/hero.tsx`). The bazaar home, the product page below its buy box and the category landing / above-grid blocks come from the Composer (see **Composer**). No shop pages (about/contact) yet; the footer has no contact block. Deals (`/storefront/deals`) and collections (`/collections/{slug}`, `/storefront/home-collections`) are served.
- The product page's related rail uses the payload's `related_product_ids` (published cross-sells then upsells, fetched with `GET /products?include=…`) and falls back to same-category products when a product has none.
- No guest order lookup by `order_key` — the success page shows order details only to signed-in shoppers; guests see the number.
- Cart/order lines expose net `subtotal` / `total` (ex-VAT when prices include tax) but no gross line total, so lines show the unit price; the summary shows the API's totals.
- A line's captured price is never re-priced by the API; "use the new price" replaces the line (remove + add at today's price).
- Downloads list has ids only (no product/file name). Category filtering matches direct links only (a parent category does not include its children's products). One attribute facet at a time.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
