import { accentFamily, DEFAULT_ACCENT, parseBrandColor, toHex } from "./branding";

/** Every character `shop-icon-glyphs.ts` can draw (`shop-icon.test.ts` keeps the two equal). The shapes stay out of the browser. */
export const SHOP_ICON_LETTERS = "ءآأؤئابةتثجحخدذرزسشصضطظعغفقلمنهوپچژکگیABCDEFGHIJKLMNOPQRSTUVWXYZ۰۱۲۳۴۵۶۷۸۹0123456789";

/** Arabic keyboards type these for the Persian letters. */
const PERSIAN: Readonly<Record<string, string>> = { ي: "ی", ى: "ی", ك: "ک", إ: "أ" };

/** The first character of the name the icon can draw (a quote mark or an emoji is passed over), or `null`. */
export function shopIconLetter(name: string): string | null {
    for (const char of name) {
        const letter = PERSIAN[char] ?? char.toUpperCase();
        if (SHOP_ICON_LETTERS.includes(letter)) return letter;
    }
    return null;
}

/**
 * The tab icon of a shop that uploaded none: its first letter on its brand colour, like the tile its
 * header shows without a logo. The address carries everything the drawing needs, so the file is the
 * same for ever and a new name or colour is a new address (browsers keep a tab icon for weeks). It is
 * a real file, not a `data:` URL, because search engines only show an icon they can fetch.
 */
export function shopIconPath(name: string, accent: string): string {
    const { accent: fill, accentForeground } = accentFamily(parseBrandColor(accent) ?? DEFAULT_ACCENT);
    const letter = shopIconLetter(name)?.codePointAt(0)?.toString(16) ?? "shop";
    return `/shop-icon/${letter}-${toHex(fill).slice(1)}-${toHex(accentForeground).slice(1)}.svg`;
}
