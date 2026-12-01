import { type Template, templatePathname } from "./registry";

/**
 * Where a shop request renders from, given next-intl's decision. Pure (no Next APIs), so the proxy's
 * routing is unit-tested without a server.
 *
 * - `requestUrl` is the URL the visitor asked for.
 * - `intlRewrite` is next-intl's `x-middleware-rewrite` target (absolute or path), or `null` when it
 *   let the request through unchanged (e.g. `/en/cart`).
 * - Returns the absolute internal URL to rewrite to (query string kept), or `null` when the request
 *   renders at next-intl's own target and no extra rewrite is needed. That is the case for every
 *   default-template request except a reserved path, so its code path does not change.
 */
export function buildTemplateRewrite(input: {
    requestUrl: string;
    intlRewrite: string | null;
    template: Template;
    /** The validated shop's slug: the `[tenant]` param of a per-tenant tree (bazaar). */
    tenantSlug?: string | null;
    locales: readonly string[];
    defaultLocale: string;
}): string | null {
    const target = new URL(input.intlRewrite ?? input.requestUrl, input.requestUrl);
    const first = target.pathname.split("/").find(Boolean) ?? "";
    const locale = input.locales.includes(first) ? first : input.defaultLocale;
    const next = templatePathname(input.template, target.pathname, locale, input.tenantSlug);
    if (next === target.pathname) return null;
    target.pathname = next;
    return target.toString();
}
