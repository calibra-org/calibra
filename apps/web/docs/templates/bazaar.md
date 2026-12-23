# Bazaar template: spec

`template_key: bazaar` is the second storefront template in `apps/web`. It is a dense, mobile-first marketplace experience for Persian/RTL shops. Every shop picks a template per tenant (`tenants.template_key`, editable in the console). The `default` template stays exactly as it is.

Research behind this spec: `~/calibra-org/research/digikala-storefront/analysis/01…10-*.md`. Screenshots are in `…/captures/{desktop,mobile}/<group>/`.

> **Design boundary.** Bazaar takes the reference marketplace's *patterns and quality bar*: information density, the big-search header, the category mega menu, deals with countdowns, ranked lists, PLP chips and filters, the PDP buy box and tabs, the cart "next purchase" tab, the checkout steps, and the mobile bottom nav and sticky bars. It does **not** take its brand. Never use its name, logo, red identity, mascot, illustrations, icons or copy. Bazaar's colour comes from each shop's own accent (`branding.palette`), its logo/name from `branding`, icons from `lucide-react`, and its empty states are icon-based, not illustrations.

---

## 1. Architecture

### 1.1 Decision: one app, one route tree per template, chosen by a proxy rewrite

```
src/app/
├── [locale]/               default template (unchanged; its own root layout)
├── bazaar/[locale]/        bazaar template: a second root layout + every shop route
├── platform/               shop not found / closed / misrouted (unchanged)
├── api/                    route handlers (shared BFF: health, suggest, + new read endpoints)
└── global-not-found.tsx    optional: needed only if a URL matches no tree (multiple root layouts)
```

`proxy.ts` already fetches the tenant on every request. It now looks up `tenant.template_key` in a **template registry** and rewrites internally to that template's route tree. The visitor's URL never changes:

| Visitor URL | default shop → internal | bazaar shop → internal |
| --- | --- | --- |
| `/` | `/fa` | `/bazaar/fa` |
| `/product/x?ref=1` | `/fa/product/x?ref=1` | `/bazaar/fa/product/x?ref=1` |
| `/en/cart` | `/en/cart` | `/bazaar/en/cart` |

```ts
/** src/lib/templates/registry.ts: template-agnostic, imported by proxy + server code. */
export const TEMPLATES = {
    default: { key: "default", routePrefix: "" },
    bazaar: { key: "bazaar", routePrefix: "/bazaar" },
} as const;
export type TemplateKey = keyof typeof TEMPLATES;
export function resolveTemplate(key: string | null | undefined): (typeof TEMPLATES)[TemplateKey] | null;
/** The first path segment of every non-empty routePrefix: reserved, never a shop path. */
export const RESERVED_SEGMENTS: ReadonlySet<string>;
```

How the proxy works after the change (replaces the `TEMPLATE_KEY !==` check):

1. Resolve host → tenant (unchanged). Unknown `template_key` → `/platform/misrouted`. An optional `TEMPLATE_KEYS` allow-list (server-only, read at runtime; no valid key → `default` only) (comma-separated, default: every registered key) keeps the old "one deployment per template" option.
2. If the request path's first segment is a reserved segment (`/bazaar/...`), return a 404 rewrite to the active tree's catch-all. This is defence in depth. Without it the path would still 404, but nobody should be able to address the internal tree directly.
3. Run next-intl (`handleI18n`) as today. A redirect (`location`) passes through unchanged.
4. Build the target. Take `x-middleware-rewrite` (absolute URL) if next-intl set one, else `request.url`, and prefix the pathname with `routePrefix`. For `default` (prefix `""`) keep today's exact code path, so nothing regresses.
5. For a prefixed template, always return `NextResponse.rewrite(target, { request: { headers } })`, where `headers` = the request headers + every `x-middleware-request-<name>` value next-intl put in `x-middleware-override-headers` (copy them across) + `x-raayti-tenant`, `x-raayti-tenant-data`, `x-raayti-template`. Copy next-intl's cookies onto the response.
6. **Dev-only preview:** when `NODE_ENV !== "production"` (or `TEMPLATE_PREVIEW=1`), `?template=<key>` sets the cookie `raayti_template_preview` and `?template=` clears it. While the cookie is present it overrides `tenant.template_key`. Builders preview bazaar on any shop from their own worktree dev server without flipping the tenant, which would break the main checkout's dev server until merge.
7. The matcher must **not** exclude `bazaar`. Today it excludes `api|platform|_next|…`. Keep that list as is.

**Why this approach and not a layout-level switch** (`if (template === "bazaar") return <BazaarHome/>` in every page):

- **Every file convention stays per template.** `layout`, `loading`, `error`, `not-found`, `template`, metadata, `generateMetadata` and route segment config are static per segment, and a runtime switch cannot give `loading.tsx` two skeletons. Separate trees give bazaar its own skeletons, error pages and root `<html>` (its own stylesheet, providers and shell).
- **Zero coupling in page files.** Default pages are untouched. No `if/else` spreads across ~40 routes, and a third template is a new folder + one registry line.
- **Route structure can differ.** Bazaar can add routes (e.g. `/product/[slug]/review` for the full-screen mobile review form) without the default template knowing.
- **Code splitting is natural.** Each tree's client islands load only on its routes, and each root layout imports only its own CSS.
- **Same URLs and same data plane.** Server actions, `/api/*` route handlers, cookies, the cart cookie mirroring, `lib/data.ts` loaders and `next-intl` (`[locale]` is still the segment under each tree, so `getRequestConfig` reads `requestLocale` unchanged) all work as they do now. Client navigation and prefetch hit public URLs, and the proxy rewrites them consistently.
- **Multiple root layouts are a documented Next 16 pattern** (`node_modules/next/dist/docs/01-app/01-getting-started/02-project-structure.md#creating-multiple-root-layouts`). `app/[locale]` + `app/platform` already use it. A shop never navigates across trees, so the full reload between root layouts never happens.

Static `bazaar` beats dynamic `[locale]` at the app root, so `/bazaar/fa/...` never resolves to the default tree with `locale="bazaar"`.

### 1.2 Route parity (mandatory)

Bazaar must serve **every public path the default tree serves**, because emails, gateway return URLs, alert unsubscribe links and the language switcher point at them:

`/`, `/products`, `/search`, `/categories`, `/category/[slug]`, `/product/[slug]` (slug **or numeric id** → localized-slug redirect), `/cart`, `/checkout`, `/checkout/success`, `/checkout/failed`, `/login`, `/verify-email`, `/alerts/unsubscribe`, `/account`, `/account/{orders,orders/[id],orders/[id]/return,orders/[id]/invoice,returns,returns/[id],reviews,addresses,profile,downloads,lists,lists/[id],recently-viewed,alerts}`, plus `[...rest]` → not-found.

Bazaar-only additions: `/product/[slug]/review` (full-screen write-review on mobile; desktop uses a dialog), `/deals` (on-sale listing with countdown cards; it may simply render the listing with `on_sale=1` and a deals header), `/brands` (optional brand index).

Add a unit test (`src/lib/templates/route-parity.test.ts`) that walks both `app/[locale]` and `app/bazaar/[locale]` with `fs` and fails when a default `page.tsx` path has no bazaar counterpart.

### 1.3 What is shared, what is per template

