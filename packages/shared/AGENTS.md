# packages/shared

Shared **utilities and types** used by both [`apps/web`](../../apps/web) (storefront) and [`apps/admin`](../../apps/admin) (admin panel). Source-only — the package ships raw TypeScript that each consuming app compiles via Next.js's `transpilePackages`; no build step here.

> **Despite the name, this package does NOT export UI components.** The storefront and admin have intentionally different design languages and component vocabularies. Sharing primitives forces both surfaces into the lowest common denominator and creates change-amplification bugs (a tweak for the admin breaks the storefront). UI lives inside each app's `src/components/`.

## Public surface

- Top-level (`import { … } from "@raayti/shared"`):
    - `cn(...inputs)` — Tailwind class composer (`clsx` + `tailwind-merge`). Used in both apps.
    - `createCn({ text, shadow, radius })` — a `cn()` that knows a design system's custom theme scales (plain `tailwind-merge` reads an unknown `text-<name>` as a colour and drops the real colour class). The storefront's bazaar template builds its `cn` with it.
- Subpath (`import { … } from "@raayti/shared/i18n"`):
    - `locales`, `Locale`, `isLocale`, `directionFor` — shared locale registry. `defaultLocale` is intentionally **not** exported; each app picks its own.
- Subpath `@raayti/shared/fuzzy` — `rank`, `match`, `fold`, `terms`: the bilingual (fa/en) fuzzy matcher behind the operator panels' command palettes.
- Subpath `@raayti/shared/category-icons` — `suggestCategoryIcons`, `defaultCategoryIcon`, `iconsMatchingKeyword`, `CATEGORY_ICON_KEYWORDS`: the fa/en category-name → lucide icon vocabulary behind the admin icon picker's suggestions/search and the storefront's default category icons.
- Subpath `@raayti/shared/lucide-icons` — `loadLucideIconCatalogue`, `loadedLucideIconCatalogue`, `parseLucideIconNodes`: every lucide icon's SVG geometry by name, loaded through ONE `import()` of the generated `lucide-icon-nodes.ts` (`pnpm icons:sync`), so bundlers emit the catalogue as a single lazy chunk. Data-driven icons (category icons) render it with lucide's `Icon`; never use `lucide-react/dynamic` or `dynamicIconImports` (one chunk per icon).
- Subpath `@raayti/shared/icon-catalogue` — the icon picker's headless layer (no React, no data): `buildIconCatalogue`, `selectCategories`, `searchIcons` (folding injected), the grid layout + scroll-spy + keyboard (`buildGridLayout`, `activeSection`, `sectionScrollTop`, `gridKey`, `moveInGrid`, `moveTab`) and the recent list. `@raayti/shared/icon-catalogue/data` binds it to the generated `lucide-icon-categories.ts` (`pnpm icons:sync`: lucide's categories in a shop's order with Persian titles, tags, curated Persian keywords); heavy, so import it from a lazy chunk only. The admin's `IconField` / `IconPicker` draw on it.
- Subpath `@raayti/shared/palette-memory` — `createPaletteMemory(namespace)` + `boostOf`: per-device palette recents and frecency, one namespace per panel.

- Subpath `@raayti/shared/delivery-estimate` — `formatDeliveryDay`, `formatDeliveryWeekday`, `formatDeliveryRange`, `daysBetween`: print the API's delivery-estimate dates (Tehran `YYYY-MM-DD`; Jalali in Persian, «۱۳ تا ۱۶ آذر») for the storefront checkout and the admin method preview.

- Subpath `@raayti/shared/date-time` — the headless logic behind every date / time picker (panel-kit's dialog pickers, the Composer editor's date-time field): Jalali ↔ Gregorian days (`isoDayToParts`, `partsToIsoDay`, `monthLength`, `monthGrid`), the WAI-ARIA grid keyboard (`moveFocus`), forgiving 24h time parsing (`parseTime` — Persian digits, `1430`, `9`), shop-zone wall time ↔ UTC instants (`wallTimeToIso`, `isoToWallTime`, `todayIn`, `SHOP_TIME_ZONE`), display (`formatDay` «۱۰ آذر ۱۴۰۵», `formatDateTime` «۱۰ آذر ۱۴۰۵، ۱۴:۳۰», `monthTitle`, `weekdayHeaders`), `dayPresets` and `windowProblem`. Values stay ASCII (`YYYY-MM-DD`, `HH:MM`, ISO instants); Persian digits are display-only. Tests: `pnpm --filter @raayti/shared test`.

