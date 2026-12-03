import type { Locale } from "@raayti/shared/i18n";
import * as z from "zod";

import type { ContentLocale } from "#/components/localized/content-locale";
import type { QuickEditPayload } from "#/lib/products/mutations";
import { type QuickEditStockFields, quickEditStockEdit } from "#/lib/products/quick-edit-stock";
import type { AdminProduct, ProductTranslation, ProductType } from "#/lib/types";
import { type StockDraft, stockSchema } from "#/views/products/detail/schema";

/**
 * The quick edit form (the products list's «ویرایش سریع» sheet). Field names match the product
 * page's form, so the shared record-page fields (`PriceFields`, `StockFields`, `IdentifierFields`,
 * `OrganisationFields`) bind to it unchanged, and zod messages are the product page's error keys
 * (`Products.record.errors.*`). Money is minor units (Rial), as everywhere in the admin.
 */
export const quickEditSchema = z
    .object({
        name: z.string().trim().min(1, { message: "name_required" }).max(200),
        slug: z.string().trim().min(1, { message: "slug_required" }).max(200),
        status: z.enum(["draft", "publish", "pending", "private"]),
        catalogVisibility: z.enum(["visible", "catalog", "search", "hidden"]),
        featured: z.boolean(),
        sku: z.string().max(120).nullable(),
        gtin: z.string().max(64).nullable(),
        regularPriceMinor: z.number().min(0).nullable(),
        salePriceMinor: z.number().min(0).nullable(),
        saleStartsAt: z.string().nullable(),
        saleEndsAt: z.string().nullable(),
        stock: stockSchema,
        categoryIds: z.array(z.number().int()),
        tagIds: z.array(z.number().int()),
        brandId: z.number().int().min(1).nullable(),
    })
    .superRefine((data, ctx) => {
        if (data.salePriceMinor !== null && data.regularPriceMinor !== null && data.salePriceMinor >= data.regularPriceMinor) {
            ctx.addIssue({ code: "custom", message: "sale_price_must_be_below_regular", path: ["salePriceMinor"] });
        }
    });

export type QuickEditValues = z.infer<typeof quickEditSchema>;

/** Field names in reading order, so an invalid submit focuses the first bad field on screen. */
export const QUICK_EDIT_FIELD_ORDER = ["name", "sku", "gtin", "slug", "regularPriceMinor", "salePriceMinor"] as const;

/** What quick edit can change for a product type, mirroring the product page (`docs/detail-pages.md` §2.2). */
export interface QuickEditScope {
    /** The product has its own price (simple, external). A variable product prices each version. */
    ownPrice: boolean;
    /** The product has its own stock row (simple). A variable product's stock lives on its versions. */
    ownStock: boolean;
}

export function quickEditScope(type: ProductType): QuickEditScope {
    return { ownPrice: type === "simple" || type === "external", ownStock: type === "simple" };
}

/** The product's stock row as the shared `StockFields` draft (an untracked row when it has none). */
function stockDraft(product: AdminProduct): StockDraft {
    const row = product.stockRow;
    return {
        manageStock: row?.manageStock ?? false,
        quantity: row?.stockQuantity ?? 0,
        lowStockThreshold: row?.lowStockThreshold ?? null,
        backorders: row?.backorders ?? "no",
        stockStatus: row?.stockStatus ?? product.stockStatus,
        persisted: row !== null,
    };
}

/** The row's own translation in `locale`, when the list carried its translations. */
function storedTranslation(product: AdminProduct, locale: ContentLocale): ProductTranslation | undefined {
    return product.translations?.find((row) => row.locale === locale);
}

/**
 * The form's starting values for one list row. The name and slug are the editing language's own
 * (`locale`), never the string the API resolved for the interface language.
 */
export function quickEditDefaults(product: AdminProduct, locale: ContentLocale): QuickEditValues {
    const stored = storedTranslation(product, locale);
    const resolved = product.translations === undefined ? product : null;
    return {
        name: stored?.name ?? resolved?.name[locale as Locale] ?? "",
        slug: stored?.slug ?? resolved?.slug[locale as Locale] ?? "",
        status: product.status,
        catalogVisibility: product.catalogVisibility,
        featured: product.featured,
        sku: product.sku.length > 0 ? product.sku : null,
        gtin: product.gtin !== null && product.gtin.length > 0 ? product.gtin : null,
        regularPriceMinor: product.regularPrice,
        salePriceMinor: product.salePrice,
        saleStartsAt: product.saleStartsAt,
        saleEndsAt: product.saleEndsAt,
        stock: stockDraft(product),
        categoryIds: [...product.categoryIds],
        tagIds: [...product.tagIds],
        brandId: product.brandId,
    };
}

function stockFields(draft: StockDraft): QuickEditStockFields {
    return {
        manageStock: draft.manageStock,
        stockQuantity: draft.manageStock ? draft.quantity : null,
        stockStatus: draft.stockStatus,
        lowStockThreshold: draft.lowStockThreshold,
        backorders: draft.backorders,
    };
}

/**
 * The submitted values as the quick-edit mutation's payload. A variable or grouped product never
 * sends its own price or stock: quick edit doesn't show them, so the row's values go back as they
 * were and the stock endpoint is not called.
 */
export function quickEditPayload(
    product: AdminProduct,
    locale: ContentLocale,
    defaults: QuickEditValues,
    values: QuickEditValues,
): QuickEditPayload {
    const scope = quickEditScope(product.type);
    const price = scope.ownPrice ? values : defaults;
    const stock = stockFields(values.stock);
    /** Clearing the sale price drops its window too, so no orphan dates are left behind. */
    const dropWindow = scope.ownPrice && values.salePriceMinor === null && defaults.salePriceMinor !== null;
    const name = values.name.trim();
    const slug = values.slug.trim();
    const textChanged = name !== defaults.name.trim() || slug !== defaults.slug.trim();
    const stored = storedTranslation(product, locale);
    return {
        translation: textChanged
            ? {
                  locale,
                  name,
                  slug,
                  description: stored?.description ?? null,
                  short_description:
                      stored?.short_description ??
                      (product.translations === undefined ? product.shortDescription[locale as Locale] || null : null),
                  purchase_note: stored?.purchase_note ?? null,
                  external_button_text: stored?.external_button_text ?? null,
              }
            : null,
        status: values.status,
        catalogVisibility: values.catalogVisibility,
        sku: (values.sku ?? "").trim(),
        gtin: values.gtin === null || values.gtin.trim() === "" ? null : values.gtin.trim(),
        regularPrice: price.regularPriceMinor ?? 0,
        salePrice: price.salePriceMinor,
        saleStartsAt: dropWindow ? null : price.saleStartsAt,
        saleEndsAt: dropWindow ? null : price.saleEndsAt,
        manageStock: stock.manageStock,
        stockQuantity: stock.stockQuantity,
        stockStatus: stock.stockStatus,
        lowStockThreshold: stock.lowStockThreshold,
        backorders: stock.backorders,
        featured: values.featured,
        categoryIds: values.categoryIds,
        tagIds: values.tagIds,
        brandId: values.brandId,
        stock: scope.ownStock ? quickEditStockEdit(stockFields(defaults.stock), stock) : null,
    };
}
