/**
 * The search-result and social-card previews of a post (blog spec §5.3 «سئو»), by characters: the
 * title cut at 60 characters and the description at 160, each with `…`. Search engines cut by pixel
 * width, so this is a guide, not a promise (pixel measuring is v1.1). Pure, no DOM.
 */

/** Characters of the title a result shows before it is cut. */
export const SERP_TITLE_MAX = 60;
/** Characters of the description a result shows before it is cut. */
export const SERP_DESCRIPTION_MAX = 160;

/** `text` cut to `max` characters (code points, so a Persian letter or an emoji counts once) with `…`. */
export function truncateChars(text: string, max: number): { text: string; cut: boolean } {
    const chars = Array.from(text);
    if (chars.length <= max) return { text, cut: false };
    return {
        text: `${chars
            .slice(0, Math.max(0, max - 1))
            .join("")
            .trimEnd()}…`,
        cut: true,
    };
}

function squash(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

export interface SerpInput {
    /** The SEO title in the editing language (`""` = the post title is used). */
    seoTitle: string;
    /** The post's title in the editing language. */
    title: string;
    /** The shop's name, added after the post title when there is no SEO title. */
    shopName: string | null;
    /** The SEO description (`""` = the excerpt, then the automatic excerpt). */
    seoDescription: string;
    excerpt: string;
    autoExcerpt: string;
    /** The storefront's host (`volta.example.com`), `""` when unknown. */
    host: string;
    slug: string;
    /** `"/en"` for a language other than the shop's main one, else `""`. */
    localePrefix?: string;
}

export interface Serp {
    title: string;
    titleCut: boolean;
    description: string;
    descriptionCut: boolean;
    /** Where the description came from. */
    descriptionSource: "seo" | "excerpt" | "auto" | "none";
    /** The breadcrumb line: `host › blog › slug` (`host › en › blog › slug` for English). */
    breadcrumb: string[];
}

/** The title the storefront puts in `<title>`: the SEO title, else «post title | shop». */
export function serpFullTitle(seoTitle: string, title: string, shopName: string | null): string {
    const seo = squash(seoTitle);
    if (seo !== "") return seo;
    const name = squash(title);
    if (name === "") return "";
    return shopName ? `${name} | ${shopName}` : name;
}

/** The description the storefront puts in its meta tag, and where it came from. */
export function serpFullDescription(input: Pick<SerpInput, "seoDescription" | "excerpt" | "autoExcerpt">): {
    text: string;
    source: Serp["descriptionSource"];
} {
    const seo = squash(input.seoDescription);
    if (seo !== "") return { text: seo, source: "seo" };
    const excerpt = squash(input.excerpt);
    if (excerpt !== "") return { text: excerpt, source: "excerpt" };
    const auto = squash(input.autoExcerpt);
    if (auto !== "") return { text: auto, source: "auto" };
    return { text: "", source: "none" };
}

/** `host › blog › slug`: the address line of a result, each part shown as is (a Persian slug stays Persian). */
export function serpBreadcrumb(host: string, slug: string, localePrefix = ""): string[] {
    const parts = [host, ...localePrefix.split("/"), "blog", slug.replace(/^\/+|\/+$/g, "")];
    return parts.filter((part) => part !== "");
}

export function buildSerp(input: SerpInput): Serp {
    const title = truncateChars(serpFullTitle(input.seoTitle, input.title, input.shopName), SERP_TITLE_MAX);
    const full = serpFullDescription(input);
    const description = truncateChars(full.text, SERP_DESCRIPTION_MAX);
    return {
        title: title.text,
        titleCut: title.cut,
        description: description.text,
        descriptionCut: description.cut,
        descriptionSource: full.source,
        breadcrumb: serpBreadcrumb(input.host, input.slug, input.localePrefix),
    };
}
