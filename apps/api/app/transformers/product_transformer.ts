import { BaseTransformer } from "@adonisjs/core/transformers";

import type InventoryItem from "#models/inventory_item";
import type Product from "#models/product";
import type { ProductSummary } from "#services/catalog/product_summaries";
import { lowStockRemaining } from "#services/catalog/public_stock";
import {
    isLowStockRow,
    isStockStatus,
    type StorefrontStockStatus,
    summarizeStockStatuses,
    toStorefrontStockStatus,
} from "#services/catalog/stock_availability";
import { pickVariantUrl, readMediaVariants, sourceImage } from "#services/media_variants";
import { dealPayload } from "#services/merchandising/deal_rules";
import { resolvePrice } from "#services/price_resolver";
import { sampleFlag } from "#services/samples/sample_flags";
import { pickTranslation } from "#transformers/i18n_helpers";

/** Final fallback when neither the per-row nor the global low-stock threshold is configured. */
const FALLBACK_LOW_STOCK_THRESHOLD = 5;

export interface ProductTransformerOptions {
    /**
     * Global low-stock threshold from the `inventory.low_stock_threshold` setting. Per-row
     * `inventory_items.low_stock_threshold` overrides this; this is the fallback when the row
     * leaves it null (which is the common case — operators rarely set it per-row).
     */
    defaultLowStockThreshold?: number;
    /**
     * Product ids the current admin has favourited, used to stamp `is_favorite` per row. The
     * controller resolves this once per page from `product_favorites`; absent (or not containing
     * the id) means `false`.
     */
    favoriteProductIds?: ReadonlySet<number>;
}

