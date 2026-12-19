/**
 * Who a post's byline names in public (the post header, cards, RSS and JSON-LD). The API snapshots
 * the author's display name at publish, and a staff account often has none worth printing: an
 * account handle (`admin`, `sara.k`), a role word or nothing. Those read as the shop's own editorial
 * desk instead («تحریریهٔ {shop}»), so a reader never sees a login name. Presentation only: the
 * stored name is untouched. Shared by the storefront (bylines, feeds, structured data) and the API's
 * demo seeder (which names a demo member only when its name would not print).
 */

/** A byline: a real person's name, or the shop (rendered as its editorial desk with its logo). */
export interface PublicByline {
    name: string;
    kind: "person" | "shop";
}

/** Role and placeholder words that are never a person's public name (compared case-insensitively). */
const NOT_A_NAME = new Set(["admin", "administrator", "staff", "owner", "test", "user", "support"]);

/** A login handle: Latin letters, digits and `._@-` only, with no space (a real name has a space or non-Latin letters). */
const HANDLE = /^[A-Za-z0-9._@-]+$/;

/** Whether `name` is something a reader should see as a byline (not empty, not a handle, not a role word). */
export function isPublicAuthorName(name: string | null | undefined): name is string {
    const trimmed = name?.trim() ?? "";
    if (trimmed === "") return false;
    if (HANDLE.test(trimmed)) return false;
    return !NOT_A_NAME.has(trimmed.toLowerCase());
}

/** The byline for a post: the author when their name is public, otherwise the shop. */
export function publicByline(authorName: string | null | undefined, shopName: string): PublicByline {
    if (isPublicAuthorName(authorName)) return { name: authorName.trim(), kind: "person" };
    return { name: shopName, kind: "shop" };
}
