import type { ProductDetail } from "#/lib/data";
import { routes } from "#/lib/routes";

import type { PurchaseProduct } from "./purchase";

/**
 * What the product payload alone says about the page, shared by the page and its loading state (which
 * has nothing else yet).
 */

/** The first brand as a link to its products. */
export function productBrand(product: ProductDetail): { name: string; href: string } | null {
    const brand = product.brands?.[0];
    if (!brand) return null;
    return { name: brand.name ?? "", href: routes.products.generate(undefined, { brand: brand.slug ?? String(brand.id) }) };
}

/** A live curated deal counts down to its own end (and shows its allocation); else the sale's end. */
export function dealEnd(product: ProductDetail): string | null {
    return product.deal?.ends_at ?? (product.on_sale && product.sale_ends_at ? product.sale_ends_at : null);
}

/** The fields the purchase state reads. */
export function purchaseProduct(product: ProductDetail): PurchaseProduct {
    return {
        id: product.id,
        name: product.name ?? "",
        type: product.type,
        regular_price: product.regular_price,
        effective_price: product.effective_price,
        on_sale: product.on_sale,
        stock_status: product.stock_status,
        sold_individually: product.sold_individually,
        external_url: product.external_url,
    };
}
