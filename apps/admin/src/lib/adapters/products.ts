import type { AdminSchemas } from "@calibra/sdk";

import type {
    AdminProduct,
    Backorders,
    LocalizedString,
    MoneyMinor,
    ProductStatus,
    ProductStockRow,
    StockStatus,
    TaxonomyRef,
} from "#/lib/types";

type Schemas = AdminSchemas["schemas"];
type SdkAdminProduct = Schemas["AdminProduct"];
type SdkTaxonomyRef = Schemas["ProductTaxonomyRef"];

/** Drop unnamed terms and coalesce nulls so the chips always have a label + slug to render. */
function toTaxonomyRefs(terms: SdkTaxonomyRef[] | undefined): TaxonomyRef[] {
    return (terms ?? []).map((term) => ({ id: term.id, name: term.name ?? "", slug: term.slug ?? "" }));
}

const VIEW_PRODUCT_STATUS_MAP: Record<string, ProductStatus> = {
    draft: "draft",
    publish: "publish",
    published: "publish",
    pending: "pending",
    private: "private",
    archived: "draft",
};

const STOCK_STATUS_FROM_API: Record<string, StockStatus> = {
    in_stock: "instock",
    out_of_stock: "outofstock",
    on_backorder: "onbackorder",
};

/**
 * The product's availability as the API stamps it (`stock_status`: in_stock / out_of_stock /
 * on_backorder), the same value the list's stock filter and its counts read, so a row's badge always
 * agrees with the filter that listed it. Unknown or missing reads as in stock (unmanaged).
 */
export function toStockStatus(value: string | null | undefined): StockStatus {
    return STOCK_STATUS_FROM_API[value ?? ""] ?? "instock";
}

interface SdkStockLocation {
    location_id?: number | null;
    stock_quantity?: number;
    manage_stock?: boolean;
    backorders?: string;
    stock_status?: string;
    low_stock_threshold?: number | null;
}

/** The product-level row among the inventory `locations` (the one without a warehouse), or null. */
export function toProductStockRow(locations: SdkStockLocation[] | undefined): ProductStockRow | null {
    const row = (locations ?? []).find((location) => location.location_id === null || location.location_id === undefined);
    if (!row) return null;
    const backorders: Backorders = row.backorders === "notify" || row.backorders === "yes" ? row.backorders : "no";
    const status = row.stock_status;
    return {
        manageStock: row.manage_stock === true,
        stockQuantity: Number(row.stock_quantity ?? 0),
        stockStatus: status === "outofstock" || status === "onbackorder" ? status : "instock",
        backorders,
        lowStockThreshold: row.low_stock_threshold ?? null,
    };
}

function dup(value: string | null | undefined): LocalizedString {
    const safe = typeof value === "string" ? value : "";
    return { fa: safe, en: safe };
}

/**
 * SDK `AdminProduct` → admin view `AdminProduct`. The list endpoint now exposes the full set of
 * extended fields (catalog_visibility, sale schedule, dimensions, inventory aggregate, gallery
 * URLs, gtin, deleted_at) so the view-side struct mirrors them 1:1.
 */
export function toAdminProduct(p: SdkAdminProduct): AdminProduct {
    const status = VIEW_PRODUCT_STATUS_MAP[p.status] ?? "draft";
    const type = (p.type === "virtual" || p.type === "downloadable" ? "simple" : p.type) as AdminProduct["type"];
    const inventory = (
        p as {
            inventory?: {
                total?: number;
                low_stock?: boolean;
                locations?: SdkStockLocation[];
            };
        }
    ).inventory;
    const galleryUrls = (p as { gallery_image_urls?: string[] }).gallery_image_urls ?? [];
    const gtin = (p as { gtin?: string | null }).gtin ?? null;
    const catalogVisibility = (p as { catalog_visibility?: string }).catalog_visibility ?? "visible";
    const saleStartsAt = (p as { sale_starts_at?: string | null }).sale_starts_at ?? null;
    const saleEndsAt = (p as { sale_ends_at?: string | null }).sale_ends_at ?? null;
    const createdAt = (p as { created_at?: string }).created_at ?? new Date().toISOString();
    const updatedAt = (p as { updated_at?: string }).updated_at ?? createdAt;
    const deletedAt = (p as { deleted_at?: string | null }).deleted_at ?? null;

    const categories = toTaxonomyRefs(p.categories);
    const tags = toTaxonomyRefs(p.tags);
    const brands = toTaxonomyRefs(p.brands);

    const stockQuantity = inventory?.total ?? null;
    const lowStock = inventory?.low_stock === true;
    const stockStatus = toStockStatus(p.stock_status);
    const stockRow = toProductStockRow(inventory?.locations);
    const manageStock = stockRow?.manageStock === true;

    return {
        id: p.id,
        sku: p.sku ?? "",
        gtin,
        type,
        status,
        catalogVisibility: catalogVisibility as AdminProduct["catalogVisibility"],
        name: dup(p.name),
        slug: dup(p.slug),
        shortDescription: dup(p.short_description),
        regularPrice: Number(p.regular_price ?? 0) as MoneyMinor,
        salePrice: p.sale_price === null || p.sale_price === undefined ? null : (Number(p.sale_price) as MoneyMinor),
        saleStartsAt,
        saleEndsAt,
        stockQuantity,
        stockStatus,
        manageStock,
        lowStock,
        stockRow,
        featured: Boolean(p.featured),
        isFavorite: Boolean((p as { is_favorite?: boolean }).is_favorite),
        categories,
        tags,
        brands,
        categoryIds: categories.map((c) => c.id),
        brandId: brands[0]?.id ?? null,
        tagIds: tags.map((t) => t.id),
        imageUrl: p.featured_image_url ?? null,
        galleryImageUrls: galleryUrls,
        weightGrams: null,
        createdAt,
        updatedAt,
        deletedAt,
    };
}
