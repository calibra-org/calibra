import { type ContentLocale, DEFAULT_MAIN_LOCALE } from "#/components/localized/content-locale";
import type { InventoryEdit } from "#/lib/queries/product-stock";

import { formValuesToPayload, type ProductDetailFormValues, type StockDraft, type VersionDraft } from "./schema";

/**
 * The product page's one save (`docs/detail-pages.md` §2.4), as pure functions plus a sequencer over
 * an injected API so the order and the stop-on-failure rule are unit-tested without a network:
 *
 * 1. `PATCH products/:id` (`If-Match`), changed fields only; `POST products` on `/new`.
 * 2. `POST products/:id/variations/batch`: create the «جدید» rows, update the edited ones, delete the
 *    removed ones.
 * 3. `PATCH products/:id/inventory`: every changed stock row, the product's own and each version's.
 *
 * A type change away from «چند نسخه» archives the saved versions first, while the product is still
 * variable (the batch endpoint refuses a non-variable parent), then patches the product.
 */

/** The wire keys `formValuesToPayload` writes; the product PATCH sends the ones whose value changed. */
type ProductPayload = Record<string, unknown>;

/** Stable JSON for comparing two payload values (key order of plain objects normalised). */
function stable(value: unknown): string {
    return JSON.stringify(value, (_key, inner: unknown) => {
        if (inner === null || typeof inner !== "object" || Array.isArray(inner)) return inner;
        return Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
    });
}

/** The product PATCH body: only the payload keys whose value differs from the saved product. */
export function productPatchBody(
    values: ProductDetailFormValues,
    saved: ProductDetailFormValues,
    locale: ContentLocale = DEFAULT_MAIN_LOCALE,
): ProductPayload {
    const next = formValuesToPayload(values, locale);
    const previous = formValuesToPayload(saved, locale);
    const body: ProductPayload = {};
    for (const [key, value] of Object.entries(next)) {
        if (stable(value) !== stable(previous[key])) body[key] = value;
    }
    return body;
}

/** A version's editable fields on the wire (`variations/batch` create / update rows). */
function versionWire(version: VersionDraft): Record<string, unknown> {
    return {
        sku: version.sku === null || version.sku.trim().length === 0 ? null : version.sku.trim(),
        regular_price: version.regularPriceMinor,
        sale_price: version.salePriceMinor,
        sale_starts_at: version.saleStartsAt,
        sale_ends_at: version.saleEndsAt,
        status: version.status,
        image_media_id: version.imageMediaId,
        weight_grams: version.weightGrams,
        length_mm: version.lengthMm,
        width_mm: version.widthMm,
        height_mm: version.heightMm,
    };
}

export interface VersionsBatch {
    create: Record<string, unknown>[];
    /** The form key of each `create` row, in the same order (the API answers with ids in that order). */
    createKeys: string[];
    update: Record<string, unknown>[];
    delete: number[];
}

/** What `variations/batch` must do to turn the saved versions into the form's versions. */
export function versionsBatchBody(values: ProductDetailFormValues, saved: ProductDetailFormValues): VersionsBatch {
    const batch: VersionsBatch = { create: [], createKeys: [], update: [], delete: [] };
    const savedById = new Map(saved.versions.filter((v) => v.id !== null).map((v) => [v.id as number, v]));
    const keptIds = new Set<number>();
    values.versions.forEach((version, index) => {
        if (version.id === null) {
            batch.create.push({
                ...versionWire(version),
                menu_order: index,
                attribute_pins: version.pins.map((pin) => ({ attribute_id: pin.attributeId, term_id: pin.termId })),
            });
            batch.createKeys.push(version.key);
            return;
        }
        keptIds.add(version.id);
        const before = savedById.get(version.id);
        const next = versionWire(version);
        const previous = before === undefined ? {} : versionWire(before);
        const changed: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(next)) {
            if (stable(value) !== stable(previous[key])) changed[key] = value;
        }
        if (Object.keys(changed).length > 0) batch.update.push({ id: version.id, ...changed });
    });
    for (const id of savedById.keys()) if (!keptIds.has(id)) batch.delete.push(id);
    return batch;
}

/** True when the batch has nothing to send. */
export function isEmptyBatch(batch: VersionsBatch): boolean {
    return batch.create.length === 0 && batch.update.length === 0 && batch.delete.length === 0;
}

/**
 * One inventory edit for a stock row, or `null` when nothing changed. A missing server row is sent
 * whole (the API creates it). A tracked row never sends `stock_status` (the API derives it from the
 * quantity and refuses a mismatch); an untracked one never sends a quantity.
 */
