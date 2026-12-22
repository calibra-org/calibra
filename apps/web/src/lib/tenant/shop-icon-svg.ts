import { SHOP_ICON_GLYPHS } from "./shop-icon-glyphs";

const FILE = /^([0-9a-f]{2,4}|shop)-([0-9a-f]{6})-([0-9a-f]{6})\.svg$/;

/** A shopping bag, for a name with no letter to draw. */
const BAG = "M20 24h24l3 25a3 3 0 0 1-3 3H20a3 3 0 0 1-3-3zM24 24a8 8 0 0 1 16 0h-4a4 4 0 0 0-8 0z";

/** The icon a `/shop-icon/<file>` address describes, or `null` when it is not one {@link shopIconPath} writes. */
export function shopIconSvg(file: string): string | null {
    const [, letter, fill, ink] = FILE.exec(file) ?? [];
    if (letter === undefined) return null;
    const shape = letter === "shop" ? BAG : SHOP_ICON_GLYPHS[String.fromCodePoint(Number.parseInt(letter, 16))];
    if (shape === undefined) return null;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><rect width="64" height="64" rx="14" fill="#${fill}"/><path fill="#${ink}" d="${shape}"/></svg>`;
}