```
src/
├── proxy.ts                         shared (template rewrite)
├── actions/*                        shared: the ONLY write path (unchanged)
├── lib/
│   ├── data.ts api.ts session.ts tenant/* i18n/* …   shared (unchanged)
│   ├── templates/registry.ts        NEW shared
│   ├── page-models/*.ts             NEW shared server functions extracted from default pages
│   │                                (product slug/id redirect + related, category resolve,
│   │                                 checkout preselection, order detail bundle, account counts…)
│   └── client/                      NEW shared client data layer (TanStack Query)
│       ├── query-provider.tsx       QueryClientProvider (staleTime 30s, retry 1, no refetchOnWindowFocus for cart)
│       ├── keys.ts                  query-key factory: cart, favorites, suggest(q), products(query), counts…
│       ├── use-cart.ts              cart query + mutations (see 1.4)
│       ├── use-favorites.ts         favorites set + optimistic toggle (wraps actions/lists)
│       ├── use-suggest.ts           debounced suggestions (/api/suggest)
│       ├── use-infinite-products.ts infinite listing (/api/products)
│       ├── use-recent-searches.ts   localStorage, max 8, try/catch guarded
│       └── use-countdown.ts         one shared 1s ticker (single interval for all countdowns on the page)
├── components/**                    default template presentation (unchanged)
├── templates/bazaar/                NEW bazaar presentation
│   ├── styles.css                   Tailwind entry + bazaar tokens (§3)
│   ├── ui/                          primitives (§4.1)
│   ├── shell/                       header, mega menu, search, bottom nav, footer (§4.2)
│   ├── product/                     cards, price, rating, rails (§4.3)
│   ├── catalog/ pdp/ cart/ checkout/ account/ home/ auth/   page sections (§4.4–4.8)
│   ├── lib/*.ts (+ *.test.ts)       pure helpers (filter model ↔ URL, countdown math, rank lists…)
│   └── views/*.tsx                  one view per route; app/bazaar/** page files stay thin
└── app/bazaar/[locale]/**           thin route files: params → page-model/loaders → view
```

Rules:

- `app/bazaar/**/page.tsx` does: params → `setRequestLocale` → loaders / page-models → `<SomeView …/>`. No markup beyond the view, and no business rules.
- Bazaar views and components **never** call the SDK. They use `lib/data.ts` (server), `src/actions/*` (writes) and `lib/client/*` (client reads through BFF route handlers).
- The default template **may** adopt `lib/client/*` later. It is not required tonight.
- Money is never computed: totals are the API's (`totalRows`), and per-unit prices come from `effective_price` + `regular_price` + `on_sale`. **Never read `sale_price` alone**, because it stays set after the sale window ends (see gap G3).

### 1.4 Client data with TanStack Query (BFF-preserving)

The browser still never calls the API directly.

| Need | Query fn | Notes |
| --- | --- | --- |
| Cart | `reloadCart()` server action, `initialData` = layout's `getCart()` | Mutations (`addToCart`, `updateCartLine`, `removeCartLine`, `saveForLater`, coupons, rates, slots) run as `useMutation` around the existing actions. On `{ ok: true, data: cart }` → `setQueryData(keys.cart, cart)`. On failure with `cart` → adopt it (server truth). Quantity steps stay optimistic + debounced (port `components/cart/quantity-stepper.tsx` behaviour). |
| Favorites | `initialData` from `getFavoriteIds()` | Optimistic toggle → `setFavorite`; guests → `rememberPendingFavorite` + `/login?next=`. |
| Suggestions | `GET /api/suggest?q=&locale=` | `enabled: q.length >= 2`, 200 ms debounce, `placeholderData: keepPreviousData`. |
| Infinite listing | **new** `GET /api/products?…` route handler | Mirrors `toProductQuery()` (same params as the page URL). Returns `{ data, meta }` trimmed to card fields. The first page comes from the server render (`initialData`), and later pages come from scrolling (IntersectionObserver sentinel). |
| Order tab counts, live stock on PDP (optional) | route handlers | Only when the server render isn't enough. |

**Reads use route handlers, not server actions.** Next runs server actions one at a time per client and never caches them. Route handlers run in parallel and can send `cache-control`. Route handlers live under `/api` (outside the proxy) and resolve the tenant from `Host` like `api/suggest/route.ts` does.

Providers in the bazaar root layout (outer → inner): `NextIntlClientProvider` → `DirectionProvider` (Base UI, `dir` from locale) → `QueryProvider` → `MoneyProvider` (existing) → `ToastProvider` (bazaar, Base UI Toast) → `LocaleAlternateProvider` (existing) → shell.

---

## 2. Dependencies (approved by the founder; add via the pnpm catalog)

| Package | Version (catalog) | Already in catalog? | Used for |
| --- | --- | --- | --- |
| `@base-ui/react` | `^1.9.0` | yes (admin, platform, panel-kit use it) | Dialog, Drawer (swipe sheets), Popover, NavigationMenu (mega menu), Menu, Tabs, Accordion, Select, Slider (price range), Checkbox, Radio, Switch, Toast, OTPField (login), ScrollArea, DirectionProvider, Collapsible |
| `@tanstack/react-query` | `^5.108.4` | yes | client data (§1.4) |
| `embla-carousel-react` | `8.6.0` (exact pin, like neighbours) | **no, add** | hero carousel, PDP gallery (swipe, RTL `direction: "rtl"`, loop) |
| `embla-carousel-autoplay` | `8.6.0` | **no, add** | hero autoplay (paused on hover/focus/reduced-motion) |
| `motion` | `^14.14.0` | yes | optional: add-to-cart fly/scale feedback, sheet spring. Keep it to client islands, and respect `prefers-reduced-motion`. |

Steps: `pnpm-workspace.yaml` → `catalogs.default` (add the two embla entries); `apps/web/package.json` → `"@base-ui/react": "catalog:"`, `"@tanstack/react-query": "catalog:"`, `"embla-carousel-react": "catalog:"`, `"embla-carousel-autoplay": "catalog:"`, `"motion": "catalog:"`; then `pnpm install`.

Not added: vaul (Base UI Drawer covers it), swiper (embla is lighter and headless), react-query-devtools (not needed in a shop), a select/date lib (existing `lib/jalali.ts` + `lib/delivery-slots.ts` cover dates).

Product rails do **not** use embla. They are native horizontal scrollers (`overflow-x-auto snap-x`), server-rendered, with arrow buttons on desktop that call `scrollBy`. They cost 0 KB JS on touch devices and give the best SSR/LCP.

`apps/web/AGENTS.md` update (the Foundation agent writes it): replace the "Pure Tailwind, hand-written components. No shadcn, no Radix…" bullet with:

> **Per-template UI rules.** The `default` template (`src/components/**`, `src/app/[locale]/**`) stays pure Tailwind with hand-written components: no shadcn, no Radix, no Base UI, no class-variance-authority. The `bazaar` template (`src/templates/bazaar/**`, `src/app/bazaar/**`) may use **Base UI** (`@base-ui/react`) for headless primitives, **TanStack Query** (through `src/lib/client/*`), **embla-carousel** and **motion**. Both templates keep: Tailwind v4 only, semantic tokens, logical utilities, `lucide-react` icons, JSDoc-only comments, no `@raayti/panel-kit`, light-only (no `dark:`), and the shared data plane (`lib/data.ts`, `src/actions/*`, BFF route handlers).

