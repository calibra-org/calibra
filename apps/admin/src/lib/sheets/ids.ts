/**
 * Every sheet the admin can open through `?sheets=`. Adding a sheet means adding its id here,
 * declaring it with `defineSheet` and listing it in `src/components/sheets-catalog.ts` (a global one
 * is then mounted by `SheetsHost`; a page-scoped one by its page). See `apps/admin/AGENTS.md` → Sheets.
 */
export const SHEET_IDS = [
    "orders.preview",
    "taxonomy.detail",
    "customers.create",
    "deals.detail",
    "deals.bulk",
    "orders.pdf",
    "sales-invoices.send",
    "sales-invoices.version",
    "sales-invoices.pdf",
    "coupons.test",
    "coupons.expiry",
    "products.quick-edit",
    "products.choices",
    "products.version",
    "reviews.detail",
    "shipping.method",
    "media.detail",
    "recommendations.explain",
    "recommendations.headline",
    "posts.versions",
    "posts.category",
    "posts.tag",
    "posts.comment",
] as const;

export type SheetId = (typeof SHEET_IDS)[number];
