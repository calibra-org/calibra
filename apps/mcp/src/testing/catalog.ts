/**
 * Catalog payloads the catalog tool suites share (the API's admin product detail shape). Never
 * imported by the service itself.
 */

export const PRODUCT = {
    id: 12,
    type: "variable",
    status: "publish",
    sku: "BAG-1",
    name: "کیف چرمی",
    slug: "کیف-چرمی",
    regular_price: 25_000_000,
    sale_price: 20_000_000,
    effective_price: 20_000_000,
    on_sale: true,
    sale_starts_at: "2026-12-01T00:00:00.000+00:00",
    sale_ends_at: null,
    stock_status: "instock",
    inventory: { total: 7, locations: [{ manage_stock: true }] },
    categories: [{ id: 3, name: "کیف" }],
    brands: [{ id: 4, name: "ولتا" }],
    tags: [],
    attribute_links: [{ attribute_id: 2, term_ids: [5, 6], used_for_variation: true }],
    images: [{ media_id: 9, url: "https://cdn.test/9.webp" }],
    description: "<p>چرم <b>طبیعی</b> &amp; دست‌دوز</p>",
    translations: [{ locale: "fa", name: "کیف چرمی", slug: "کیف-چرمی", description: "<p>چرم</p>" }],
    weight_grams: 800,
    updated_at: "2026-12-06T10:00:00.000+00:00",
    deleted_at: null,
};
