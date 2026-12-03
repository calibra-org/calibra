import { activeReportId } from "#/components/nav/nav-config";

/**
 * What the analytics layout's persistent chrome shows for one report, and the shape of the body
 * skeleton while that report streams in. The layout owns the title row, the report tabs and the
 * toolbar, so switching reports never skeletons them; this table is the only per-report switch.
 *
 * - `subtitle` — a key in the `Analytics` namespace shown ahead of the freshness note.
 * - `freshness` — the report has a cache window, so the subtitle carries «به‌روزرسانی … پیش».
 * - `toolbar` — `full` (window, comparison, buckets), `window` (the map: window plus its metric
 *   toggle) or `none` (Stock is a current snapshot).
 * - `body` — the skeleton the body shows while the report loads; `tiles` / `charts` size the
 *   windowed one to the report's own KPI row and chart row.
 */
export interface ReportChrome {
    subtitle?: "audience.subtitle" | "mapSubtitle" | "stockAsOfNow";
    freshness: boolean;
    toolbar: "full" | "window" | "none";
    body: "report" | "stock" | "map";
    tiles?: number;
    charts?: 1 | 2;
}

export const REPORT_CHROME: Readonly<Record<string, ReportChrome>> = {
    overview: { freshness: true, toolbar: "full", body: "report", tiles: 5, charts: 2 },
    revenue: { freshness: true, toolbar: "full", body: "report", tiles: 7, charts: 1 },
    orders: { freshness: true, toolbar: "full", body: "report", tiles: 4, charts: 1 },
    products: { freshness: true, toolbar: "full", body: "report", tiles: 3, charts: 1 },
    categories: { freshness: true, toolbar: "full", body: "report", tiles: 3, charts: 1 },
    coupons: { freshness: true, toolbar: "full", body: "report", tiles: 2, charts: 1 },
    taxes: { freshness: true, toolbar: "full", body: "report", tiles: 4, charts: 1 },
    stock: { subtitle: "stockAsOfNow", freshness: false, toolbar: "none", body: "stock" },
    audience: { subtitle: "audience.subtitle", freshness: true, toolbar: "full", body: "report", tiles: 5, charts: 2 },
    map: { subtitle: "mapSubtitle", freshness: false, toolbar: "window", body: "map" },
};

/** The report `pathname` shows (Overview for anything the tabs don't list). */
export function reportIdFor(pathname: string): string {
    return activeReportId(pathname) ?? "overview";
}

export function reportChrome(id: string): ReportChrome {
    return REPORT_CHROME[id] ?? REPORT_CHROME.overview!;
}