/** A jsonb string list (key features); anything else reads as empty. */
function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export default class ProductTransformer extends BaseTransformer<Product> {
    constructor(
        resource: Product,
        protected locale: string = "fa",
        protected options: ProductTransformerOptions = {},
    ) {
        super(resource);
    }

    toObject() {
        const p = this.resource;
        const translation = pickTranslation(p.translations, this.locale);
        /** `deals` is the preloaded live set (`preloadDeals`); unloaded means "no deal". */
        const price = resolvePrice({
            regularPrice: p.regularPrice,
            salePrice: p.salePrice,
            saleStartsAt: p.saleStartsAt,
            saleEndsAt: p.saleEndsAt,
            deals: p.deals,
        });

        const sortedImages = (p.images ?? []).slice().sort((a, b) => a.position - b.position);

        return {
            id: Number(p.id),
            type: p.type,
            sku: p.sku,
            gtin: (p as unknown as { gtin?: string | null }).gtin ?? null,
            status: p.status,
            catalog_visibility: p.catalogVisibility,
            featured: p.featured,
            virtual: p.virtual,
            downloadable: p.downloadable,
            regular_price: p.regularPrice === null ? null : Number(p.regularPrice),
            sale_price: p.salePrice === null ? null : Number(p.salePrice),
            effective_price: price.effectivePrice === null ? null : Number(price.effectivePrice),
            on_sale: price.onSale,
            deal: dealPayload(price.deal),
            sale_starts_at: p.saleStartsAt?.toISO() ?? null,
            sale_ends_at: p.saleEndsAt?.toISO() ?? null,
            tax_class_id: p.taxClassId === null ? null : Number(p.taxClassId),
            tax_status: p.taxStatus,
            shipping_class_id: p.shippingClassId === null ? null : Number(p.shippingClassId),
            weight_grams: p.weightGrams,
            length_mm: p.lengthMm,
            width_mm: p.widthMm,
            height_mm: p.heightMm,
            sold_individually: p.soldIndividually,
            reviews_allowed: p.reviewsAllowed,
            external_url: p.externalUrl,
            menu_order: p.menuOrder,
            name: translation?.name ?? null,
            slug: translation?.slug ?? null,
            short_description: translation?.shortDescription ?? null,
            locale: translation?.locale ?? this.locale,
            featured_image_url: pickVariantUrl(sortedImages[0]?.media, "thumbnail"),
            featured_image: sourceImage(sortedImages[0]?.media),
            gallery_image_urls: sortedImages
                .map((img) => pickVariantUrl(img.media, "medium"))
                .filter((url): url is string => typeof url === "string"),
            is_favorite: this.options.favoriteProductIds?.has(Number(p.id)) ?? false,
            stock_status: productStockStatus(p),
            is_sample: sampleFlag(p),
            ...this.reviewSummary(),
        };
    }

    /**
     * The slim listing card (`GET /products?fields=card`, rails, deals, collections): only what a
     * product card renders — no sku / gtin, dimensions, tax or shipping class, description or gallery.
     * Every field it keeps has the same value as in {@link toObject}, so it satisfies the same schema.
     */
    forCard() {
        const p = this.resource;
        const translation = pickTranslation(p.translations, this.locale);
        const price = resolvePrice({
            regularPrice: p.regularPrice,
            salePrice: p.salePrice,
            saleStartsAt: p.saleStartsAt,
            saleEndsAt: p.saleEndsAt,
            deals: p.deals,
        });
        const firstImage = (p.images ?? []).slice().sort((a, b) => a.position - b.position)[0];
        return {
            id: Number(p.id),
            type: p.type,
            status: p.status,
            catalog_visibility: p.catalogVisibility,
            featured: p.featured,
            virtual: p.virtual,
            downloadable: p.downloadable,
            regular_price: p.regularPrice === null ? null : Number(p.regularPrice),
            sale_price: p.salePrice === null ? null : Number(p.salePrice),
            effective_price: price.effectivePrice === null ? null : Number(price.effectivePrice),
            on_sale: price.onSale,
            deal: dealPayload(price.deal),
            sale_starts_at: p.saleStartsAt?.toISO() ?? null,
            sale_ends_at: p.saleEndsAt?.toISO() ?? null,
            tax_status: p.taxStatus,
            sold_individually: p.soldIndividually,
            reviews_allowed: p.reviewsAllowed,
            menu_order: p.menuOrder,
            name: translation?.name ?? null,
            slug: translation?.slug ?? null,
            locale: translation?.locale ?? this.locale,
            featured_image_url: pickVariantUrl(firstImage?.media, "thumbnail"),
            featured_image: sourceImage(firstImage?.media),
            stock_status: productStockStatus(p),
            is_sample: sampleFlag(p),
            ...this.reviewSummary(),
        };
    }

    /**
     * The admin's summary row (`GET /admin/products?view=summary`): what a picker, the command palette
     * or a collection editor shows. Names, slugs and the thumbnail come from `productSummaries`
     * (`$extras.summary`), so no relation is preloaded. Prices are the stored ones, without deals.
     */
    forAdminSummary() {
        const p = this.resource;
        const summary = p.$extras.summary as ProductSummary | null | undefined;
        const translations = summary?.translations ?? [];
        const translation =
            translations.find((t) => t.locale === this.locale) ?? translations.find((t) => t.locale === "fa") ?? translations[0];
        return {
            id: Number(p.id),
            sku: p.sku,
            status: p.status,
            name: translation?.name ?? null,
            slug: translation?.slug ?? null,
            locale: translation?.locale ?? this.locale,
            translations,
            featured_image_url: summary?.image_url ?? null,
            regular_price: p.regularPrice === null ? null : Number(p.regularPrice),
            sale_price: p.salePrice === null ? null : Number(p.salePrice),
            stock_status: productStockStatus(p),
            is_sample: sampleFlag(p),
        };
    }

    /** Approved-review count and average rating, denormalized on the product row (kept by a trigger). */
    private reviewSummary() {
        const p = this.resource as Product & { reviewCount?: number | null; ratingAverage?: number | string | null };
        const count = Number(p.reviewCount ?? 0);
        const average = p.ratingAverage === null || p.ratingAverage === undefined ? null : Number(p.ratingAverage);
        return { review_count: count, rating_average: count > 0 && average !== null ? Math.round(average * 100) / 100 : null };
    }

    forDetail() {
        const p = this.resource;
        const translation = pickTranslation(p.translations, this.locale);
        const base = this.toObject();

        const images = (p.images ?? [])
            .slice()
            .sort((a, b) => a.position - b.position)
            .map((img) => ({
                id: Number(img.id),
                media_id: Number(img.mediaId),
                position: img.position,
                url: img.media?.url ?? null,
                alt: img.media?.alt ?? null,
                variants: readMediaVariants(img.media),
            }));

        const variations = (p.variations ?? []).map((v) => {
            const variationPrice = resolvePrice(
                {
                    regularPrice: p.regularPrice,
                    salePrice: p.salePrice,
                    saleStartsAt: p.saleStartsAt,
                    saleEndsAt: p.saleEndsAt,
                    deals: p.deals,
                },
                v,
            );
            return {
                id: Number(v.id),
                sku: v.sku,
                gtin: (v as unknown as { gtin?: string | null }).gtin ?? null,
                regular_price: v.regularPrice === null ? null : Number(v.regularPrice),
                sale_price: v.salePrice === null ? null : Number(v.salePrice),
                effective_price: variationPrice.effectivePrice === null ? null : Number(variationPrice.effectivePrice),
                on_sale: variationPrice.onSale,
                deal: dealPayload(variationPrice.deal),
                manage_stock_mode: v.manageStockMode,
                status: v.status,
                stock_status:
                    p.inventoryItems === undefined
                        ? null
                        : summarizeStockStatus(p.inventoryItems.filter((item) => Number(item.variationId) === Number(v.id))),
                low_stock_remaining: lowStockRemaining(
                    p.inventoryItems?.filter((item) => Number(item.variationId) === Number(v.id)),
                ),
                attribute_pins: (v.attributePins ?? []).map((pin) => ({
                    attribute_id: Number(pin.attributeId),
                    term_id: Number(pin.termId),
                })),
            };
        });

        const attributeLinks = (p.attributeLinks ?? [])
            .slice()
            .sort((a, b) => a.position - b.position)
            .map((link) => ({
                id: Number(link.id),
                attribute_id: Number(link.attributeId),
                position: link.position,
                visible: link.visible,
                used_for_variation: link.usedForVariation,
                display_type: link.displayType ?? "dropdown",
                term_ids: (link.terms ?? []).map((t) => Number(t.id)),
            }));

        const customAttributes = (
            (
                p as unknown as {
                    customAttributes?: {
                        id: bigint | number;
                        position: number;
                        name: string;
                        values: unknown;
                        visible: boolean;
                        groupName?: string | null;
                    }[];
                }
            ).customAttributes ?? []
        )
            .slice()
            .sort((a, b) => a.position - b.position)
            .map((row) => ({
                id: Number(row.id),
                position: row.position,
                name: row.name,
                values: Array.isArray(row.values) ? (row.values as string[]) : [],
                visible: Boolean(row.visible),
                group_name: row.groupName ?? null,
            }));

        const categories = (p.categories ?? []).map((c) => ({
            id: Number(c.id),
            name: pickTranslation(c.translations, this.locale)?.name ?? null,
            slug: pickTranslation(c.translations, this.locale)?.slug ?? null,
        }));
        const tags = (p.tags ?? []).map((t) => ({
            id: Number(t.id),
            name: pickTranslation(t.translations, this.locale)?.name ?? null,
            slug: pickTranslation(t.translations, this.locale)?.slug ?? null,
        }));
        const brands = (p.brands ?? []).map((b) => ({
            id: Number(b.id),
            name: pickTranslation(b.translations, this.locale)?.name ?? null,
            slug: pickTranslation(b.translations, this.locale)?.slug ?? null,
        }));

        const relatedIds = [
            ...((p as unknown as { crossSells?: Product[] }).crossSells ?? []),
            ...((p as unknown as { upsells?: Product[] }).upsells ?? []),
        ]
            .slice()
            .sort((a, b) => Number(a.$extras.pivot_position ?? 0) - Number(b.$extras.pivot_position ?? 0))
            .map((row) => Number(row.id))
            .filter((id, index, all) => all.indexOf(id) === index);

        return {
            ...base,
            description: translation?.description ?? null,
            purchase_note: translation?.purchaseNote ?? null,
            key_features: stringList(translation?.keyFeatures),
            warranty: translation?.warranty ?? null,
            related_product_ids: relatedIds,
            images,
            variations,
            attribute_links: attributeLinks,
            custom_attributes: customAttributes,
            categories,
            tags,
            brands,
            low_stock_remaining:
                p.type === "variable"
                    ? null
                    : lowStockRemaining(
                          p.inventoryItems?.filter((item) => item.variationId === null || item.variationId === undefined),
                      ),
        };
    }

    forAdmin() {
        const p = this.resource;
        const detail = this.forDetail();
        const upsellIds = ((p as unknown as { upsells?: Product[] }).upsells ?? [])
            .slice()
            .sort((a, b) => Number(a.$extras.pivot_position ?? 0) - Number(b.$extras.pivot_position ?? 0))
            .map((row) => Number(row.id));
        const crossSellIds = ((p as unknown as { crossSells?: Product[] }).crossSells ?? [])
            .slice()
            .sort((a, b) => Number(a.$extras.pivot_position ?? 0) - Number(b.$extras.pivot_position ?? 0))
            .map((row) => Number(row.id));
        const groupedMemberIds = ((p as unknown as { groupedMembers?: Product[] }).groupedMembers ?? [])
            .slice()
            .sort((a, b) => Number(a.$extras.pivot_position ?? 0) - Number(b.$extras.pivot_position ?? 0))
            .map((row) => Number(row.id));
        const downloads = (p.downloads ?? [])
            .slice()
            .sort((a, b) => a.position - b.position)
            .map((row) => ({
                id: Number(row.id),
                media_id: Number(row.mediaId),
                file_label: row.fileLabel,
                download_limit: row.downloadLimit,
                download_expiry_days: row.downloadExpiryDays,
                position: row.position,
                url: row.media?.url ?? null,
            }));
        return {
            ...detail,
            inventory: this.buildInventoryAggregate(p.inventoryItems ?? []),
            global_unique_id: p.globalUniqueId,
            attributes: p.attributes ?? {},
            pos_available: (p as unknown as { posAvailable?: boolean }).posAvailable ?? true,
            default_variation_id:
                (p as unknown as { defaultVariationId?: number | null }).defaultVariationId === null ||
                (p as unknown as { defaultVariationId?: number | null }).defaultVariationId === undefined
                    ? null
                    : Number((p as unknown as { defaultVariationId: number }).defaultVariationId),
            upsell_ids: upsellIds,
            cross_sell_ids: crossSellIds,
            grouped_member_ids: groupedMemberIds,
            downloads,
            translations: (p.translations ?? []).map((t) => ({
                locale: t.locale,
                name: t.name,
                slug: t.slug,
                description: t.description,
                short_description: t.shortDescription,
                purchase_note: t.purchaseNote,
                external_button_text: t.externalButtonText,
                key_features: stringList(t.keyFeatures),
                warranty: t.warranty ?? null,
            })),
            created_at: p.createdAt?.toISO(),
            updated_at: p.updatedAt?.toISO(),
            deleted_at: p.deletedAt?.toISO() ?? null,
        };
    }

    /**
     * Rolls up inventory across both product-level rows and variation-level rows. The list cell
     * needs the *operator-meaningful* total — for a variable product that's the sum across every
     * variation's stock; for a simple product it's the per-product row. The `locations` slot
     * still surfaces only the product-level rows so the per-warehouse editor (Prompt 2) doesn't
     * accidentally try to edit a variation row as if it were a warehouse.
     *
     * `low_stock` resolves the threshold in priority order:
     *   1. `inventory_items.low_stock_threshold` (per-row override)
     *   2. `this.options.defaultLowStockThreshold` (global `inventory.low_stock_threshold` setting)
     *   3. `FALLBACK_LOW_STOCK_THRESHOLD` (hard-coded baseline)
     */
    private buildInventoryAggregate(items: InventoryItem[]) {
        const productLevel = items.filter((i) => i.variationId === null || i.variationId === undefined);
        const total = items.reduce((sum, i) => sum + Number(i.stockQuantity ?? 0), 0);
        const defaultThreshold = this.options.defaultLowStockThreshold ?? FALLBACK_LOW_STOCK_THRESHOLD;
        const locations = productLevel.map((i) => ({
            id: Number(i.id),
            location_id: i.locationId === null || i.locationId === undefined ? null : Number(i.locationId),
            stock_quantity: Number(i.stockQuantity ?? 0),
            manage_stock: !!i.manageStock,
            low_stock_threshold: i.lowStockThreshold ?? null,
            backorders: i.backorders ?? "no",
            stock_status: i.stockStatus ?? "instock",
        }));
        const lowStockHit = items.some((i) => isLowStockRow(i, defaultThreshold));
        return {
            total,
            low_stock: lowStockHit,
            default_low_stock_threshold: defaultThreshold,
            locations,
        };
    }
}

export type { StorefrontStockStatus };

/**
 * Collapse inventory rows into one purchasable state (`summarizeStockStatuses`, the product-level
 * rule). `null` when the relation was not loaded (the caller did not ask). No rows means unmanaged
 * stock and always purchasable.
 */
export function summarizeStockStatus(items: InventoryItem[] | undefined): StorefrontStockStatus | null {
    if (items === undefined) return null;
    return toStorefrontStockStatus(summarizeStockStatuses(items.map((item) => item.stockStatus)));
}

/**
 * A product's availability: the database-maintained `products.stock_status` (the column every list
 * filter, facet count and search document reads), so a card's badge always agrees with the filter
 * that listed it. Falls back to the loaded rows when a query selected a narrower column set.
 */
export function productStockStatus(p: Product): StorefrontStockStatus | null {
    const stamped = (p as Product & { stockStatus?: string | null }).stockStatus;
    return isStockStatus(stamped) ? toStorefrontStockStatus(stamped) : summarizeStockStatus(p.inventoryItems);
}