Also update the AGENTS.md "Structure" tree and the "Extending or replacing it" section (templates are now route trees in one deployment, not separate deployments), and `lib/tenant/constants.ts`'s `TEMPLATE_KEY` JSDoc.

Optional lint hardening (`.oxlintrc.json` override for `apps/web/src/components/**` + `apps/web/src/app/[[]locale]/**`): `no-restricted-imports` for `@base-ui/react`, `embla-carousel-*`, `@tanstack/react-query`. This keeps the default template pure mechanically.

---

## 3. Design tokens (light-only, shop-branded)

`src/templates/bazaar/styles.css` is imported **only** by `app/bazaar/[locale]/layout.tsx`. The default `globals.css` gets `@source not "../templates/bazaar";` so neither template's CSS carries the other's utilities.

```css
@import "tailwindcss" source(none);
@source "../../templates/bazaar";
@source "../../app/bazaar";

@theme { … }
```

### 3.1 Inherited semantic names (must match default so `themeStylesheet()` brands bazaar unchanged)

`background, surface, muted, raised, field, border, border-strong, foreground, muted-foreground, accent, accent-hover, accent-foreground, accent-ink, ring, accent-soft, success(+ -ink, -soft), warning(+), danger(+), info(+), sale, sale-foreground, sale-ink, star, overlay`. Fallback values are the same as `globals.css`. The root layout injects `<style id="shop-theme">{themeStylesheet(palette)}</style>` exactly as the default layout does. No `dark:`, no `prefers-color-scheme`.

Bazaar visual intent: **white canvas** (`background` = surface white), structure from hairline `border`s and `muted` wells, colour only from the accent and status roles.

### 3.2 Bazaar-only tokens (aliases first, so a future per-shop override is one line)

| Token | Value | Use |
| --- | --- | --- |
| `--color-deal` / `--color-deal-foreground` | `var(--color-accent)` / `var(--color-accent-foreground)` | deals band background, deal badge |
| `--color-deal-ink` | `var(--color-accent-ink)` | "special offer" text label on cards |
| `--color-fast` / `--color-fast-foreground` | `var(--color-info)` / white | delivery-speed badge |
| `--color-divider` | `var(--color-border)` | hairlines (grid lines, list rows) |
| `--color-band` | `var(--color-muted)` | 8px section separators on mobile |
| `--color-scrim` | `oklch(18% 0.02 264 / 0.45)` | overlays/sheets |
| `--color-chip` / `--color-chip-active` | `var(--color-surface)` / `var(--color-accent-soft)` | filter/sort chips |

### 3.3 Type scale (Tailwind `--text-*` with line-heights)

| Token | Size / LH | Weight (in class) | Role |
| --- | --- | --- | --- |
| `text-caption` | 11px / 1.6 | 500 | currency label, badges, struck price, timestamps |
| `text-body-sm` | 12px / 1.8 | 400–500 | card titles (2-line box = `h-[2lh]`), meta, filter rows |
| `text-body` | 14px / 1.9 | 400–500 | body, list rows, buttons, mobile card titles |
| `text-title-sm` | 16px / 1.6 | 700 | rail/section titles, sidebar headings |
| `text-title` | 18px / 1.6 | 700 | page section titles |
| `text-headline` | 20px / 1.6 | 700 | PDP title, page titles |
| `text-display` | 28px / 1.4 | 800 | hero only |
| `text-price-sm` / `text-price` / `text-price-lg` | 14 / 16 / 20px, LH 1.4 | 700, `tabular-nums` | prices |

Font: `--font-sans` from `lib/fonts.ts` (Vazirmatn first, Inter fallback), the same as default. Persian digits via `formatNumber`/`localDigits`. Latin model names in titles go inside `<bdi>`.

### 3.4 Shape, elevation, layout, motion

| Group | Tokens |
| --- | --- |
| Radius | `--radius-control: 0.5rem` (inputs, buttons), `--radius-card: 0.5rem`, `--radius-tile: 0.75rem`, `--radius-banner: 1rem`, `--radius-sheet: 1rem` (top corners), `--radius-pill: 9999px` |
| Shadow | `--shadow-header` (hairline + 0 2px 8px /6%), `--shadow-card-hover` (0 4px 16px -6px /16%), `--shadow-float` (bottom nav/FAB: 0 8px 24px -8px /24%), `--shadow-popover` (mega menu, dropdowns), `--shadow-bar` (sticky bottom bars, upward) |
| Layout | `--container-shop: 84rem` (1344px, `max-w-shop`), gutter `px-4` (16px) on all breakpoints, `lg:px-6`; sticky offsets `--header-h: 3.5rem` (mobile) / `4rem` (lg) + `--nav-h: 2.75rem` (lg), exposed as `--sticky-top` |
| Z-index (utilities via `@utility`) | `z-header` 40, `z-bottom-nav` 40, `z-sticky-bar` 30, `z-overlay` 50, `z-toast` 60 |
| Motion | `--ease-out-expo`; durations 150 (hover), 250 (sheets/menus), 350 (hero). Every animation is behind `motion-safe:` |
| Breakpoints | Tailwind defaults. Base = 360–639 (mobile), `md` 768 (grid cards, popovers instead of sheets), `lg` 1024 (desktop header nav row, filter sidebar, 3-column PDP), `xl` 1280 (4–5 col grids) |

Density targets: list/filter/menu rows 52–56px; chips 32px (`h-8`); inputs and buttons 44px (`h-11`), sticky-bar buttons 48px; rail card 152px wide on mobile (2.4 visible) and 168px on desktop; PLP grid 2 cols on md, 3 on lg, 4 on xl, hairline-divided (no gaps, no card shadows; hover = `shadow-card-hover`).

All lint rules apply: semantic tokens only (the new token names have no numeric palette suffix, so `raayti/semantic-tokens` stays happy), logical utilities (`ms-`, `pe-`, `start-`, `text-start`; mirror chevrons/arrows with `rtl:-scale-x-100`).

---

## 4. Component library (`src/templates/bazaar/**`)

Conventions: server components by default, and `"use client"` only for islands (marked ⚡). Props are typed, variants are a `variant` union with a lookup map (no cva). `className` merges through `cn()`. Every interactive element has a visible `focus-visible:ring-2 ring-ring`, an accessible name and 44px hit targets on touch.

### 4.1 Primitives (`ui/`)