export function stockEdit(variationId: number | null, next: StockDraft, previous: StockDraft | undefined): InventoryEdit | null {
    const before = previous?.persisted === true ? previous : undefined;
    const edit: InventoryEdit = { variation_id: variationId };
    if (before === undefined || before.manageStock !== next.manageStock) edit.manage_stock = next.manageStock;
    if (before === undefined || before.backorders !== next.backorders) edit.backorders = next.backorders;
    if (before === undefined || before.lowStockThreshold !== next.lowStockThreshold)
        edit.low_stock_threshold = next.lowStockThreshold;
    if (next.manageStock) {
        if (before === undefined || before.quantity !== next.quantity || !before.manageStock) edit.stock_quantity = next.quantity;
    } else if (before === undefined || before.stockStatus !== next.stockStatus || before.manageStock) {
        edit.stock_status = next.stockStatus;
    }
    return Object.keys(edit).length > 1 ? edit : null;
}

/**
 * Every inventory edit the save sends. `createdIds` maps the form key of a version created in step 2
 * to its new id. A simple product sends its own row; a variable one sends each version's.
 */
export function inventoryEdits(
    values: ProductDetailFormValues,
    saved: ProductDetailFormValues | null,
    createdIds: ReadonlyMap<string, number> = new Map(),
): InventoryEdit[] {
    if (values.type === "simple") {
        const edit = stockEdit(null, values.stock, saved?.stock);
        return edit === null ? [] : [edit];
    }
    if (values.type !== "variable") return [];
    const savedById = new Map((saved?.versions ?? []).filter((v) => v.id !== null).map((v) => [v.id as number, v]));
    const edits: InventoryEdit[] = [];
    for (const version of values.versions) {
        const id = version.id ?? createdIds.get(version.key);
        if (id === undefined) continue;
        const edit = stockEdit(id, version.stock, version.id === null ? undefined : savedById.get(version.id)?.stock);
        if (edit !== null) edits.push(edit);
    }
    return edits;
}

/** The network the save talks to; `useProductSaveApi` binds it to the admin proxy. */
export interface ProductSaveApi {
    createProduct: (body: ProductPayload) => Promise<number>;
    updateProduct: (id: number, body: ProductPayload, ifMatch: string | undefined) => Promise<void>;
    batchVariations: (id: number, body: Omit<VersionsBatch, "createKeys">) => Promise<{ created: number[] }>;
    updateInventory: (id: number, items: InventoryEdit[]) => Promise<void>;
}

/** Which part of the save failed: the product, its versions, or the stock. */
export type ProductSaveStep = "product" | "versions" | "inventory";

/** A failed save: the step that failed, the product id when the product itself was saved, the cause. */
export class ProductSaveError extends Error {
    readonly step: ProductSaveStep;
    readonly productId: number | null;
    override readonly cause: unknown;

    constructor(step: ProductSaveStep, productId: number | null, cause: unknown) {
        super(`product save failed at ${step}`);
        this.step = step;
        this.productId = productId;
        this.cause = cause;
    }
}

export interface ProductSaveInput {
    values: ProductDetailFormValues;
    /** The server's copy as form values (the diff baseline); `null` on `/new`. */
    saved: ProductDetailFormValues | null;
    productId: number | null;
    /** The loaded product's `updated_at`, sent as `If-Match` on the product PATCH. */
    ifMatch?: string;
    api: ProductSaveApi;
    /** The language the content fields are in (the editing language); only its translation is sent. */
    locale?: ContentLocale;
}

export interface ProductSaveResult {
    productId: number;
    created: boolean;
    /** Which requests ran, in order (for the toast and the tests). */
    steps: ProductSaveStep[];
}

/**
 * Runs the save in order and stops at the first failure ({@link ProductSaveError}); the parts that
 * succeeded are committed and the page re-seeds from the server. Nothing is sent for a part that did
 * not change.
 */
