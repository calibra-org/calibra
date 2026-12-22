import { persianToLatin } from "./persian-to-latin";

/** The API's limits on a shop address (`apps/api/app/services/platform/signup_slug_policy.ts`). */
export const SHOP_SLUG_MIN = 3;
export const SHOP_SLUG_MAX = 30;

/** Words that say "shop" and nothing about which one: «فروشگاه مهر» is better off at `mehr`. */
const GENERIC = new Set(["foroushgah", "maghaze"]);

/** Whole words while they fit, so a long name ends on a word; a first word longer than the limit is cut. */
function fitWords(words: readonly string[]): string {
    let slug = "";
    for (const word of words) {
        const next = slug ? `${slug}-${word}` : word;
        if (next.length > SHOP_SLUG_MAX) break;
        slug = next;
    }
    return slug || (words[0] ?? "").slice(0, SHOP_SLUG_MAX);
}

/**
 * A shop address suggested from the shop's name while the owner has not typed one: Persian words
 * spelled in Latin letters («گل‌فروشی بهار» → `gol-foroushi-bahar`), everything that is not a letter
 * or digit a single dash, at most 30 characters, cut between words. The word «فروشگاه» is dropped
 * when something else names the shop. Gives "" when the name cannot make an address the API would
 * take: nothing to spell, digits only, or under 3 characters.
 */
export function suggestShopSlug(name: string): string {
    const words = persianToLatin(name)
        .normalize("NFKD")
        .replace(/[\u0300-\u036f'’]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
    const telling = words.filter((word) => !GENERIC.has(word));
    const slug = fitWords(telling.length > 0 ? telling : words);
    return slug.length < SHOP_SLUG_MIN || /^[\d-]*$/.test(slug) ? "" : slug;
}
