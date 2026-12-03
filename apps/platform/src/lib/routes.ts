import { createShopRoutes, defineRoute } from "@raayti/shared/routes";

/**
 * The console's route table: every page under `src/app/[locale]`, declared once.
 *
 * Link by naming an entry, never by spelling a path (`raayti/no-raw-internal-path`):
 * `routes.tenants.detail.generate({ id })`, `routes.tenants.list.generate(undefined, { tab: "active" })`.
 * Paths are locale-less; the locale-aware `Link` / `router` / `redirect` from `#/lib/i18n/navigation`
 * add the `/en` prefix. `routes.test.ts` fails when a page here has no `page.tsx`, or a `page.tsx`
 * is missing here.
 */
export const routes = {
    overview: defineRoute("/"),
    login: defineRoute("/login"),
    tenants: {
        list: defineRoute("/tenants"),
        create: defineRoute("/tenants/new"),
        detail: defineRoute("/tenants/:id"),
    },
    billing: {
        overview: defineRoute("/billing"),
        invoice: defineRoute("/billing/invoices/:id"),
        invoicePrint: defineRoute("/billing/invoices/:id/print"),
    },
    plans: defineRoute("/plans"),
    infrastructure: defineRoute("/infrastructure"),
    settings: defineRoute("/settings"),
} as const;

/**
 * The storefront's public pages, for links onto a shop's own origin
 * (`absoluteHref(shopUrl, shopRoutes.home.generate())`). Never handed to the console's `Link`.
 */
export const shopRoutes = createShopRoutes();