- Subpath `@raayti/shared/light-markdown` — `parseLightMarkdown`, `parseInline`, `autolinkText`, `lightMarkdownToText`, `lightMarkdownLinks`, `safeHref`, plus the direction helpers `textDirection`, `inlineDirection`, `blockDirection` and `LIGHT_DIR_MARK`: the support messages' body format (`docs/support.md` §5: bold, bullet / numbered lists nested `LIGHT_LIST_MAX_DEPTH` deep, `>` quotes, inline code and fences, `http(s)` autolinks only, a leading LRM / RLM as a block's chosen direction, never HTML). Returns a node tree, never markup, so each operator panel renders it with its own elements and there is one XSS surface. Tests next to it.

- Subpath `@raayti/shared/provider-logos` — `providerBrands`, `providerBrand`, `providerName`, `logoUrl`, `monogramLetter`: THE third-party logo registry (payment gateways, SMS providers, carriers, social networks, trust seals), pure data over local assets in `provider-logos/logos/` (sources in `logos/SOURCES.md`). The operator panels draw it through panel-kit's `<ProviderLogo>`; the storefront through its own components (footer social icons, trust seals). A new provider adds its file, a `SOURCES.md` row and an entry here.

- Subpath `@raayti/shared/routes` — the route core (`defineRoute`, `defineListRoute`, `generate` / `match` / `matchPrefix` / `matches`, `findRoute`, `createShopRoutes`, `absoluteHref`, `externalHref`, `sheetsHref`) plus the TableView and `?sheets=` codecs it serialises with (the stack operations `openSheetLayer` / `pushSheetLayer` / `replaceSheetLayer` / `closeSheetLayer` / `popSheetLayer` and `withSheetStack`, which the panels' sheet system writes with). Each app declares ONE table in `src/lib/routes.ts`; links come from it, never a path string (`raayti/no-raw-internal-path`). See [`src/routes/README.md`](src/routes/README.md).

- Subpath `@raayti/shared/format` — `formatNumber`, `formatPercent`, `formatOrderNumber`: pure, cached `Intl` number formatters (Persian digits with `٬` / `٫` under `fa`; order numbers never grouped). The admin re-exports them from `#/lib/format`; the marketing site imports them directly. Money stays on `@raayti/shared/money` with a `MoneyFormatConfig`.

- Subpath `@raayti/shared/json-ld` — `jsonLdText(data)`: the JSON text of a JSON-LD `<script>`, every `<` escaped so data cannot close the element. Each app renders its own `<script>` with it (the storefront's `JsonLd`, the marketing site's in P6).

- Subpath `@raayti/shared/persian-to-latin` — `persianToLatin`: Persian words rewritten in Latin letters (a word list for the vocabulary shops use, letter rules for the rest), for identifiers that only take Latin letters: the admin's attribute codes and shop addresses. Add a word to `WORDS` when a common one reads badly.

- Subpath `@raayti/shared/shop-slug` — `suggestShopSlug` (`SHOP_SLUG_MIN` / `SHOP_SLUG_MAX`): a shop address from the shop's name («گل‌فروشی بهار» → `gol-foroushi-bahar`), within the API's 3–30 characters, or "" when the name cannot make one. Used by the site's sign-up and the admin's new-shop form.

- Subpath `@raayti/shared/composer-target` — `parseDesignTarget` / `formatDesignTarget` / `FIXED_DESIGN_PAGES`: what the Composer opens on (`home` | `product` | `listing` | `login`, or a content page `page:<id>` with a positive id, no leading zero, ≤ 18 digits). The admin's launch route and the editor's `/__editor/start` + `/__editor` parse `page` through it; the API's handoff enforces the same shape.

That's it. Everything else stays in the consuming app.

Tests: `pnpm --filter @raayti/shared test` (vitest, next to the source).

## What belongs here

Add to `packages/shared` when something is **truly cross-cutting logic with no visual opinion**:

- Format helpers (money, dates, slugs)
- Type-only definitions (`Locale`, future `Currency`, future shared enums)
- Pure utilities (`cn`, URL builders, sanitizers)

## What does NOT belong here

Even if both apps need "a button" today, **do not** add one. Keep each app's `Button` component local, even at the cost of duplication. The two surfaces will drift on purpose:

- Storefront: warm, generous spacing, marketing-grade typography.
- Admin: dense, neutral, data-first.

If the duplication ever genuinely hurts (3+ apps, same exact button), revisit then — not now.

## Invariants

- **Source-only distribution.** No `build` step, no generated `dist/`. Both Next.js apps consume raw TypeScript via `transpilePackages: ["@raayti/shared"]`. Fast dev loop, no version-mismatch tax.
- **Zero React component exports.** Enforce at PR time. The only exception is a future logic-shaped React hook (e.g. `useCurrencyFormatter`) — those go in a `@raayti/shared/hooks` subpath, not the root.
- **No Tailwind class strings in source.** Since this package doesn't ship components, it shouldn't reference Tailwind utilities at all. If you ever add a class string here, you're probably adding a component — stop and put it in the consuming app instead.
