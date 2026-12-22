import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminProduct } from "#/lib/types";
import { labelOf, reasonOf } from "#/test/button-reason";
import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../../messages/fa.json";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

/** Base UI waits on running animations before it unmounts a popup; jsdom has none. */
Element.prototype.getAnimations ??= () => [];

const toasts = vi.hoisted(() => ({ add: vi.fn() }));
const apiMutate = vi.hoisted(() => vi.fn());
vi.mock("#/components/ui/toast", () => ({ toast: toasts }));
vi.mock("#/lib/queries/api-client", () => ({
    setActiveShop: () => undefined,
    getActiveShop: () => null,
    apiGet: async (path: string) => {
        if (path === "categories")
            return {
                data: [
                    { id: 22, name: "کنسول", slug: "console", parent_id: null },
                    { id: 23, name: "لوازم جانبی", slug: "accessories", parent_id: null },
                ],
            };
        if (path === "brands") return { data: [{ id: 7, name: "سونی", slug: "sony" }] };
        if (path === "tags") return { data: [{ id: 12, name: "پرفروش", slug: "best" }] };
        if (path === "settings/products") return { data: { group: "products", values: { low_stock_threshold_default: 4 } } };
        return { data: [] };
    },
    apiMutate: (...args: unknown[]) => apiMutate(...args),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, prefetch: _prefetch, ...props }: { children: ReactNode; href: string; prefetch?: boolean }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

/** The row the sheet loads by id (`useProductRow`): whatever the test rendered. */
let currentRow: AdminProduct | null = null;
vi.mock("#/lib/products/queries", async (importOriginal) => ({
    ...(await importOriginal<typeof import("#/lib/products/queries")>()),
    useProductRow: () => ({ data: currentRow, isError: false }),
}));

const { quickEditSheet } = await import("./quick-edit-sheet-definition");

function product(overrides: Partial<AdminProduct> = {}): AdminProduct {
    return {
        id: 1129,
        sku: "DK-13868030",
        gtin: null,
        type: "simple",
        status: "publish",
        catalogVisibility: "visible",
        name: { fa: "کنسول بازی سونی", en: "کنسول بازی سونی" },
        slug: { fa: "ps5-slim", en: "ps5-slim" },
        shortDescription: { fa: "کوتاه", en: "کوتاه" },
        regularPrice: 2_930_000_000,
        salePrice: null,
        saleStartsAt: null,
        saleEndsAt: null,
        stockQuantity: 35,
        stockStatus: "instock",
        manageStock: true,
        lowStock: false,
        stockRow: { manageStock: true, stockQuantity: 35, stockStatus: "instock", backorders: "no", lowStockThreshold: 3 },
        featured: false,
        isFavorite: false,
        categories: [{ id: 22, name: "کنسول", slug: "console" }],
        tags: [],
        brands: [{ id: 7, name: "سونی", slug: "sony" }],
        categoryIds: [22],
        brandId: 7,
        tagIds: [],
        imageUrl: null,
        galleryImageUrls: [],
        weightGrams: null,
        createdAt: "2026-11-29T14:44:59Z",
        updatedAt: "2026-12-02T10:00:00Z",
        deletedAt: null,
        ...overrides,
    } as AdminProduct;
}

let container: HTMLDivElement;
let root: Root;
/** The sheet is the `?sheets=products.quick-edit~<id>` layer: closing it removes the layer from the URL. */
const closed = () => !window.location.search.includes("products.quick-edit");

/**
 * Load the sheet's lazy content chunk once, before any test, under its own timeout. On a cold CI
 * runner transforming that chunk can outlast the 5s test timeout; when it happened inside the first
 * test, every later test overlapped its still-pending act() and timed out too.
 */
beforeAll(async () => {
    await import("./quick-edit-sheet");
}, 60_000);

beforeEach(() => {
    apiMutate.mockReset();
    apiMutate.mockResolvedValue({ data: {} });
    window.matchMedia = ((query: string) => ({
        matches: query.includes("min-width"),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    toasts.add.mockReset();
});

/** Lets the sheet portal in (it opens a frame after mount), queries resolve and the save settle. */
async function settle() {
    for (let i = 0; i < 8; i += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    }
}

/** Opens the sheet from its URL, with the row already in the cache (as when the list is on screen). */
async function render(row: AdminProduct) {
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY }, mutations: { retry: false } },
    });
    currentRow = row;
    window.history.replaceState(null, "", `/products?sheets=products.quick-edit~${row.id}`);
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <TestShop>
                    <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                        <NuqsAdapter>
                            <quickEditSheet.Host />
                        </NuqsAdapter>
                    </NextIntlClientProvider>
                </TestShop>
            </QueryClientProvider>,
        );
    });
    /** The content chunk loads lazily (with the cold-load spinner's minimum time). */
    for (let attempt = 0; attempt < 60 && document.getElementById("qe-name") === null; attempt += 1) await settle();
    await settle();
}

