import { routes } from "#/lib/routes";

/**
 * The payable link of a sales invoice at the proxy (docs/invoices.md §7.1). The token in
 * `/i/<token>` opens and pays a document, so it must never become a route segment: every bazaar URL
 * keeps a prerendered shell in the shared route cache, which would store one secret per link. The
 * proxy renders the fixed `/i` page instead, with the token in `?t=`, read only inside its live hole.
 *
 * Pure (no request APIs), so the rewrite is unit-tested without a server.
 */

/** The link's folder: the public path without its token. */
export const SALES_INVOICE_PATH = routes.invoice.template.slice(0, routes.invoice.template.lastIndexOf("/"));

/** The query parameter the page reads the token from. */
export const SALES_INVOICE_TOKEN_PARAM = "t";

/**
 * Headers of every answer on a payable link: stored nowhere, indexed nowhere, and never repeated in a
 * `Referer` (the redirect to the payment gateway leaves from this page).
 */
export const SALES_INVOICE_HEADERS = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
} as const;

interface Locales {
    locales: readonly string[];
    defaultLocale: string;
}

/** The locale prefix (or the default locale) of a public path, and the path without it. */
function splitLocale(pathname: string, { locales, defaultLocale }: Locales): { locale: string; rest: string } {
    const first = pathname.split("/")[1] ?? "";
    if (!locales.includes(first)) return { locale: defaultLocale, rest: pathname };
    return { locale: first, rest: pathname.slice(first.length + 1) || "/" };
}

/** Whether a public path is a payable link, in either language. Such a path is a secret: analytics drop it. */
export function isSalesInvoicePath(pathname: string): boolean {
    const path = pathname.replace(/^\/(?:fa|en)(?=\/|$)/, "");
    return path === SALES_INVOICE_PATH || path.startsWith(`${SALES_INVOICE_PATH}/`);
}

/**
 * Where a payable link renders from: `/{locale}/i?t=<token>`, the other query parameters (the gateway's
 * `payment` / `reason`) kept. A malformed token rewrites too (the API answers it the same 404 as an
 * unknown one), and `/i?t=` given directly keeps its own token. `null` for every other path.
 */
export function salesInvoiceRequest(url: string, locales: Locales): { target: string } | null {
    const target = new URL(url);
    const { locale, rest } = splitLocale(target.pathname, locales);
    if (!isSalesInvoicePath(rest)) return null;
    const token = rest.slice(SALES_INVOICE_PATH.length + 1);
    if (token !== "") target.searchParams.set(SALES_INVOICE_TOKEN_PARAM, token);
    target.pathname = `/${locale}${SALES_INVOICE_PATH}`;
    return { target: target.toString() };
}