| Component | Props / variants | Notes |
| --- | --- | --- |
| `Button` | `variant: "primary" \| "secondary" \| "outline" \| "ghost" \| "danger-ghost"`, `size: "sm"(32) \| "md"(44) \| "lg"(48)`, `block?`, `loading?`, `iconStart?`, `iconEnd?`, `render?` (Base UI `useRender` for Link) | Spinner through the existing spinner pattern |
| `IconButton` | `label` (required, sr-only), `size`, `variant: "ghost" \| "surface"`, `badge?: number \| "dot"` | header and toolbar icons |
| `Badge` | `tone: "sale" \| "deal" \| "fast" \| "success" \| "warning" \| "neutral" \| "accent"`, `size: "xs" \| "sm"`, `shape: "pill" \| "tag"` | discount `%`, "special offer", "fast", "only N left" |
| `CountBadge` | `count`, `max=99` | tabs and icons |
| `Chip` ⚡ | `active?`, `iconStart?`, `trailing?: "chevron" \| "close" \| number`, `as link or button` | chip bar, recent searches |
| `Sheet` ⚡ | `open`, `onOpenChange`, `title`, `side: "bottom" \| "end" \| "full" \| "screen"` (`screen` = full screen on phones, centred dialog from `md`), `footer?`, `snap?: "auto" \| "full"` | Base UI **Drawer** for `bottom` (swipe to dismiss, drag handle), Dialog for `end`/`full`; `md:` turns `bottom` into a centred dialog |
| `Popover` ⚡ | Base UI Popover wrapper, `align`, `sideOffset` | added-to-cart, account menu |
| `Tabs` ⚡ | `items: {value,label,count?}[]`, `variant: "underline" \| "pill"`, `sticky?` | Base UI Tabs with an animated indicator |
| `Accordion` ⚡ | Base UI Accordion | footer (mobile), filters (desktop) |
| `Switch`, `Checkbox`, `RadioGroup`, `Slider` ⚡ | Base UI wrappers, token-styled | filters, checkout |
| `Field`, `Input`, `Textarea`, `Select` ⚡ | label, hint, error, `dir="ltr"` for phone/postal | forms |
| `Countdown` ⚡ | `endsAt: string`, `size: "sm" \| "md"`, `tone: "onDeal" \| "default"`, `onExpire?` | `hh:mm:ss` boxes in Persian digits; one shared ticker (`use-countdown`); renders nothing when expired; SSR renders the static remaining time to avoid layout shift |
| `Skeleton` | `shape: "line" \| "block" \| "circle"` | matches the final layout per view |
| `EmptyState` | `icon` (lucide), `title`, `body?`, `action?` | no illustrations |
| `Toast` ⚡ | Base UI Toast, `tone`, action | dark pill above the bottom nav on mobile, bottom-start on desktop |
| `StickyActionBar` | `children`, `above?: ReactNode` (urgency/hint row) | `fixed bottom-0 inset-x-0 z-sticky-bar pb-[env(safe-area-inset-bottom)] shadow-bar`, mobile only (`lg:hidden`) |
| `Breadcrumbs` | `items: {label,href?}[]` | horizontally scrollable on mobile |
| `SectionHeader` | `title`, `subtitle?`, `icon?`, `href?` ("see all ›"), `countdown?: string`, `tone: "plain" \| "onDeal"` | used by every rail and grid |
| `Separator` | `variant: "hairline" \| "band"` | `band` = 8px `bg-band` full-bleed on mobile |

### 4.2 Shell (`shell/`)

| Component | Behaviour |
| --- | --- |
| `Header` | **Mobile:** 56px. On home it shows the search pill (full width, `bg-muted`, radius 12, logo or monogram inside at the start) + the delivery city (a pin over its name). Inner pages show back ✕/→ + compact search pill + cart. PDP uses `PdpToolbar` (close, search, cart, share/overflow). The account is in the bottom bar. **Desktop (lg):** main row 64px (logo, 560px search pill, account menu, divider, cart with badge) + nav row 44px (`CategoriesTrigger`, 4–6 top categories as links, `DeliverToChip` at the end). On scroll down the nav row collapses (`translate-y`) and the main row stays pinned with `shadow-header`; it returns on scroll up. Uses one tiny scroll-direction hook. |
| `MegaMenu` ⚡ | Base UI **NavigationMenu** (hover + keyboard, delay 120ms). Panel ~1100×560: root-category rail at the start (icons from category `image_url` thumbnails or a lucide fallback), content = "All of ‹root› ›" + level-2 headings (bold, accent tick) with level-3 links, in CSS multi-columns (`columns-4`). Tree built once on the server from `getCategories()` and passed as props. Mobile equivalent: `/categories` page. |
| `SearchPanel` ⚡ (desktop) / `SearchOverlay` ⚡ (mobile) | One `SearchController` model. Empty query shows **recent** chips (localStorage, clear) + **popular** chips (top root categories) + one rail "best sellers" (server-provided). Typing shows category matches (client filter over the tree, "‹q› in ‹category›") + product rows from `useSuggest` (thumb, name, price). Enter or "see all results" → `/search?q=`. Keyboard: ↑↓, Enter, Esc; `/` or Ctrl+K focuses (desktop). Overlay is a full-screen Base UI Dialog with autofocus. |
| `DeliverToChip` / `DeliverToSheet` ⚡ | Reuses `lib/deliver-to.ts` + `actions/location.ts` + the address-picker logic: saved addresses (signed in) or `PlacePicker` (guest): search every city by name, tap a large one, or open a province; one tap saves and closes. `GET /api/regions/places` holds the list, warmed on hover. |
| `BottomNav` ⚡ | Floating pill (`fixed bottom-4 inset-x-0 mx-auto w-[min(20rem,calc(100%-2rem))] h-14 rounded-pill shadow-float`), 5 items: Home, Categories, Cart (badge), Wishlist (or Orders), Account. Active = filled accent-soft circle + accent icon. Tapping the active item scrolls to top. Hidden via a context flag on PDP, cart (the checkout bar replaces it), checkout, login. Sets `--bottom-nav-space` so pages pad their end. `lg:hidden`. |
| `Footer` | Trust row (5 shop-neutral promises: secure payment, return policy, support, original goods, fast delivery, with lucide icons; copy in `bazaar.footer.*`), link columns (shop pages: categories, account, cart, help → existing routes), shop name/tagline/monogram, "back to top". Mobile: link groups in an `Accordion`. No contact block (no API) and no SEO paragraph unless the tagline exists. |
| `AccountMenu` ⚡ | Desktop popover from the header avatar: name/phone, orders, lists, addresses, sign out. Guests get "Sign in". |

### 4.3 Product display (`product/`)

| Component | Props / variants |
| --- | --- |
| `ProductCard` | `product: Product`, `variant: "compact"` (rail, 152/168px, image, 2-line name, price block, optional countdown) \| `"grid"` (PLP grid cell, hairline borders from the parent, deal label, image, name 2–3 lines, rating, badges, price, countdown, wishlist heart on hover) \| `"row"` (mobile list row: image 112px at the start, info at the end) \| `"mini"` (cart suggestions/added-to-cart: 64px image, name, price, `+` add button) \| `"ranked"` (big index number + mini layout). Props: `rank?`, `showCountdown?`, `priority?` (LCP image), `sizes`. One component, a variant map; every variant uses the same sub-parts below. |
| `ProductImage` | `next/image`, square, `object-contain`, `bg-surface` padding, `sizes` per variant, fallback = muted tile + package icon. Reuse the default `components/product/product-image.tsx` logic. |
| `PriceBlock` | `regular`, `effective`, `onSale`, `size: "sm" \| "md" \| "lg"`, `layout: "stacked" \| "inline"`. Struck regular + `Badge tone="sale"` with `%` (existing `discountPercent`) + price + caption currency label. Built on `components/money.tsx` (`useMoney`/`formatPrice`), so there is only one formatting path. Out of stock → "ناموجود" in muted text, no price. |
| `Rating` | `average`, `count?`, `size`. Renders nothing when there are no reviews. Needs gap G1 for list cards. |
| `SwatchDots` | `colors: string[]` (PDP/detail only until the API exposes list swatches) |
| `HeartButton` ⚡ | `productId`, `variant: "icon" \| "rail"`. Uses `use-favorites`. |
| `Rail` | `title`, `href?`, `products`, `variant: "plain" \| "deal" \| "boxed"`, `cardVariant`, `countdownTo?`. Native scroller with snap, edge fade, desktop arrow buttons ⚡ (tiny island), `aria-roledescription="carousel"` region semantics. |
| `DealsRail` | `products`, `endsAt` (soonest `sale_ends_at`), `href`. Accent band: start block (icon, title, `Countdown tone="onDeal"`, "see all" outline button) + compact cards on white tiles. |
| `GridCard` | `title`, `href`, `products` (4) → 2×2 mini tiles + full-width "see products ›" |
| `RankedList` | `title`, `products` (9–12) → 3 columns of `ranked` rows on desktop, a horizontal pager of 3-row columns on mobile |
| `CategoryTiles` | `categories`, `shape: "circle" \| "square"`, `layout: "scroll" \| "grid"` |
| `BrandTiles` | `brands` (logo tile with name under; text-only tile when there is no image) |
| `HeroCarousel` ⚡ | `slides: HeroSlide[]` (built server-side, §5.1). Embla (loop, RTL, autoplay 5s, pause on hover/focus/hidden tab/reduced motion), dots + desktop arrows, first slide `priority`. Mobile: inset card radius 16, aspect 2/1. Desktop: full-bleed aspect ~3.6/1 (400px). |
| `ShortcutTiles` | root categories as 56px circles with 2-line labels, `scroll` on mobile, 8–10 per row on desktop |
| `TrustBadges` | `layout: "row" \| "grid"` |