const sheet = () => document.querySelector('[data-slot="sheet-content"]') as HTMLElement;
const button = (name: string) =>
    [...document.querySelectorAll("button")].find((element) => labelOf(element) === name) as HTMLButtonElement | undefined;
const input = (id: string) => document.getElementById(id) as HTMLInputElement;

/** Type into a controlled input the way React sees it (the native setter, then an input event). */
async function type(element: HTMLInputElement, value: string) {
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
}

async function pressKey(key: string, init: KeyboardEventInit = {}) {
    await act(async () => {
        (document.activeElement ?? sheet()).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...init }));
    });
    await settle();
}

const patches = () => apiMutate.mock.calls.filter(([method]) => method === "PATCH");

describe("products quick edit sheet", () => {
    it("opens on the name, in four sections, with names (not ids) for the organisation pickers", async () => {
        await render(product());
        const titles = [...sheet().querySelectorAll("section > h3")].map((h) => h.textContent);
        expect(titles).toEqual(["اطلاعات پایه", "قیمت", "موجودی", "سازمان‌دهی"]);
        expect(document.activeElement?.id).toBe("qe-name");
        expect(sheet().textContent).toContain("کنسول");
        expect(sheet().textContent).toContain("سونی");
        expect(sheet().textContent).not.toMatch(/#22|#7\b/);
    });

    it("keeps «ذخیره» disabled until something changes, then counts the change", async () => {
        await render(product());
        expect(reasonOf(button("ذخیره"))).toBe(fa.Common.reasons.nothingChanged);
        await type(input("qe-name"), "کنسول بازی سونی اسلیم");
        expect(reasonOf(button("ذخیره"))).toBeNull();
        expect(sheet().textContent).toContain("۱ تغییر ذخیره‌نشده");
    });

    it("saves with ⌘S: one product PATCH with the edit, no stock request when stock is untouched, then closes", async () => {
        await render(product());
        await type(input("qe-name"), "کنسول اسلیم");
        await pressKey("s", { metaKey: true });

        expect(patches()).toHaveLength(1);
        const [, path, options] = patches()[0] as [string, string, { body: Record<string, unknown> }];
        expect(path).toBe("products/1129");
        expect(options.body).toMatchObject({
            status: "publish",
            sku: "DK-13868030",
            regular_price: 2_930_000_000,
            category_ids: [22],
            brand_ids: [7],
            translations: [{ locale: "fa", name: "کنسول اسلیم", slug: "ps5-slim", short_description: "کوتاه" }],
        });
        expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ data: { tone: "success" } }));
        expect(closed()).toBe(true);
    });

    it("saves organisation edits made through the taxonomy fields with the same payload keys", async () => {
        await render(product());
        const remove = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="حذف ${name}"]`);
        expect(remove("کنسول")).not.toBeNull();
        await act(async () => remove("کنسول")?.click());
        await act(async () => remove("سونی")?.click());
        await act(async () => button("افزودن برچسب")?.click());
        await settle();
        const search = document.querySelector<HTMLInputElement>('[data-slot="taxonomy-picker"] input');
        const paste = new Event("paste", { bubbles: true, cancelable: true });
        Object.assign(paste, { clipboardData: { getData: () => "پرفروش," } });
        await act(async () => {
            search?.dispatchEvent(paste);
        });
        await settle();
        await pressKey("Escape");
        await pressKey("s", { metaKey: true });

        expect(patches()).toHaveLength(1);
        const [, , options] = patches()[0] as [string, string, { body: Record<string, unknown> }];
        expect(options.body).toMatchObject({ category_ids: [], brand_ids: [], tag_ids: [12] });
    });

    it("sends a quantity change through the inventory endpoint with ⌘Enter", async () => {
        await render(product());
        await type(input("qe-stock-quantity"), "40");
        await pressKey("Enter", { ctrlKey: true });

        const calls = apiMutate.mock.calls.map(([method, path]) => `${method} ${path}`);
        expect(calls).toEqual(["PATCH products/1129", "PATCH products/1129/inventory"]);
        const inventory = apiMutate.mock.calls[1]?.[2] as { body: { items: unknown[] } };
        expect(inventory.body.items).toEqual([{ variation_id: null, stock_quantity: 40 }]);
    });

    it("rejects a sale price at or above the price on the field, without a request", async () => {
        await render(product());
        await type(input("product-sale"), "300000000");
        await pressKey("s", { ctrlKey: true });
        expect(patches()).toHaveLength(0);
        expect(sheet().textContent).toContain("قیمت حراج باید کمتر از قیمت اصلی باشد");
        expect(closed()).toBe(false);
    });

    it("stays open with the API's reason when the save fails", async () => {
        apiMutate.mockRejectedValueOnce(
            Object.assign(new Error("422"), { status: 422, body: { errors: [{ field: "sku", message: "این SKU تکراری است" }] } }),
        );
        await render(product());
        await type(input("qe-sku"), "DK-1");
        await pressKey("s", { metaKey: true });

        expect(closed()).toBe(false);
        expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ data: { tone: "error" } }));
        expect(sheet().textContent).toContain("این SKU تکراری است");
        expect(reasonOf(button("ذخیره"))).toBeNull();
    });

    it("shows a variable product's versions instead of a fake price or quantity, and never sends its stock", async () => {
        await render(product({ type: "variable", stockRow: null, salePrice: 1_575_000_000 }));
        expect(input("product-regular")).toBeNull();
        expect(input("qe-stock-quantity")).toBeNull();
        expect(sheet().textContent).toContain("مدیریت نسخه‌ها");
        expect(sheet().querySelector('a[href="/products/1129"]')).not.toBeNull();

        await type(input("qe-name"), "دسته بازی");
        await pressKey("s", { metaKey: true });
        const calls = apiMutate.mock.calls.map(([method, path]) => `${method} ${path}`);
        expect(calls).toEqual(["PATCH products/1129"]);
        const [, , options] = apiMutate.mock.calls[0] as [string, string, { body: Record<string, unknown> }];
        const body = options.body;
        expect(body).toMatchObject({ regular_price: 2_930_000_000, sale_price: 1_575_000_000 });
    });

    it("hides quantity, threshold and backorders while stock isn't tracked", async () => {
        await render(
            product({
                stockRow: {
                    manageStock: false,
                    stockQuantity: 0,
                    stockStatus: "instock",
                    backorders: "no",
                    lowStockThreshold: null,
                },
            }),
        );
        expect(input("qe-stock-quantity")).toBeNull();
        expect(document.getElementById("qe-stock-status")).not.toBeNull();
    });

    it("asks before Esc drops changes, while «انصراف» drops them without asking", async () => {
        await render(product());
        await type(input("qe-name"), "نام تازه");
        await pressKey("Escape");
        expect(document.body.textContent).toContain("تغییرات ذخیره نشده‌اند");
        expect(closed()).toBe(false);
        await act(async () => button("ماندن")?.click());
        await settle();

        await act(async () => button("انصراف")?.click());
        await settle();
        expect(closed()).toBe(true);
        expect(patches()).toHaveLength(0);
    });
});
