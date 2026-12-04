# `@raayti/shared/routes`

The route core every frontend declares its pages with. Framework-free (no React, no Next), source-only like the rest of `@raayti/shared`, and tree-shakable: an app pulls in the route class, the TableView codec and the `?sheets=` codec, nothing else.

**Links come from a route table; never write a path string.** Each app declares its pages once in `src/lib/routes.ts` and every link, redirect, `router.push`, nav entry, breadcrumb and command names an entry. `raayti/no-raw-internal-path` (toolings/lint) flags a path literal in an `href`, `router.push` / `replace` / `prefetch`, `redirect`, `permanentRedirect` or `revalidatePath`.

| App | Table | Checked by |
| --- | --- | --- |
| admin | `apps/admin/src/lib/routes.ts` (`routes`; `shopRoutes` in `shop-routes.ts`, kept out of the shell) | `apps/admin/src/lib/routes.test.ts` |
| platform | `apps/platform/src/lib/routes.ts` (`routes`) | `apps/platform/src/lib/routes.test.ts` |
| web | `apps/web/src/lib/routes.ts` (`routes`, `encodedHref`) | `apps/web/src/lib/routes.test.ts` |
| marketing | `apps/marketing/src/lib/routes.ts` (`routes`) | `apps/marketing/src/lib/routes.test.ts` |

Each test walks the app's `src/app/[locale]` tree (route groups dropped) and fails on a declared page with no `page.tsx`, or a `page.tsx` the table does not declare.

## Declaring

```ts
import { defineListRoute, defineRoute } from "@raayti/shared/routes";

export const routes = {
    dashboard: defineRoute("/dashboard"),
    coupons: {
        list: defineListRoute("/coupons"), // search speaks the TableView grammar
        create: defineRoute("/coupons/new"),
        detail: defineRoute("/coupons/:id"), // `id` is the `[id]` folder's name
    },
} as const;
```

`:name` marks a parameter, named like the app-directory folder (`[id]`), so the table can be checked against the tree. A template must start with `/`, has no trailing slash, query or hash, and names each parameter once.

## Generating

```ts
routes.coupons.detail.generate({ id: coupon.id }); // "/coupons/12"
routes.coupons.detail.generate({}); // type error: `id` is missing
routes.analytics.stock.generate(undefined, { status: "lowstock" }); // "/analytics/stock?status=lowstock"
routes.orders.list.generate(undefined, { filter: [scopeFilter("customer_id", id)] });
// "/orders?filter%5B%5D=customer_id%3Ain%3A7", exactly what the list's useTableView reads back
routes.coupons.list.generate(undefined, { extras: { q: code } }); // "/coupons?q=OFF10"
routes.products.categories.generate(undefined, { sheets: [{ sheet: "taxonomy.detail", entity: "category:3" }] });
// "/products/categories?sheets=taxonomy.detail~category:3"
sheetsHref([{ sheet: "taxonomy.detail", entity: "brand:7" }]); // "?sheets=taxonomy.detail~brand:7" (stack over the current page)
```

- Paths are **locale-less**: hand them to the app's locale-aware `Link` / `router` / `redirect` / `getPathname` (`#/lib/i18n/navigation`), which add `/en`.
- Each parameter value is encoded into **exactly one segment** (`encodeURIComponent` by default; the storefront passes `pathSegment`, which keeps Persian letters as UTF-8). A value that is empty, missing, `.` or `..`, or an encoder that lets `/`, `?` or `#` through, throws.
- A plain search is a record (insertion order; arrays join with commas; `undefined`, `null` and `""` drop the key) or a `URLSearchParams` (repeated keys kept). A list search (`defineListRoute`) is `{ filter, filterOr, sort, page, limit, extras, sheets }`, serialised by the same codec the admin's `useTableView` parses with. `sheets` always goes last and stays readable (`~`, `:` and `,` raw).

## Matching

`route.match(pathname)` returns the decoded params (strings) or `null`; a query, hash or trailing slash is ignored. `route.matchPrefix(pathname)` does the same for the page or anything below it (breadcrumbs, `/tenants/3/x` → `{ id: "3" }`), and `route.matches(pathname, "startsWith")` is the boolean form for active nav items (whole segments: `/products-x` is not under `/products`; the root only matches itself). `findRoute(table, pathname)` finds the page a path is, literals before parameters (`/products/new` before `/products/:id`).

## Not routes

Other origins and host routes are not pages and never come from a table:

- `absoluteHref(origin, path)` puts a table path on another app's origin: the panels' "View on shop" links use `absoluteHref(storefrontUrl, shopRoutes.product.generate({ slug }))`.
- `externalHref(url)` accepts only an absolute `http(s)://`, `mailto:` or `tel:` URL, or a same-origin `/api/…` host route, and throws on anything else.

The storefront's public pages are declared once in `storefront.ts` (`createShopRoutes(options)`), shared by the storefront (with its encoder) and the panels (default encoder).

## Also here

The TableView wire codec (`serializeTableViewQuery`, `parseTableViewQuery`, the operator list, the query types) and the `?sheets=` codec (`parseSheetStack`, `serializeSheetStack`, `openSheetLayer`, …) moved here from the admin so links can be built with them; the admin's `#/lib/table-view` and `#/lib/sheets` re-export them unchanged.

Tests: `pnpm --filter @raayti/shared test` (`route.test.ts`: param typing, encoding, empty-param refusal, search round-trips, match, tables, external hrefs).
