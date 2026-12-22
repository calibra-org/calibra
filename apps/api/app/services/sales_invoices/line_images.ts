import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import { pickVariantUrl } from "#services/media_variants";

/** What a printed row remembers of the catalog. */
interface PrintedLine {
    product_id: number | null;
    variation_id: number | null;
}

/**
 * The thumbnail URL of each row, in order: the version's own photo, else the product's first one. `null`
 * for a custom row and for a product that is gone or has no photo. Today's photo, not a snapshot: it
 * only helps the reader recognise the item.
 */
export async function lineImageUrls(lines: readonly PrintedLine[]): Promise<(string | null)[]> {
    const ids = (values: (number | null)[]) => [...new Set(values.filter((value): value is number => value !== null))];
    const productIds = ids(lines.map((line) => line.product_id));
    if (productIds.length === 0) return lines.map(() => null);
    const variationIds = ids(lines.map((line) => line.variation_id));

    const products = await Product.query()
        .whereIn("id", productIds)
        .preload("images", (images) => images.orderBy("position", "asc").preload("media"));
    const variations =
        variationIds.length === 0 ? [] : await ProductVariation.query().whereIn("id", variationIds).preload("image");

    const ofProduct = new Map(
        products.map((product) => [Number(product.id), pickVariantUrl(product.images[0]?.media, "thumbnail")]),
    );
    const ofVariation = new Map(
        variations.map((variation) => [Number(variation.id), pickVariantUrl(variation.image, "thumbnail")]),
    );
    return lines.map((line) => {
        const own = line.variation_id === null ? null : (ofVariation.get(line.variation_id) ?? null);
        return own ?? (line.product_id === null ? null : (ofProduct.get(line.product_id) ?? null));
    });
}