export async function runProductSave({
    values,
    saved,
    productId,
    ifMatch,
    api,
    locale = DEFAULT_MAIN_LOCALE,
}: ProductSaveInput): Promise<ProductSaveResult> {
    const steps: ProductSaveStep[] = [];
    let id = productId;
    const baseline = saved;

    const leavesVariable = baseline !== null && baseline.type === "variable" && values.type !== "variable" && id !== null;
    if (leavesVariable) {
        const archive = baseline.versions
            .filter((v) => v.id !== null && v.status !== "archived")
            .map((v) => ({ id: v.id as number, status: "archived" }));
        if (archive.length > 0) {
            try {
                await api.batchVariations(id as number, { create: [], update: archive, delete: [] });
                steps.push("versions");
            } catch (error) {
                throw new ProductSaveError("versions", id, error);
            }
        }
    }

    const created = id === null;
    try {
        if (id === null) {
            id = await api.createProduct(formValuesToPayload(values, locale));
            steps.push("product");
        } else if (baseline !== null) {
            const body = productPatchBody(values, baseline, locale);
            if (Object.keys(body).length > 0) {
                await api.updateProduct(id, body, ifMatch);
                steps.push("product");
            }
        }
    } catch (error) {
        throw new ProductSaveError("product", created ? null : id, error);
    }
    const productIdNow = id as number;

    const createdIds = new Map<string, number>();
    if (values.type === "variable") {
        const emptyBaseline: ProductDetailFormValues = { ...values, versions: [] };
        const batch = versionsBatchBody(values, baseline !== null && baseline.type === "variable" ? baseline : emptyBaseline);
        if (!isEmptyBatch(batch)) {
            try {
                const { createKeys, ...body } = batch;
                const result = await api.batchVariations(productIdNow, body);
                createKeys.forEach((key, index) => {
                    const newId = result.created[index];
                    if (newId !== undefined) createdIds.set(key, newId);
                });
                steps.push("versions");
            } catch (error) {
                throw new ProductSaveError("versions", productIdNow, error);
            }
        }
    }

    const items = inventoryEdits(values, baseline, createdIds);
    if (items.length > 0) {
        try {
            await api.updateInventory(productIdNow, items);
            steps.push("inventory");
        } catch (error) {
            throw new ProductSaveError("inventory", productIdNow, error);
        }
    }

    return { productId: productIdNow, created, steps };
}

/** API field paths that land on a visible product field. */
const API_FIELD_TO_FORM: Record<string, string> = {
    "translations.0.name": "name",
    "translations.0.slug": "slug",
    "translations.0.short_description": "shortDescription",
    name: "name",
    slug: "slug",
    sku: "sku",
    gtin: "gtin",
    regular_price: "regularPriceMinor",
    sale_price: "salePriceMinor",
    external_url: "externalUrl",
    weight_grams: "weightGrams",
    length_mm: "lengthMm",
    width_mm: "widthMm",
    height_mm: "heightMm",
};

/** What the page shows after a rejected save. */
export interface SaveFailure {
    /** HTTP status, `undefined` for a network failure. */
    status: number | undefined;
    /** Messages for visible fields, keyed by form path. */
    fieldErrors: Record<string, string>;
    /** The API's own localized reason for anything else (never a 5xx body). */
    message: string | null;
    /** On a 409 / 412: the newer copy's `updated_at`, for the conflict dialog. */
    conflictUpdatedAt: string | null;
}

/** Reads the API's `{ errors: [{ field, message }] }` / `{ message }` envelopes off a failed request. */
export function parseSaveFailure(error: unknown): SaveFailure {
    const cause = error instanceof ProductSaveError ? error.cause : error;
    const status = typeof (cause as { status?: unknown })?.status === "number" ? (cause as { status: number }).status : undefined;
    const failure: SaveFailure = { status, fieldErrors: {}, message: null, conflictUpdatedAt: null };
    if (status === undefined || status >= 500) return failure;
    const body = (cause as { body?: unknown }).body as
        | { errors?: { field?: unknown; message?: unknown }[]; message?: unknown; data?: { updated_at?: unknown } }
        | undefined;
    if (status === 409 || status === 412) {
        failure.conflictUpdatedAt = typeof body?.data?.updated_at === "string" ? body.data.updated_at : null;
        return failure;
    }
    const others: string[] = [];
    for (const entry of Array.isArray(body?.errors) ? body.errors : []) {
        const message = typeof entry.message === "string" ? entry.message : null;
        if (message === null) continue;
        const field = typeof entry.field === "string" ? API_FIELD_TO_FORM[entry.field] : undefined;
        if (field !== undefined && failure.fieldErrors[field] === undefined) failure.fieldErrors[field] = message;
        else others.push(message);
    }
    if (others.length > 0) failure.message = others[0] ?? null;
    else if (typeof body?.message === "string" && Object.keys(failure.fieldErrors).length === 0) failure.message = body.message;
    return failure;
}
