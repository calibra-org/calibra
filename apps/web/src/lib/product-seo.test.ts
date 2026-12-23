import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { productRobots, productStructuredData, type SeoProduct } from "#/lib/product-seo";

const PRODUCT: SeoProduct = {
    name: "کیف دوشی",
    sku: "BAG-1",
    short_description: "<p>چرم <b>طبیعی</b></p>",
    description: null,
    brands: [],
    effective_price: 29_000_000,
    stock_status: "in_stock",
    is_sample: false,
};
const CONTEXT = { image: "https://media.example/bag.webp", shopName: "پوشاک نیلوفر", rating: null };

describe("search engines and sample products", () => {
    it("keeps a sample out of the index, and leaves the merchant's own products alone", () => {
        assert.deepEqual(productRobots({ is_sample: true }), { index: false, follow: true });
        assert.equal(productRobots({ is_sample: false }), undefined);
        assert.equal(productRobots({}), undefined, "an API without the flag changes nothing");
    });

    it("announces no offer for a sample", () => {
        assert.equal(productStructuredData({ ...PRODUCT, is_sample: true }, CONTEXT), null);
    });

    it("describes a real product with its price in rials, stock and rating", () => {
        const data = productStructuredData(PRODUCT, { ...CONTEXT, rating: { average: 4.25, count: 3 } })!;
        assert.equal(data["@type"], "Product");
        assert.equal(data.description, "چرم طبیعی");
        assert.deepEqual(data.image, ["https://media.example/bag.webp"]);
        assert.deepEqual(data.offers, {
            "@type": "Offer",
            price: 29_000_000,
            priceCurrency: "IRR",
            availability: "https://schema.org/InStock",
            seller: { "@type": "Organization", name: "پوشاک نیلوفر" },
        });
        assert.equal((data.aggregateRating as { reviewCount: number }).reviewCount, 3);
        const sold = productStructuredData({ ...PRODUCT, stock_status: "out_of_stock" }, CONTEXT)!;
        assert.equal((sold.offers as { availability: string }).availability, "https://schema.org/OutOfStock");
        assert.equal(sold.aggregateRating, undefined);
    });
});
