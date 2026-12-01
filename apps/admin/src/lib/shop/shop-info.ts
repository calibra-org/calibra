/** The shop the signed-in owner manages, as the top bar shows it. */
export interface ShopInfo {
    name: string;
    slug: string;
    /**
     * The storefront's live origin, resolved by the API (`GET /admin/shop`): the shop's live custom
     * domain, else its platform subdomain, else the deployment's `SHOP_URL_TEMPLATE` in dev.
     */
    storefrontUrl: string;
}

/**
 * The page "View shop" opens: the storefront's home on the origin the API resolved. Returns `null`
 * for anything that is not an absolute http(s) URL, so a malformed value can never become a
 * `javascript:` link or a path relative to the admin host.
 */
export function storefrontHomeUrl(storefrontUrl: string | null | undefined): string | null {
    if (!storefrontUrl) return null;
    try {
        const url = new URL(storefrontUrl);
        if (url.protocol !== "https:" && url.protocol !== "http:") return null;
        return `${url.origin}/`;
    } catch {
        return null;
    }
}
