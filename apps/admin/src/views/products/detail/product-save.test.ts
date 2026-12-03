import { describe, expect, it, vi } from "vitest";

import {
    inventoryEdits,
    type ProductSaveApi,
    ProductSaveError,
    parseSaveFailure,
    productPatchBody,
    runProductSave,
    stockEdit,
    versionsBatchBody,
} from "./product-save";
import { emptyProductDetailValues, emptyStock, type ProductDetailFormValues, type StockDraft, type VersionDraft } from "./schema";

const tracked = (quantity: number, extra: Partial<StockDraft> = {}): StockDraft => ({
    ...emptyStock(),
    manageStock: true,
    quantity,
    persisted: true,
    ...extra,
});

function version(id: number | null, overrides: Partial<VersionDraft> = {}): VersionDraft {
    return {
        key: id === null ? `new:6-${overrides.pins?.[0]?.termId ?? 1}` : `v:${id}`,
        id,
        pins: [{ attributeId: 6, termId: id ?? 1 }],
        sku: null,
        regularPriceMinor: 1_000_000,
        salePriceMinor: null,
        saleStartsAt: null,
        saleEndsAt: null,
        status: "active",
        imageMediaId: null,
        weightGrams: null,
        lengthMm: null,
        widthMm: null,
        heightMm: null,
        stock: tracked(5),
        ...overrides,
    };
}

function product(overrides: Partial<ProductDetailFormValues> = {}): ProductDetailFormValues {
    return { ...emptyProductDetailValues(), name: "گوشی", slug: "گوشی", ...overrides };
}

function fakeApi(overrides: Partial<ProductSaveApi> = {}) {
    const calls: string[] = [];
    const api: ProductSaveApi = {
        createProduct: vi.fn(async () => {
            calls.push("create");
            return 77;
        }),
        updateProduct: vi.fn(async () => {
            calls.push("patch");
        }),
        batchVariations: vi.fn(async (_id: number, body: { create: unknown[] }) => {
            calls.push("batch");
            return { created: body.create.map((_row: unknown, index: number) => 900 + index) };
        }),
        updateInventory: vi.fn(async () => {
            calls.push("inventory");
        }),
        ...overrides,
    };
    return { api, calls };
}

describe("productPatchBody", () => {
    it("sends only the payload keys that changed", () => {
        const saved = product({ regularPriceMinor: 100 });
        const body = productPatchBody({ ...saved, regularPriceMinor: 200, featured: true }, saved);
        expect(body).toEqual({ regular_price: 200, featured: true });
    });

    it("sends the whole translation when one content field changed", () => {
        const saved = product();
        const body = productPatchBody({ ...saved, warranty: "۱۸ ماه" }, saved);
        expect(Object.keys(body)).toEqual(["translations"]);
    });

    it("ignores stock and versions (they have their own requests)", () => {
        const saved = product();
        expect(productPatchBody({ ...saved, stock: tracked(9), versions: [version(1)] }, saved)).toEqual({});
    });
});

describe("versionsBatchBody", () => {
    it("creates new rows, updates changed fields only, deletes removed versions", () => {
        const saved = product({ type: "variable", versions: [version(1), version(2), version(3)] });
        const values = {
            ...saved,
            versions: [
                version(1, { regularPriceMinor: 2_000_000 }),
                version(3),
                version(null, { pins: [{ attributeId: 6, termId: 44 }] }),
            ],
        };
        const batch = versionsBatchBody(values, saved);
        expect(batch.update).toEqual([{ id: 1, regular_price: 2_000_000 }]);
        expect(batch.delete).toEqual([2]);
        expect(batch.create).toHaveLength(1);
        expect(batch.create[0]).toMatchObject({
            attribute_pins: [{ attribute_id: 6, term_id: 44 }],
            status: "active",
            menu_order: 2,
        });
        expect(batch.createKeys).toEqual(["new:6-44"]);
    });

    it("is empty when nothing about the versions changed (stock alone goes to inventory)", () => {
        const saved = product({ type: "variable", versions: [version(1)] });
        const batch = versionsBatchBody({ ...saved, versions: [version(1, { stock: tracked(99) })] }, saved);
        expect(batch).toEqual({ create: [], createKeys: [], update: [], delete: [] });
    });
});

describe("stockEdit", () => {
    it("sends a changed quantity for a tracked row, never its derived status", () => {
        expect(stockEdit(5, tracked(8), tracked(3))).toEqual({ variation_id: 5, stock_quantity: 8 });
    });

    it("sends the picked status for an untracked row, never a quantity", () => {
        const before = { ...emptyStock(), persisted: true };
        expect(stockEdit(null, { ...before, stockStatus: "outofstock" }, before)).toEqual({
            variation_id: null,
            stock_status: "outofstock",
        });
    });

    it("sends nothing when nothing changed", () => {
        expect(stockEdit(5, tracked(3), tracked(3))).toBeNull();
    });

    it("sends a missing server row whole", () => {
        expect(stockEdit(7, { ...tracked(4), persisted: false }, undefined)).toEqual({
            variation_id: 7,
            manage_stock: true,
            backorders: "no",
            low_stock_threshold: null,
            stock_quantity: 4,
        });
    });

    it("turning tracking on sends the quantity with it", () => {
        const before = { ...emptyStock(), persisted: true };
        expect(stockEdit(null, { ...before, manageStock: true, quantity: 12 }, before)).toEqual({
            variation_id: null,
            manage_stock: true,
            stock_quantity: 12,
        });
    });
});

