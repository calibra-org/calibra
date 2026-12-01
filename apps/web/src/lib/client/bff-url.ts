/** `path` (a storefront route handler) with the shopper's locale, and any extra params, as its query string. Pure. */
export function bffUrl(path: string, locale: string, params: Readonly<Record<string, string>> = {}): string {
    return `${path}?${new URLSearchParams({ ...params, locale }).toString()}`;
}
