import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toAdminProductDetail } from "#/lib/adapters/product-detail";
import type { VariationView } from "#/lib/products/queries";
import type { AdminInventoryItem } from "#/lib/queries/product-stock";
import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

import { ProductDetail } from "./product-detail";

const toasts = vi.hoisted(() => ({ add: vi.fn() }));
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));

vi.mock("#/components/ui/toast", () => ({ toast: toasts }));
vi.mock("#/lib/i18n/navigation", () => ({
    useRouter: () => router,
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));
vi.mock("#/components/ui/lazy-rich-text-editor", () => ({
    LazyRichTextEditor: ({ value }: { value: string }) => <div data-testid="rich-text">{value}</div>,
}));
vi.mock("#/components/media-picker", () => ({ MediaPicker: () => null }));
vi.mock("#/components/business/product-picker", () => ({ ProductPicker: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};
globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
        return [];
    }
} as unknown as typeof IntersectionObserver;

/**
 * The product record page (`docs/detail-pages.md` §2) against a fake admin proxy: versions read by
 * their term names, version edits are form state (no request until the header Save), and the header
 * doubles as the unsaved-changes bar.
 */
let container: HTMLDivElement;
let root: Root;
let requests: { method: string; url: URL; body: unknown }[];

const json = (data: unknown) =>
    new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });

beforeEach(() => {
    requests = [];
    document.cookie = "admin_csrf=test";
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string, init?: RequestInit) => {
            const url = new URL(input, "http://admin.test");
            const method = init?.method ?? "GET";
            requests.push({ method, url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) });
            const path = url.pathname.replace("/api/admin/aurora/", "");
            if (path === "attributes") return json({ data: [{ id: 6, name: "رنگ" }] });
            if (path === "attributes/6/terms")
                return json({
                    data: [
                        { id: 25, name: "مشکی", color_hex: "#000000" },
                        { id: 26, name: "سفید", color_hex: "#ffffff" },
                    ],
                    meta: { lastPage: 1 },
                });
            if (path.endsWith("/performance")) return json({ data: { days: 30, units: 3, revenue_minor: 750000000, orders: 2 } });
            if (path.endsWith("/alerts"))
                return json({ data: [], summary: { back_in_stock_waiting: 0, price_drop_waiting: 0, notified: 0 } });
            if (path.endsWith("variations/batch")) return json({ data: { created: [], updated: [981], deleted: [] } });
            if (path.endsWith("/inventory")) return json({ data: [] });
            if (path === "products/check-slug") return json({ data: { available: true } });
            return json({ data: [] });
        }),
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    toasts.add.mockReset();
});

const product = toAdminProductDetail({
    id: 873,
    type: "variable",
    sku: "DK-4580723",
    status: "publish",
    catalog_visibility: "visible",
    regular_price: 25000000,
    sale_price: null,
    effective_price: 25000000,
    on_sale: false,
    review_count: 20,
    rating_average: 4.65,
    translations: [{ locale: "fa", name: "گوشی آزمایشی", slug: "گوشی-آزمایشی", key_features: [] }],
    attribute_links: [
        {
            attribute_id: 6,
            position: 0,
            visible: true,
            used_for_variation: true,
            display_type: "color_swatch",
            term_ids: [25, 26],
        },
    ],
    inventory: { total: 47, low_stock: true, default_low_stock_threshold: 5, locations: [] },
    created_at: "2026-11-29T14:44:59Z",
    updated_at: "2026-12-02T10:00:00Z",
} as never);

const variation = (id: number, termId: number, price: number): VariationView => ({
    id,
    sku: `DK-${id}`,
    gtin: null,
    regularPriceMinor: price,
    salePriceMinor: null,
    saleStartsAt: null,
    saleEndsAt: null,
    weightGrams: null,
    lengthMm: null,
    widthMm: null,
    heightMm: null,
    imageMediaId: null,
    virtual: false,
    downloadable: false,
    manageStockMode: "own",
    menuOrder: 0,
    status: "active",
    pins: [{ attribute_id: 6, term_id: termId }],
    description: null,
});

const inventory: AdminInventoryItem[] = [
    {
        id: 1,
        variation_id: 981,
        stock_quantity: 45,
        manage_stock: true,
        backorders: "no",
        stock_status: "instock",
        low_stock_threshold: 3,
    },
    {
        id: 2,
        variation_id: 982,
        stock_quantity: 2,
        manage_stock: true,
        backorders: "no",
        stock_status: "instock",
        low_stock_threshold: 3,
    },
] as AdminInventoryItem[];

async function settle() {
    for (let i = 0; i < 6; i += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    }
}

async function renderPage() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <TestShop>
                    <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                        <NuqsTestingAdapter hasMemory>
                            <ProductDetail
                                product={product}
                                variations={[variation(981, 25, 25000000), variation(982, 26, 26000000)]}
                                inventory={inventory}
                                taxClassOptions={[]}
                                shippingClassOptions={[]}
                            />
                        </NuqsTestingAdapter>
                    </NextIntlClientProvider>
                </TestShop>
            </QueryClientProvider>,
        );
    });
    await settle();
}

const writes = () => requests.filter((request) => request.method !== "GET");
const button = (name: string) =>
    [...container.querySelectorAll("button")].find((element) => element.textContent?.trim() === name) as
        | HTMLButtonElement
        | undefined;

describe("product record page", () => {
    it("names each version by its terms, with its stock and a low-stock pill, never «نسخهٔ #981»", async () => {
        await renderPage();
        const rows = [...container.querySelectorAll('[data-slot="versions"] > li')];
        expect(rows).toHaveLength(2);
        expect(rows[0]?.textContent).toContain("مشکی");
        expect(rows[1]?.textContent).toContain("سفید");
        expect(rows[1]?.textContent).toContain("کم");
        expect(container.textContent).not.toMatch(/#98[12]/);
    });

    it("keeps version edits in the form: no request until Save, and the header counts the change", async () => {
        await renderPage();
        const checkbox = container.querySelector('[aria-label="انتخاب سفید"]') as HTMLElement;
        await act(async () => checkbox.click());
        await act(async () => button("غیرفعال")?.click());
        await settle();

        expect(writes()).toEqual([]);
        const rows = [...container.querySelectorAll('[data-slot="versions"] > li')];
        expect(rows[1]?.textContent).toContain("غیرفعال");
        expect(container.querySelector('[data-slot="record-header"]')?.textContent).toContain("تغییر ذخیره‌نشده");
        expect(button("انصراف")).toBeDefined();

        const save = button("ذخیره");
        expect(save?.disabled).toBe(false);
        await act(async () => save?.click());
        await settle();

        const sent = writes();
        expect(sent.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
            "POST /api/admin/aurora/products/873/variations/batch",
        ]);
        expect(sent[0]?.body).toEqual({ create: [], update: [{ id: 982, status: "inactive" }], delete: [] });
        expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ title: "ذخیره شد" }));
    });

    it("«انصراف» throws the edit away without a request", async () => {
        await renderPage();
        await act(async () => (container.querySelector('[aria-label="انتخاب مشکی"]') as HTMLElement).click());
        await act(async () => button("غیرفعال")?.click());
        await settle();
        await act(async () => button("انصراف")?.click());
        await settle();
        const rows = [...container.querySelectorAll('[data-slot="versions"] > li')];
        expect(rows[0]?.textContent).toContain("فعال");
        expect(rows[0]?.textContent).not.toContain("غیرفعال");
        expect(container.querySelector('[data-slot="record-header"]')?.textContent).not.toContain("تغییر ذخیره‌نشده");
        expect(writes()).toEqual([]);
    });
});
