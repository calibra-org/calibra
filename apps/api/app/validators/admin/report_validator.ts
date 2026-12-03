import vine from "@vinejs/vine";

/**
 * Query parameters for `GET /api/v1/admin/reports/top-products`. `date_from` / `date_to` pick the
 * report window (inclusive shop days, both together); without them `days` is a trailing window
 * ending today, bounded so a careless caller can't ask for a five-year scan. `limit` caps the rows.
 */
export const adminTopProductsValidator = vine.compile(
    vine.object({
        days: vine.number().min(1).max(365).optional(),
        date_from: vine.string().trim().maxLength(40).optional(),
        date_to: vine.string().trim().maxLength(40).optional(),
        limit: vine.number().min(1).max(50).optional(),
    }),
);

/**
 * Query parameters for `GET /api/v1/admin/reports/dashboard`: the window the sales trend, the status
 * mix, the top products and the sparklines cover, one of the dashboard's four period choices.
 */
export const adminDashboardValidator = vine.compile(
    vine.object({
        days: vine.number().in([7, 14, 30, 90]).optional(),
    }),
);

/** `GET /api/v1/admin/reports/top-categories` — same trailing-window contract as top-products. */
export const adminTopCategoriesValidator = adminTopProductsValidator;

/** Which calendar's months a `month` bucket follows (Jalali by default: the shop's calendar). */
const calendar = vine.enum(["jalali", "gregorian"]).optional();

/**
 * Shared query contract for every windowed analytics endpoint (performance + the `…/stats`
 * family). `date_from` / `date_to` are inclusive shop days (`YYYY-MM-DD`, Gregorian, read in Tehran
 * time; a timestamp is read by its date part); `interval` overrides the auto-picked bucket
 * granularity and `calendar` picks Jalali or Gregorian months; `compare_from` / `compare_to`
 * request a parallel comparison window (both required together, enforced in the controller).
 */
export const adminReportStatsValidator = vine.compile(
    vine.object({
        date_from: vine.string().trim().maxLength(40),
        date_to: vine.string().trim().maxLength(40),
        interval: vine.enum(["day", "week", "month"]).optional(),
        calendar,
        compare_from: vine.string().trim().maxLength(40).optional(),
        compare_to: vine.string().trim().maxLength(40).optional(),
    }),
);

/**
 * Query contract for the custom report TABLE endpoints (revenue / orders / products / categories /
 * coupons / taxes). These are GROUP BY aggregations, not entity lists, so they take a flat sort +
 * pagination contract rather than the TableView grammar. `format=csv` streams the full windowed
 * result as a download.
 */
export const adminReportTableValidator = vine.compile(
    vine.object({
        date_from: vine.string().trim().maxLength(40),
        date_to: vine.string().trim().maxLength(40),
        interval: vine.enum(["day", "week", "month"]).optional(),
        calendar,
        order_by: vine.string().trim().maxLength(40).optional(),
        order_dir: vine.enum(["asc", "desc"]).optional(),
        page: vine.number().min(1).optional(),
        limit: vine.number().min(1).max(200).optional(),
        format: vine.enum(["csv"]).optional(),
        q: vine.string().trim().maxLength(120).optional(),
        category_id: vine.number().min(1).optional(),
    }),
);

/**
 * Stock report query contract. The Stock report is a current snapshot with no date dimension, so it
 * drops `date_from` / `date_to` and adds the `status` filter (including the derived `lowstock`).
 */
export const adminStockReportValidator = vine.compile(
    vine.object({
        status: vine.enum(["all", "instock", "outofstock", "onbackorder", "lowstock"]).optional(),
        q: vine.string().trim().maxLength(120).optional(),
        order_by: vine.string().trim().maxLength(40).optional(),
        order_dir: vine.enum(["asc", "desc"]).optional(),
        page: vine.number().min(1).optional(),
        limit: vine.number().min(1).max(200).optional(),
        format: vine.enum(["csv"]).optional(),
    }),
);

/**
 * Audience report TABLE endpoints (`…/reports/audience/sources`, `…/reports/audience/pages`): the
 * report-table window + flat sort + pagination contract, sorted by visits / orders / conversion /
 * pageviews. `kind` picks landing pages (where visits start) or every page viewed.
 */
export const adminAudienceTableValidator = vine.compile(
    vine.object({
        date_from: vine.string().trim().maxLength(40),
        date_to: vine.string().trim().maxLength(40),
        kind: vine.enum(["landing", "page"]).optional(),
        order_by: vine.enum(["sessions", "orders", "conversion_rate", "pageviews"]).optional(),
        order_dir: vine.enum(["asc", "desc"]).optional(),
        page: vine.number().min(1).optional(),
        limit: vine.number().min(1).max(200).optional(),
        format: vine.enum(["csv"]).optional(),
    }),
);

/** Audience Speed card (`…/reports/audience/vitals`): just the report window. */
export const adminAudienceVitalsValidator = vine.compile(
    vine.object({
        date_from: vine.string().trim().maxLength(40),
        date_to: vine.string().trim().maxLength(40),
    }),
);
