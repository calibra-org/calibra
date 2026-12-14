/**
 * The SEO guidance every admin editor shares (pages, posts, products): the soft length limits, the
 * `<title>` the storefront renders, and the host on a search-result preview's address line. One
 * module, so the editors' previews and hints cannot drift apart.
 */

/** SEO length guidance (pages spec §8): soft warnings only, never a block. */
export const SEO_TITLE_SOFT_MAX = 60;
export const SEO_DESCRIPTION_SOFT_MIN = 70;
export const SEO_DESCRIPTION_SOFT_MAX = 160;

export type LengthHint = "ok" | "short" | "long";

export function seoTitleHint(value: string): LengthHint {
    return Array.from(value.trim()).length > SEO_TITLE_SOFT_MAX ? "long" : "ok";
}

export function seoDescriptionHint(value: string): LengthHint {
    const length = Array.from(value.trim()).length;
    if (length === 0) return "ok";
    if (length < SEO_DESCRIPTION_SOFT_MIN) return "short";
    if (length > SEO_DESCRIPTION_SOFT_MAX) return "long";
    return "ok";
}

function squash(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

/**
 * The `<title>` the storefront renders: the merchant's SEO title as is (spaces collapsed), else the
 * page's own name with the shop name after it (the storefront layout's `"%s | {shop}"` template).
 */
export function snippetTitle(seoTitle: string, pageName: string, shopName: string | null): string {
    const seo = squash(seoTitle);
    if (seo !== "") return seo;
    const name = squash(pageName);
    if (name === "") return "";
    return shopName ? `${name} | ${shopName}` : name;
}

/** The storefront's host (`volta.example.com`) for the address line, or `""` when unknown. */
export function shopHost(origin: string | null): string {
    if (!origin) return "";
    try {
        return new URL(origin).host;
    } catch {
        return "";
    }
}