### 4.4 Catalog (`catalog/`)

| Component | Behaviour |
| --- | --- |
| `ListingView` | One listing for `/products`, `/search`, `/category/[slug]` (leaf), `/deals`. Props: `title`, `initial: {data, meta}`, `params: CatalogParams`, `facets`, `context: "category" \| "search" \| "all" \| "deals"`. |
| `FilterModel` (`lib/filter-model.ts`, pure + tested) | URL `CatalogParams` ↔ UI state ↔ API query (built on `lib/catalog-query.ts`): toggles (`on_sale`, `in_stock`, `featured`), `brand` (single), `attr` (single `code:term`), price `min`/`max` (display units → minor via the shop ratio, which already exists), `sort`. Active-filter chips with remove. Count of active filters. |
| `FilterPanel` ⚡ | Same model, two shells. Desktop: sticky sidebar (`top-[var(--sticky-top)]`, 280px) with toggles + accordions (price: Base UI Slider + two inputs; brand: searchable radio list; each attribute: radio terms with colour swatches when `display_type="color_swatch"`), "clear all". Mobile: full-height `Sheet side="full"` with drill-in rows (›) → sub-screens, sticky footer "show results" (count from a debounced `/api/products?…&limit=1` meta.total) + "remove filters". Applying pushes the URL (`router.replace`, `scroll: false`). |
| `SortBar` (desktop) / `SortSheet` (mobile) ⚡ | Desktop: inline text tabs (featured/relevance, newest, popularity "best selling", price ↑, price ↓) + total count. Mobile: chip → radio sheet. |
| `ChipBar` ⚡ | mobile sticky under the header: Sort chip, Filter chip (count), quick toggles (on-sale, in-stock), facet chips (price, brand) that open the filter sheet scrolled to that facet |
| `ResultsGrid` ⚡ | `md+`: hairline grid of `ProductCard variant="grid"`; base: `variant="row"` list. Infinite scroll via `useInfiniteProducts` (sentinel 600px before the end, "loading" skeleton rows, "end of results"). `?page=N` SSR fallback links for crawlers (`<a rel="next">`), scroll restoration. |
| `NoResults` | "No results for «q»", tips, category chips, and a popular grid (never a dead end) |
| `CategoryLanding` | for a category that has children: §5.2 |

### 4.5 PDP (`pdp/`)

`Gallery` ⚡, `PdpActions` ⚡ (wishlist, share via Web Share API with copy fallback, back-in-stock / price-drop alert sheet reusing the `product-alerts` logic), `TitleBlock` (brand/category links, title, latin subtitle when the locale is fa and an en name exists, meta chips: rating → `#reviews`, review count), `VariantPicker` ⚡ (built on `lib/variations.ts`: swatch circles for `color_swatch`, pills otherwise, unavailable combos struck/disabled, selected label "Colour: Blue"; updates price/stock/image), `KeyFeatures` (2×2 tiles + "all specs" → specs tab), `BuyBox` ⚡ (desktop sticky end column: stock/urgency (`inventory.low_stock` → "only N left" when `total ≤ threshold`), warranty row, delivery row (`ShippingEstimate` for the deliver-to region, existing loader), `PriceBlock size="lg"`, Add to cart → becomes a `QuantityStepper`), `StickyBuyBar` ⚡ (mobile: same state as `BuyBox` through one `usePurchase` hook), `AddedToCart` ⚡ (desktop popover under the header cart / mobile bottom sheet: "added ✓", go to cart, 4 `mini` cards from `related_product_ids`), `PdpTabs` ⚡ (sticky under the header, scroll-spy with IntersectionObserver: Intro, Specs, Reviews), `Description` (sanitized rich text, clamped to 6 lines + "more"), `SpecsTable` (`groupSpecRows`, first 8 rows + "see all" → full list in a `Sheet` on mobile / expands inline on desktop), `ReviewSummary` (average, star distribution bars computed from the list, count, "write a review"), `ReviewList` ⚡ (sort chips: newest / highest / lowest / with pros-cons, client-side; cards: name, verified badge, date (Jalali), stars, title, body, pros (+) / cons (−), recommended tag, likes/dislikes counts read-only, shop reply block; "show more" paginates the client list by 10; mobile shows a horizontal card scroller + "see all" sheet), `ReviewForm` ⚡ (rating stars, title, body, pros/cons chips input, recommended toggle, anonymous name for guests; dialog on desktop, `/product/[slug]/review` on mobile; posts through the existing `submitReview` action), `TrustBadges`, related `Rail`s.

### 4.6 Cart (`cart/`)

`CartTabs` (Cart / Next purchase with counts), `CartLine` ⚡ (image 96–112px, title, variant labels via `snapshotLabels`, `lineIssues` banners (sold out / unavailable / limited / repriced, with the existing "use new price" flow), `QuantityStepper` ⚡ (trash at qty 1, "max" hint at `lineLimit`), price block, "save for later"), `SavedList` (next-purchase rows: move to cart, remove, price-change note from `savedPriceChange`), `CouponBox` ⚡, `SummaryCard` (`totalRows` rows, a savings row only if the API exposes a discount total, primary CTA), `CartStickyBar` (mobile: CTA + total; expands into a sheet with the summary), `EmptyCart`.

### 4.7 Checkout (`checkout/`)

`CheckoutHeader` (minimal: back, title, shop logo centred, `Stepper` Cart → Address & delivery → Payment), `AddressSummary` + `AddressSheet` ⚡ (reuse `components/address/*` *logic* (`lib/address.ts`, `address-fields` validation) with bazaar presentation: a fork of the field UI is acceptable since the design language differs, but the validation and API calls must be the shared ones), `ShippingMethods` ⚡ (rates from the cart, `selectShippingRate`), `SlotPicker` ⚡ (day tiles row + window radios on `lib/delivery-slots.ts`, `selectDeliverySlot`), `PaymentMethods` ⚡ (`getPaymentMethods`, bank-transfer IBAN note), `OrderNote`, `CheckoutSummary` (lines thumbnails, totals, place order), `CheckoutStickyBar` (mobile), `ResultView` (success / failed / verify-pending, reusing `payOrder`).

