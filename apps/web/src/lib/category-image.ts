import { type ProductImageFields, productImageSrc } from "#/lib/product-image";

/** A product as a category image picker sees it. */
export interface ImageCandidate extends ProductImageFields {
    name?: string | null;
}

/** Text folded for a loose "does the product name mention the category" check (case, Arabic letters, spaces, ZWNJ). */
function fold(text: string): string {
    return text.toLocaleLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\s‌]+/g, "");
}

/**
 * The product photo that stands in for a category's image while the API serves none. Prefers a
 * product whose name mentions the category (a "Laptop" tile shows a laptop, not the accessory that
 * happens to sell best there), then any product with a photo. `used` collects photos already shown
 * on the page: an unused one wins over a repeat, so sibling tiles don't show the same picture.
 * The chosen photo is added to `used`. `null` when no product has a photo.
 */
export function pickCategoryImage(
    categoryName: string,
    products: readonly ImageCandidate[],
    used: Set<string> = new Set(),
): string | null {
    const withImage = products.flatMap((product) => {
        const src = productImageSrc(product);
        return src ? [{ name: product.name, src }] : [];
    });
    const needle = fold(categoryName);
    const named = needle ? withImage.filter((product) => fold(product.name ?? "").includes(needle)) : [];
    const fresh = (list: typeof withImage) => list.find((product) => !used.has(product.src));
    const pick = fresh(named) ?? fresh(withImage) ?? named[0] ?? withImage[0];
    if (!pick) return null;
    used.add(pick.src);
    return pick.src;
}
