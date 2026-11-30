import type { Brand } from "#/lib/data";

/** A brand tile's data (home brand row, the brands directory). */
export interface BrandTileData {
    id: number;
    name: string;
    slug: string | null;
    image: string | null;
}

/** One letter section of the brands directory. */
export interface BrandGroup {
    letter: string;
    brands: BrandTileData[];
}

/** Named brands as tile data, in the API's order; nameless brands are dropped. */
export function toBrandTiles(brands: readonly Brand[]): BrandTileData[] {
    return brands
        .filter((brand) => (brand.name ?? "").trim() !== "")
        .map((brand) => ({
            id: brand.id,
            name: brand.name!.trim(),
            slug: brand.slug ?? null,
            /** `image_url` is served but not in the OpenAPI `Brand` yet (gap G2). */
            image: (brand as { image_url?: string | null }).image_url ?? null,
        }));
}

/** The brand's catalog URL (its products listing). */
export function brandListingHref(brand: Pick<BrandTileData, "id" | "slug">): string {
    return `/products?brand=${encodeURIComponent(brand.slug ?? String(brand.id))}`;
}

/** Arabic-script variants folded onto their Persian letter, and آ onto ا, so they share a section. */
const FOLD: Record<string, string> = { ي: "ی", ى: "ی", ك: "ک", آ: "ا", أ: "ا", إ: "ا", ة: "ه", ؤ: "و" };

/** The directory letter of a name: its folded first letter, upper-cased for Latin; digits and symbols → "#". */
export function brandLetter(name: string): string {
    const first = name.trim().charAt(0);
    if (!first) return "#";
    const folded = FOLD[first] ?? first;
    if (/\p{L}/u.test(folded)) return folded.toLocaleUpperCase("en");
    return "#";
}

/**
 * Brands grouped by first letter for the directory, sorted with the shop locale's collation (Persian
 * letters in alphabet order; Latin after them in `fa`, before them in `en`); "#" always last.
 */
export function groupBrandsByLetter(brands: readonly BrandTileData[], locale: string): BrandGroup[] {
    const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
    const isLatin = (letter: string) => /^[A-Z]$/.test(letter);
    const rank = (letter: string) => {
        if (letter === "#") return 2;
        return isLatin(letter) === (locale === "fa") ? 1 : 0;
    };
    const groups = new Map<string, BrandTileData[]>();
    for (const brand of brands) {
        const letter = brandLetter(brand.name);
        groups.set(letter, [...(groups.get(letter) ?? []), brand]);
    }
    return [...groups.entries()]
        .map(([letter, list]) => ({ letter, brands: list.toSorted((a, b) => collator.compare(a.name, b.name)) }))
        .toSorted((a, b) => rank(a.letter) - rank(b.letter) || collator.compare(a.letter, b.letter));
}