### 4.8 Account and auth (`account/`, `auth/`)

`AccountShell` (desktop: sidebar card (identity, nav from `ACCOUNT_NAV`, sign out) + content; mobile: the overview *is* the menu list, and inner pages get a back-arrow header), `OrderCounters` (counts endpoint → in-progress / delivered / returned / cancelled tiles with lucide icons), `OrdersTabs` (Base UI Tabs with `CountBadge`, URL `?status=`), `OrderCard`, `OrderDetail` (status timeline from history, shipment, address, lines, totals, actions: cancel / return / invoice / buy again / pay again), `ReturnFlow`, `AddressBook`, `ProfileForm`, `ListsView`, `RecentlyViewedGrid`, `AlertsList`, `DownloadsList`, `MyReviews` (awaiting / mine tabs), `LoginView` (phone step → Base UI **OTPField** 5–6 digits with resend countdown, edit number; reuses `requestOtp`/`verifyOtp`, `safe-next` redirects, dev mock-SMS link).

---

## 5. Pages: mobile first, then desktop

Every page has `loading.tsx` (a skeleton matching the final layout), an `error.tsx` where the default template has one (cart, checkout), `generateMetadata` matching the default, and `robots: noindex` where the default sets it.

### 5.1 Home `/`

| # | Block (mobile → desktop) | Data | Notes |
| --- | --- | --- | --- |
| 1 | `HeroCarousel`: slide 1 = brand slide (shop name, tagline, "shop now" → `/products`, accent gradient with the logo/monogram); slides 2–5 = featured products (image on `accent-soft`, name, price, "buy" → PDP) | `branding`, `productRail({ featured: true, limit: 5 })` | Inset card on mobile, full-bleed on desktop. When there are no featured products → newest. |
| 2 | `ShortcutTiles` (root categories) | `getCategories()` roots, `image_url` (G2) | scroll on mobile, grid on desktop |
| 3 | `DealsRail` with countdown | `productRail({ on_sale: true, limit: 16 })` filtered to `on_sale === true`, `endsAt` = min future `sale_ends_at` | Hidden when empty. Needs G3 for correctness. |
| 4 | `GridCard` ×4 (2 visible + scroll on mobile; 4-up on desktop): one per top root category, "top offers in X" | `productRail({ category, on_sale: true, limit: 4 })`, fallback `sort: "popularity"` | `Promise.all`, 4 calls |
| 5 | `CategoryTiles` (square, subcategories with images) | categories level 2 | "shop by category" |
| 6 | `RankedList` "best sellers" | `productRail({ sort: "popularity", limit: 9 })` | |
| 7 | `Rail` per top root category (×3) | `productRail({ category, sort: "popularity", limit: 12 })` | |
| 8 | `BrandTiles` | `getBrands()` with images first, max 16 | hidden when there are no images |
| 9 | `Rail` "newest" | `sort: "newest"` | |
| 10 | Recently viewed rail | existing `recent-section` logic (server for signed in, localStorage island for guests) | |

Performance: all blocks render on the server in one `Promise.all` (React `cache` dedupes). Only the hero (embla), countdown, hearts and rail arrows are client islands. LCP = hero slide 1 (`priority`). Target: mobile Lighthouse performance ≥ 85 on the spin build.

### 5.2 Categories hub `/categories` and category `/category/[slug]`

