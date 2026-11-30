/** The image fields a catalog product payload carries. */
export interface ProductImageFields {
    featured_image?: { url: string } | null;
    featured_image_url?: string | null;
}

/**
 * The URL to hand `next/image` for a product: the full-size original, so the optimizer resizes
 * down to each card's real width. `featured_image_url` is the API's 150px thumbnail meant for
 * fixed-size admin cells; it is only the fallback for payloads that predate `featured_image`.
 */
export function productImageSrc(product: ProductImageFields | null | undefined): string | null {
    return product?.featured_image?.url ?? product?.featured_image_url ?? null;
}

/** The URL to hand `next/image` for a category or brand: its full-size original, else the thumbnail. */
export function taxonomyImageSrc(
    entry: { image?: { url: string } | null; image_url?: string | null } | null | undefined,
): string | null {
    const url = entry?.image?.url ?? entry?.image_url ?? null;
    return url === "" ? null : url;
}
