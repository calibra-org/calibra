# apps/web

The **starter storefront template** (`template_key: default`): a complete, working shop on top of the storefront API — browse, search, product page, cart, coupons, checkout, online payment through the shop's gateways, phone OTP sign-in, account, orders, addresses, downloads, and reviews. It is meant to be cloned and extended per client, and to be the reference a larger template (e.g. a Digikala-style one) is built from. Next.js 16 App Router, Tailwind v4, next-intl (Persian default + English).

Repo-wide rules in the root [`AGENTS.md`](../../AGENTS.md) apply. Storefront specifics:

- **Pure Tailwind, hand-written components.** No shadcn, no Radix, no class-variance-authority, never `@calibra/panel-kit` (lint-enforced). `cn()` from `@calibra/shared`; icons from `lucide-react`.
- **Semantic colour tokens only** (`bg-background`, `text-accent`, `bg-danger-soft`, …) — raw palette utilities are a lint error. **Logical utilities** (`ms-*`, `pe-*`, `start-*`, `text-start`) so RTL just works.
- **JSDoc comments only**, no inline `//` (pragmas excepted, with a reason).
- **Money is never computed here.** Every amount is the API's (Rial minor units); the UI only formats it through the shop's own currency config (`GET /currency` → `formatPrice`). Totals boxes list the API's numbers (`lib/cart.ts#totalRows`); they are not re-added.

## Structure

```
src/
├── proxy.ts                  # Host → tenant → (platform page | next-intl locale routing)
├── app/
│   ├── [locale]/             # every shop page (fa at /, en at /en/…)
│   │   ├── layout.tsx        # <html lang/dir>, theme stylesheet, header/footer/bottom nav, providers
│   │   ├── page.tsx          # home: branded hero, categories, product rails
│   │   ├── products/ search/ categories/ category/[slug]/   # catalog (CatalogView)
│   │   ├── product/[slug]/   # PDP (slug or numeric id → redirects to the localized slug)
│   │   ├── cart/  checkout/  checkout/success/  checkout/failed/
│   │   ├── login/            # phone OTP
│   │   └── account/          # overview+profile, orders, orders/[id], addresses, downloads (auth-gated layout)
│   ├── platform/             # shop not found / closed / misrouted (no tenant, bilingual)
│   └── api/                  # route handlers: health, search suggestions
├── actions/                  # server actions — the ONLY write path (cart, checkout, auth, account)
├── components/               # layout/ product/ catalog/ cart/ checkout/ account/ auth/ ui/ money.tsx
├── lib/
│   ├── api.ts                # the only SDK client factory (locale + tenant + bearer + cart cookie)
│   ├── data.ts               # read loaders (React cache), typed from @calibra/sdk schemas
│   ├── session.ts            # storefront cookies: session token, mirrored cart_token, theme
│   ├── tenant/               # resolve-host, current tenant, branding → CSS variables
│   ├── i18n/                 # routing / request / navigation (always import Link etc. from here)
│   └── format.ts cart.ts variations.ts catalog-query.ts sanitize-html.ts phone.ts errors.ts …
└── styles/globals.css        # design tokens (@theme) + .rich-text
messages/{fa,en}.json         # UI copy (payment reason texts mirror apps/api/resources/lang/*/payments.json)
```

## Data flow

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

Env: `NEXT_PUBLIC_API_BASE_URL` (required), `API_BASE_URL` (optional server-side override, e.g. an internal URL), `NEXT_PUBLIC_SHOPS_ROOT`, `NEXT_PUBLIC_DEFAULT_LOCALE`, `NEXT_PUBLIC_TEMPLATE_KEY` (default `default`), `NEXT_PUBLIC_MEDIA_URL` (production bucket/CDN origin for `next/image`; dev allows `localhost`).

Checks: `pnpm --filter @calibra/web typecheck`, `pnpm --filter @calibra/web test` (Node's built-in test runner with a small resolve hook in `tests/register-ts.mjs` — pure helpers only: money/locale formatting + currency labels, cart totals rows + line issues/limits, API error → message mapping, checkout validation, theme contrast derivation, variation matching, catalog URL state, sanitizer, phone, host resolution), `pnpm --filter @calibra/web build`.

## Try a real purchase locally

1. `just spin --with-web`, then open the admin for aurora (`https://aurora.admin.local.calibra.localhost:13143`, `admin@bulk.calibra.dev` / `Passw0rd1!`).
2. **Settings → Payments → درگاه آزمایشی (mock PSP)**: enable it. Cash on delivery is on by default; bank transfer shows its IBAN at checkout once filled in.
3. **Settings → Advanced → checkout return URLs**: success `https://aurora.web.local.calibra.localhost:13143/checkout/success`, failed `…/checkout/failed`. Left empty, dev returns land on the API's own `/__mock/shop/checkout/*` pages instead of the shop.
4. Open the shop, add something to the cart, try a code (the bulk seed has `BULK_WELCOME10`, `BULK_SUMMER15`, …), go to checkout.
5. Sign in with any `09…` number (avoid numbers ending `0000`–`0003`: those are the mock SMS gateway's failure receptors). The code is in the **mock SMS inbox**, `http://localhost:13134/__mock/sms` (the login and checkout pages link it in dev).
6. Fill the address, pick a delivery rate and **درگاه آزمایشی**, pay. On the mock page pick an outcome: **success** → order success page; **insufficient funds / cancel / …** → failure page with the reason and "pay again"; **delayed settlement** → "confirming payment".
7. See the order under **Account → Orders** (status timeline, totals) and in the admin's order list.

## Extending or replacing it (future templates)

- A new template is a **separate deployment** with its own `NEXT_PUBLIC_TEMPLATE_KEY`; the API's per-tenant `template_key` routes shops to it, and this app shows "misrouted" for the others. Fork `apps/web`, or keep this app and swap the presentation.
- **Keep** (template-agnostic plumbing): `proxy.ts`, `lib/api.ts`, `lib/session.ts`, `lib/data.ts`, `lib/tenant/*`, `lib/i18n/*`, `src/actions/*`, and the pure helpers in `lib/` — they carry the business rules (never recompute money, idempotent submit, cart-cookie mirroring, slug locale switching, sanitizer).
- **Replace freely** (presentation): `components/**`, `styles/globals.css` tokens, page layouts. Pages are thin compositions of loaders + components, so a denser Digikala-style home/PDP/listing replaces components and page JSX without touching the data layer.
- Add shop-facing copy to both `messages/*.json`; new API needs go into `docs/api/reference/openapi/storefront/**` + `pnpm --filter @calibra/sdk codegen`, never hand-written fetches.

## Known API gaps (not faked in the UI)

- No merchandising endpoints (banners, home sections, shop pages like about/contact) — the hero is built from branding + featured products; the footer has no contact block.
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