- `/categories` (the bottom-nav "Categories" tab). **Mobile:** two panes, a root-category rail at the start (72px column, icon + label, active accent bar) and the selected root's level-2 groups with level-3 tiles (image + label) at the end. **Desktop:** a grid of root cards, each listing its children.
- `/category/[slug]` keeps the default's slug/id resolution and the `LocaleAlternate` behaviour. Extract them into `lib/page-models/category.ts`.
  - **Has children and no filters in the URL** → `CategoryLanding`: breadcrumb → sub-category `CategoryTiles` (scroll) → top brands in this category (brands that appear in the category's first 100 products, else all brands; client-free) → `DealsRail` (category on-sale) → `RankedList` (popularity) → `Rail` newest → `Rail` featured → "see all products" CTA → `/products?category=<slug>`. Every rail's "see all" links to the listing with the matching `sort`/`on_sale` preset.
  - **Leaf, or filters present** → `ListingView context="category"`, header = category name + child chips.

### 5.3 Listing `/products`, search `/search`, deals `/deals`

- **Mobile:** compact header (back + search pill showing `q`), sticky `ChipBar`, count line, `row` list with infinite scroll, `FilterPanel` full-screen sheet, `SortSheet`.
- **Desktop:** breadcrumb, filter sidebar (start) + results column: `SortBar` with count, active-filter chips, 3–4 column hairline grid.
- Data: SSR first page `listProducts(toProductQuery(params, money))`. Facets: `getBrands()`, `getAttributesWithTerms()`. Infinite: `/api/products`.
- Search: empty `q` → recent/popular chips + best-sellers grid. No results → `NoResults`.
- URL is the source of truth (shareable, back/forward-safe). Changing filters resets `page`.

### 5.4 Product `/product/[slug]`

**Mobile (top → bottom):** `PdpToolbar` → breadcrumb → `Gallery` (swipe, counter pill, tap → full-screen zoom dialog) → deal strip with `Countdown` (when `on_sale && sale_ends_at`) → brand/category links + heart/share → title → rating/review chips (scroll) → `VariantPicker` → `KeyFeatures` as a horizontal chip scroller + "all specs" (sheet) → delivery card (deliver-to region + `ShippingEstimate`, warranty, stock) → band → `Description` (clamp) → band → `SpecsTable` (clamp) → band → `ReviewSummary` + review card scroller + "write a review" row → band → related `Rail` (related ids, fallback same category) → `Rail` "more from ‹brand›". `StickyBuyBar` (CTA start, price end, urgency pill above) replaces the bottom nav. After add → stepper + `AddedToCart` sheet.

**Desktop (lg):** 3 columns as in research 05: gallery with action rail + thumbs (≈ 5/12), info (≈ 4/12: title block, variants, key-feature tiles, delivery/warranty rows), sticky `BuyBox` (≈ 3/12). Then `TrustBadges`, sticky `PdpTabs` + content column (8/12) beside the same `BuyBox`, which never leaves the screen: as the gallery row scrolls off it folds its stock and service rows away and opens the photo and name above the same price and button (`Fold` in `pdp/buy-box.tsx`: grid rows on one curve, reversible mid-way), then the related rails.

Data: `getProduct(slug)` (+ redirect rules from the default page → `lib/page-models/product.ts`), `getVariationImages`, `getReviews`, `getCategories` (breadcrumb via `deepestCategory`), related via `productRail({ include })`, `getShippingEstimate` for the deliver-to region, `getActiveAlertsFor` (signed in), `recordView` (existing `record-view`).

Hidden until the API supports them (G5/G6): Q&A, review voting, multiple sellers, price history.

### 5.5 Cart `/cart`

**Mobile:** header "Cart (n)" + overflow (clear all) → `CartTabs` → lines → `CouponBox` → summary card → suggestion rails ("complete your cart" = related ids of cart products, deduped; recently viewed) → `CartStickyBar` (bottom nav hidden). **Desktop:** lines (8/12) + sticky summary (4/12), rails below. Empty: `EmptyState` + "next purchase" link (when saved items exist) + recently viewed rail. Data: `loadCart()` (throws → `error.tsx` retry), `getMe()`. Checkout CTA is disabled while `cartBlockers()` is non-empty, with an inline reason.

### 5.6 Checkout `/checkout` (+ `/checkout/success`, `/checkout/failed`)

A single route with two client steps (`?step=payment`, shallow). One client component owns the draft, so the guest-typed address and the idempotency key never cross a navigation:

1. **Address & delivery.** `AddressSummary` (preselected: deliver-to → last used → default, as in the default page) or the address form (guest / no addresses), the shipping rates list, `SlotPicker` when the chosen rate books slots (required). Continue is enabled when the address, the rate and (if needed) the slot are set.
2. **Payment & review.** `PaymentMethods`, email (guest), order note, compact lines + `CheckoutSummary` → **Place order** (`placeOrder` with a per-visit Idempotency-Key) → PSP redirect or success.

Mobile: `CheckoutHeader` + steps + `CheckoutStickyBar` (total + CTA). Desktop: content (8/12) + sticky summary (4/12). The store header, footer and bottom nav are hidden. The `checkout` segment uses its own layout under the bazaar tree with the minimal header. Inline OTP sign-in for guests reuses `OtpForm` logic (bazaar presentation). Success/failed/pending: `ResultView` with the order number, status, "pay again" (`payOrder`) and links to the order/account.

### 5.7 Account `/account/**`

Mobile overview: identity header (name, phone, edit) → `OrderCounters` → menu list (`ACCOUNT_NAV` + sign out) → recently viewed rail. Desktop: `AccountShell` sidebar + overview content (counters card, lists preview, recently viewed). Inner pages: orders (tabs with counts from `GET /account/orders/counts`, `OrderCard` list, pagination), order detail, return flow, invoice (print view), returns, reviews (awaiting/mine), addresses, profile, downloads, lists + list detail, recently viewed, alerts. Each one maps 1:1 to its default-template page's loaders. Extract shared multi-call loaders to `lib/page-models/account.ts`. The auth gate is the same as the default `account/layout.tsx` (redirect to `/login?next=`).

### 5.8 Auth `/login`, `/verify-email`, `/alerts/unsubscribe`

Centred single column (max 400px): logo/monogram, title, hint, phone input (`dir="ltr"`, Persian/Latin digit normalisation via `lib/phone.ts`), primary button, terms line → OTP step (`OTPField`, resend countdown, edit number). Success → `safeNext` redirect, guest cart merge (existing action). Other two pages: result cards.

### 5.9 404 / error

`not-found.tsx`: icon (lucide `SearchX`), "page not found", search pill, root category chips, best-sellers rail. `error.tsx`: retry button + home link. `[...rest]/page.tsx` → `notFound()`.

---

## 6. API mapping and gaps

### 6.1 Endpoints used (storefront v1, all existing)

Tenant/branding `GET /storefront/tenant` · currency `GET /currency` · catalog `GET /products` (search, category, tag, brand, attribute+term, featured, include, on_sale, stock_status, min/max_price, sort, page, limit), `GET /products/{slug}`, `/products/{id}/variations`, `GET/POST /products/{id}/reviews`, `GET /categories`, `/categories/{slug}`, `GET /brands`, `GET /attributes` + `/attributes/{id}/terms`, `GET /tags` · location `GET /storefront/regions`, `/regions/{id}/cities`, `GET /storefront/shipping-estimate` · cart `GET /cart`, items, save-for-later, saved, customer, shipping-rate, delivery-slots, delivery-slot, coupons, reorder · checkout `GET/PUT /checkout`, `POST /checkout/submit`, `/checkout/orders/{order_key}/pay`, `GET /storefront/payment-methods` · auth `POST /auth/otp/request|verify`, `/auth/logout`, `GET /auth/me` · account: me, profile, email, orders (+counts, detail, cancel, invoice, returns, history, notes), returns (+photos, cancel), reviews (+awaiting), addresses (+default), downloads, wishlists (+items, move), favorites, recently-viewed, product-alerts (+public subscribe/unsubscribe).

### 6.2 Gaps, verified against the live spin (tenant `electro`) and the code

| # | Gap | Evidence | Recommendation |
| --- | --- | --- | --- |
| **G1** | No rating aggregate on `Product` (cards and the PDP header need ★ avg + count) | `Product.yaml` has no rating fields; `popularity` sort counts approved reviews in SQL | **Small API addition (do tonight):** `rating_average: number \| null` (1 decimal) + `review_count: integer` on the `Product` list and detail transformers (one grouped subquery per page over `product_reviews` where approved). Update the openapi schema and run `pnpm --filter @raayti/sdk codegen`. Fallback until then: cards hide `Rating`, and the PDP computes it from `GET /reviews`. |
| **G2** | `image_url` is always `null` on storefront `GET /categories` and `GET /brands` although media exists (e.g. category 253 → media 1042 with variants) | `categories_controller.ts` / brands controller don't `preload("image")`; the transformer calls `pickVariantUrl(c.image, "thumbnail")` | **Bug fix (tonight):** preload `image` in the storefront category and brand queries, plus a test. Also declare `image_url` in `Category.yaml`/`Brand.yaml` (the response already carries the key). Fallback: lucide icon tiles / text brand tiles. |
| **G3** | `on_sale=true` and the price filters/sorts ignore the sale window: `whereNotNull("sale_price")`, `CURRENT_PRICE_SQL = COALESCE(sale_price, regular_price)`. 152 "on sale" results on electro, but only ~96 have `on_sale: true`. The demo sale windows also end 2026-11-29/30, so the deals rails go empty after the demo date. | `products_controller.ts:212`, `:24` | **Bug fix (tonight):** an active-window predicate (`sale_price is not null and (sale_starts_at is null or <= now()) and (sale_ends_at is null or > now())`) for `on_sale` and for the current-price expression; Japa tests. **Demo:** roll electro's sale windows forward (dev-demo-shop command or a seed step that sets `sale_ends_at` to now + 1–7 days for a rotating subset). The UI always filters `on_sale === true` defensively. |
| G4 | No "biggest discount" sort | sort enum | Nice to have: `sort=discount` (`(regular-current)/regular desc`). Until then: no such tab. |
| G5 | No product Q&A | no endpoint | Hide the Q&A tab/section. Later: `product_questions` + answers (admin moderation). Do not fake. |
| G6 | No review voting (only read-only `likes_count`/`dislikes_count`), no review pagination or sort | paths | Show counts read-only; sort/paginate client-side (the list is small today). Later: `POST /reviews/{id}/vote`, `?page&sort=`. |
| G7 | Partly closed: merchant banners ship as slides of the Composer design's banner sections (hero carousel, promo tiles, banner pairs, image banner). Still missing: campaign strip | AGENTS.md known gap | The hero shows its slides (art-directed desktop/mobile artwork), falling back to the generated product hero when none is live; the promo tiles render as a tile grid under the deals rail and show nothing without slides. |
| G8 | Facets are global, not per listing, without counts; brand and attribute are single-select; one attribute at a time | `products.get.yaml` | Single-select UI (radios) and no counts. "Show results" uses `meta.total` of a `limit=1` probe. Later: `GET /products/facets?<same filters>` with counts + multi-value params. |
| G9 | No colour swatches on list cards | `Product` has no variation summary | Cards skip swatch dots. Later: `swatches: {term_id, label, color}[]` on list items. |
| G10 | No free-shipping threshold, add-on services, credit payment, multi-seller, price history, videos | — | Omit these blocks. |
| G11 | Guest order lookup by `order_key` is missing (known) | — | Success page shows the number only for guests (same as default). |

Ship G1–G3 in one API commit (`fix(api): …` + `feat(api): rating aggregates on storefront products`) before or in parallel with the page builders. The page builders code against the post-fix contract, with fallbacks so they work before it merges.

---

## 7. i18n

- Bazaar copy lives in **per-area files** to avoid merge conflicts between parallel builders: `messages/bazaar/{fa,en}/{shell,home,catalog,pdp,cart,checkout,account,auth,common}.json`. `lib/i18n/request.ts` loads them and nests them under `bazaar.<area>` (Foundation creates every file, initially `{}`, plus the loader). Each builder only touches its own area files.
- Reuse existing namespaces (`errors`, `reasons`, `status`, `paymentStatus`, `accountNav`, `delivery`, `addresses` …) for business vocabulary. That keeps error mapping and status labels identical across templates.
- fa copy keeps technical terms in English where the shop UI already does (e.g. IBAN, wrapped in `<bdi>`). All copy is original: nothing taken from the reference site.

---

## 8. Quality bar and acceptance

- **Mobile first:** verify at 360, 390 and 430px, then 768, 1024, 1280 and 1440. No horizontal page scroll. Safe-area insets respected by the bottom nav and sticky bars.
- **RTL and LTR:** every page checked in `fa` (RTL) and `/en` (LTR). Chevrons mirror. Countdown/price digits are localized.
- **Accessibility:** keyboard-complete mega menu, search, sheets, tabs and carousels (Base UI gives the semantics; keep visible focus). Images have alt text (product name). Countdown has `aria-live="off"` with a static accessible label. Colour contrast AA comes from the existing branding derivation.
- **Light only:** no `dark:` utilities anywhere under `templates/bazaar` or `app/bazaar`.
- **No fakes:** a block without data is hidden, never stuffed with placeholder products or numbers.
- **Performance:** server-render all rails; client JS limited to islands. `next/image` with correct `sizes`. Hero `priority`. No layout shift from countdowns or lazy images (fixed aspect boxes).
- **Tests:** pure helpers under `templates/bazaar/lib` + `lib/client` + `lib/templates` get `*.test.ts` (Node test runner, existing hook): filter model ↔ URL, countdown math, deal `endsAt` selection, ranked list chunking, template resolution + proxy target building (extract `buildTemplateRewrite()` as a pure function), and the route-parity test.
- **Gate:** the repo gate from the task (install, lint 0 errors, format, typecheck, web/admin/platform tests, build, plus the API suite + docs check + SDK codegen check when the API changes).
- **Visual QA:** Playwright screenshots of every page at 390 and 1440 against the electro shop (with `?template=bazaar` preview or after the switch), attached to the builder's report.

---

## 9. Work split

### Phase 0: Foundation (one agent, before the builders; owns every shared file)

1. Dependencies (§2) + `apps/web/AGENTS.md` rule update + this spec committed.
2. `lib/templates/registry.ts`, the proxy rewrite (`buildTemplateRewrite()` pure + tests), the dev preview cookie, the reserved-segment guard, constants/JSDoc updates.
3. `app/bazaar/[locale]/layout.tsx` (html/dir/fonts/theme style/providers/shell), `loading`, `error`, `not-found`, `[...rest]`, and **stub `page.tsx` for every parity route** (each renders a placeholder view), so parity holds from the first commit and builders only fill views.
4. `templates/bazaar/styles.css` tokens (§3) + `globals.css` `@source not`.
5. `ui/` primitives, `product/` display components (`ProductCard` all variants, `PriceBlock`, `Rating`, `Rail`, `DealsRail`, `SectionHeader`, `Countdown`, `HeartButton`), `shell/` (Header, MegaMenu, SearchPanel/Overlay, BottomNav, DeliverTo, Footer, AccountMenu).
6. `lib/client/*` (query provider, keys, use-cart, use-favorites, use-suggest, use-infinite-products, use-countdown, use-recent-searches) + `app/api/products/route.ts`.
7. `messages/bazaar/{fa,en}/*.json` skeleton + the request.ts loader.
8. `lib/page-models/*` extraction for product, category, checkout preselection and account bundles (default pages switched to them only where it is a pure move).
9. API lane (may be a parallel agent): G1 + G2 + G3 (+ demo sale-window roll) with Japa tests, openapi, SDK codegen.

### Phase 1: five parallel page builders (each owns only its `views/`, its section folder and its message files)

| Builder | Owns | Pages |
| --- | --- | --- |
| **B1: Home and categories** | `templates/bazaar/home/**`, `views/home*`, `views/categories*`, `views/category-landing*`, `messages/bazaar/*/home.json` | `/`, `/categories`, `/category/[slug]` landing branch, `/brands` (optional), `/deals` header |
| **B2: Listing and search** | `templates/bazaar/catalog/**`, `lib/filter-model.ts`, `views/listing*`, `views/search*`, `catalog.json` | `/products`, `/search`, `/category/[slug]` listing branch, `/deals` listing, no-results |
| **B3: Product page** | `templates/bazaar/pdp/**`, `views/product*`, `pdp.json` | `/product/[slug]`, `/product/[slug]/review`, added-to-cart, alerts sheet |
| **B4: Cart and checkout** | `templates/bazaar/cart/**`, `templates/bazaar/checkout/**`, `views/cart*`, `views/checkout*`, `cart.json`, `checkout.json` | `/cart`, `/checkout` (2 steps), `/checkout/success`, `/checkout/failed` |
| **B5: Account, auth and system pages** | `templates/bazaar/account/**`, `templates/bazaar/auth/**`, `views/account*`, `views/auth*`, `account.json`, `auth.json` | `/account/**` (all 15 routes), `/login`, `/verify-email`, `/alerts/unsubscribe`, 404/error polish |

Rules for builders: never edit `ui/`, `product/`, `shell/`, `lib/client/*`, `proxy.ts`, `lib/data.ts`, `src/actions/*`, `styles.css` or another builder's files. If a shared component needs a variant or prop, add it in a **separate small commit touching only that file** and say so in the report (the merger serializes those), or request it from the Foundation owner. Each builder runs the full gate on its branch and attaches 390px + 1440px screenshots (fa + en) for every page it owns.

### Phase 2: Integration and Ship

Merge B1–B5 (serial, resolving shared-component commits first), cross-page QA (header/search/bottom nav flows, add-to-cart from cards and PDP, guest → login → checkout with mock gateway, account after the order), the full gate, then switch Volta (`electro`) to bazaar via the console or `PATCH /api/v1/platform/tenants/{id}` `{ "template_key": "bazaar" }` (and the demo seed so a fresh spin keeps it), then push to `main`.
