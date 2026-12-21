/**
 * URLs that hold a credential: a sales invoice's link token pays the document (`docs/invoices.md`
 * §11), so no log line or error report may carry one. Matches the API route,
 * the shop page and the shop's PDF route.
 */
const SALES_INVOICE_TOKEN = /(\/storefront\/sales-invoices\/|\/api\/invoice\/|\/i\/(?=[\w-]{22}(?![\w-])))[^/?#\s"']+/g;

/** `text` with every such token replaced by its parameter name. */
export function withoutLinkTokens(text: string): string {
    return text.replace(SALES_INVOICE_TOKEN, "$1:token");
}

/** Every string inside `value` through {@link withoutLinkTokens}, in place, for an error-tracking event. */
export function scrubLinkTokens<T>(value: T, seen = new WeakSet<object>()): T {
    if (typeof value === "string") return withoutLinkTokens(value) as T;
    if (value === null || typeof value !== "object" || seen.has(value)) return value;
    seen.add(value);
    for (const [key, item] of Object.entries(value)) {
        const clean = scrubLinkTokens(item, seen);
        if (clean !== item) (value as Record<string, unknown>)[key] = clean;
    }
    return value;
}