describe("inventoryEdits", () => {
    it("maps a version created in this save to its new id", () => {
        const saved = product({ type: "variable", versions: [version(1)] });
        const fresh = version(null, { pins: [{ attributeId: 6, termId: 44 }], stock: { ...tracked(6), persisted: false } });
        const edits = inventoryEdits(
            { ...saved, versions: [version(1, { stock: tracked(2) }), fresh] },
            saved,
            new Map([[fresh.key, 901]]),
        );
        expect(edits).toEqual([
            { variation_id: 1, stock_quantity: 2 },
            { variation_id: 901, manage_stock: true, backorders: "no", low_stock_threshold: null, stock_quantity: 6 },
        ]);
    });
});

describe("runProductSave", () => {
    it("runs product, versions, then stock, and skips what did not change", async () => {
        const saved = product({ type: "variable", versions: [version(1)] });
        const values = {
            ...saved,
            name: "گوشی تازه",
            versions: [version(1, { regularPriceMinor: 5 }), version(null, { stock: tracked(3, { persisted: false }) })],
        };
        const { api, calls } = fakeApi();
        const result = await runProductSave({ values, saved, productId: 10, ifMatch: "t1", api });
        expect(calls).toEqual(["patch", "batch", "inventory"]);
        expect(api.updateProduct).toHaveBeenCalledWith(10, expect.objectContaining({ translations: expect.any(Array) }), "t1");
        expect(api.updateInventory).toHaveBeenCalledWith(10, [expect.objectContaining({ variation_id: 900, stock_quantity: 3 })]);
        expect(result).toEqual({ productId: 10, created: false, steps: ["product", "versions", "inventory"] });
    });

    it("sends nothing for a pristine form", async () => {
        const saved = product({ type: "simple", stock: tracked(3) });
        const { api, calls } = fakeApi();
        await runProductSave({ values: saved, saved, productId: 10, api });
        expect(calls).toEqual([]);
    });

    it("stops at the first failure and says which part failed", async () => {
        const saved = product({ type: "variable", versions: [version(1)] });
        const values = { ...saved, name: "x", versions: [version(1, { stock: tracked(1) })] };
        const failing = new Error("boom");
        const { api, calls } = fakeApi({
            updateProduct: vi.fn(async () => {
                calls.push("patch");
                throw failing;
            }),
        });
        const error = await runProductSave({ values, saved, productId: 10, api }).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ProductSaveError);
        expect((error as ProductSaveError).step).toBe("product");
        expect((error as ProductSaveError).cause).toBe(failing);
        expect(calls).toEqual(["patch"]);
    });

    it("creates a new product first, then gives it versions and stock in the same pass", async () => {
        const values = product({ type: "variable", versions: [version(null, { stock: tracked(4, { persisted: false }) })] });
        const { api, calls } = fakeApi();
        const result = await runProductSave({ values, saved: null, productId: null, api });
        expect(calls).toEqual(["create", "batch", "inventory"]);
        expect(api.batchVariations).toHaveBeenCalledWith(77, expect.objectContaining({ create: [expect.any(Object)] }));
        expect(result).toMatchObject({ productId: 77, created: true });
    });

    it("archives the versions before a variable product becomes simple (the batch needs a variable parent)", async () => {
        const saved = product({ type: "variable", versions: [version(1), version(2, { status: "archived" })] });
        const values = { ...saved, type: "simple" as const, versions: saved.versions };
        const { api, calls } = fakeApi();
        await runProductSave({ values, saved, productId: 10, api });
        expect(calls.slice(0, 2)).toEqual(["batch", "patch"]);
        expect(api.batchVariations).toHaveBeenCalledWith(10, { create: [], update: [{ id: 1, status: "archived" }], delete: [] });
    });
});

describe("parseSaveFailure", () => {
    const proxy = (status: number, body: unknown) => Object.assign(new Error("x"), { status, body });

    it("puts a 422's field messages on their fields and keeps the API's reason", () => {
        const failure = parseSaveFailure(
            new ProductSaveError(
                "product",
                1,
                proxy(422, {
                    errors: [
                        { field: "translations.0.slug", message: "این نامک تکراری است" },
                        { field: "x", message: "پیام" },
                    ],
                }),
            ),
        );
        expect(failure.fieldErrors).toEqual({ slug: "این نامک تکراری است" });
        expect(failure.message).toBe("پیام");
    });

    it("recognises a conflict", () => {
        expect(parseSaveFailure(proxy(409, { data: { updated_at: "2026-12-01T00:00:00Z" } })).conflictUpdatedAt).toBe(
            "2026-12-01T00:00:00Z",
        );
    });

    it("never shows a 5xx body", () => {
        expect(parseSaveFailure(proxy(500, { message: "SQL" })).message).toBeNull();
    });
});
