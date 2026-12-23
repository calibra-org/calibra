import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reasonOf } from "#/test/button-reason";
import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

/** React only flushes `act` batches synchronously when this flag is set. */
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

const api = vi.hoisted(() => ({ get: vi.fn(), mutate: vi.fn() }));
vi.mock("#/lib/queries/api-client", () => ({
    setActiveShop: () => undefined,
    getActiveShop: () => null,
    apiGet: (...args: unknown[]) => api.get(...args),
    apiMutate: (...args: unknown[]) => api.mutate(...args),
    proxyErrorMessage: () => undefined,
    proxyErrorStatus: () => undefined,
    adminProxyUrl: (path: string) => `/api/admin/${path}`,
}));
const toasts = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock("#/components/ui/toast", () => ({ toast: toasts }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/orders/1",
}));

const { OrdersDetail } = await import("./orders-detail");

interface Fixture {
    status: string;
    payment_status: string;
    method: string;
    shipped?: boolean;
    refunded?: number;
    locked?: boolean;
    sample?: boolean;
}

/** A raw `GET orders/:id` payload in the shape the admin API answers. */
function orderPayload(fixture: Fixture) {
    return {
        id: 1,
        order_number: 1240,
        order_key: "k",
        status: fixture.status,
        payment_status: fixture.payment_status,
        refunded_total: fixture.refunded ?? 0,
        customer_id: 7,
        is_guest: false,
        customer: {
            id: 7,
            first_name: "مریم",
            last_name: "احمدی",
            phone: "09121234567",
            email: "m@example.test",
            has_account: true,
        },
        customer_name: "مریم احمدی",
        billing_email: "m@example.test",
        customer_note: "لطفاً قبل از ارسال تماس بگیرید",
        created_at: "2026-11-30T10:46:00.000Z",
        updated_at: "2026-11-30T10:46:00.000Z",
        date_paid_at: fixture.payment_status === "paid" ? "2026-11-30T11:00:00.000Z" : null,
        created_via: fixture.sample ? "sample" : "checkout",
        is_sample: fixture.sample === true,
        source: "checkout",
        is_locked: fixture.locked === true,
        payment: { gateway_id: 1, method_code: fixture.method, method_title: fixture.method, transaction_id: null },
        totals: {
            items_total: 4_000_000,
            items_tax_total: 0,
            shipping_total: 540_000,
            shipping_tax_total: 0,
            fees_total: 0,
            fees_tax_total: 0,
            discount_total: 0,
            discount_tax_total: 0,
            tax_total: 0,
            grand_total: 4_540_000,
        },
        line_items: [
            {
                id: 11,
                product_id: 873,
                variation_id: 900,
                name: "گوشی آزمایشی",
                sku: "DK-1",
                quantity: 2,
                price: 2_000_000,
                subtotal: 4_000_000,
                total: 4_000_000,
                attributes_snapshot: {},
                variant_label: "مشکی / ۱۲۸GB",
                image_url: null,
            },
        ],
        shipping_lines: [{ id: 21, method_code: "tipax", title: "تیپاکس", total: 540_000, total_tax: 0 }],
        coupon_lines: [],
        fee_lines: [],
        tax_lines: [],
        billing_address: {
            kind: "billing",
            first_name: "مریم",
            last_name: "احمدی",
            address_line_1: "ولیعصر ۱",
            city: "تهران",
            country: "IR",
        },
        shipping_address: {
            kind: "shipping",
            first_name: "مریم",
            last_name: "احمدی",
            address_line_1: "ولیعصر ۱",
            city: "تهران",
            country: "IR",
        },
        status_history: [
            {
                id: 1,
                from_status: null,
                to_status: "pending",
                reason: "checkout.submit",
                occurred_at: "2026-11-30T10:46:00.000Z",
                actor: { kind: "system", id: null, name: null },
            },
        ],
        shipping_info: fixture.shipped
            ? { tracking_number: "TPX-9", tracking_url: null, carrier: "tipax", shipped_at: "2026-11-30T12:00:00.000Z" }
            : null,
        meta: {},
        meta_visible: {},
        meta_hidden: {},
    };
}

let fixture: Fixture;
let container: HTMLDivElement;
let root: Root;

function routeGet(path: string): unknown {
    if (path === "orders/1") return { data: orderPayload(fixture) };
    if (path === "orders/1/customer-stats")
        return { data: { orders_count: 3, paid_total_minor: 12_500_000, first_order_at: "2025-10-01T00:00:00Z" } };
    if (path.startsWith("payment-attempts")) return { data: [] };
    if (path === "shipping-methods") return { data: [{ id: 1, code: "tipax", title: "تیپاکس", carrier_code: "tipax" }] };
    if (path === "shipping-carriers")
        return {
            data: [
                {
                    code: "tipax",
                    name: { fa: "تیپاکس", en: "Tipax" },
                    default_title: { fa: "تیپاکس", en: "Tipax" },
                    kind: "carrier",
                },
                {
                    code: "chapar",
                    name: { fa: "چاپار", en: "Chapar" },
                    default_title: { fa: "چاپار", en: "Chapar" },
                    kind: "carrier",
                },
            ],
        };
    return { data: [] };
}

beforeEach(() => {
    /** jsdom has no `matchMedia`; the product picker asks it whether to open a popover (desktop) or a sheet. */
    window.matchMedia = ((query: string) => ({
        matches: query.includes("min-width"),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    fixture = { status: "on_hold", payment_status: "awaiting_collection", method: "cod" };
    api.get.mockReset();
    api.mutate.mockReset();
    api.get.mockImplementation(async (path: string) => routeGet(path));
    api.mutate.mockImplementation(async () => ({ data: orderPayload(fixture) }));
    toasts.add.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

async function flush() {
    for (let i = 0; i < 6; i += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    }
}

async function render() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() =>
        root.render(
            <QueryClientProvider client={client}>
                <TestShop>
                    <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                        <NuqsTestingAdapter>
                            <OrdersDetail id={1} />
                        </NuqsTestingAdapter>
                    </NextIntlClientProvider>
                </TestShop>
            </QueryClientProvider>,
        ),
    );
    await flush();
}

/** Polls until `selector` matches (dialogs mount over a few frames). */
async function waitFor(selector: string): Promise<HTMLElement> {
    for (let i = 0; i < 40; i += 1) {
        const found = document.querySelector<HTMLElement>(selector);
        if (found !== null) return found;
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    }
    throw new Error(`never found ${selector}`);
}

function byTestId(id: string): HTMLElement | null {
    return document.querySelector(`[data-testid="${id}"]`);
}

function click(element: Element | null) {
    if (element === null) throw new Error("missing element");
    act(() => {
        (element as HTMLElement).click();
    });
}

/** Each §3.1 row: the header primary and the callout's secondary, from the API's state machine. */
const ROWS: Array<{ name: string; fixture: Fixture; primary: string | null; secondary: string | null; editable: boolean }> = [
    {
        name: "draft",
        fixture: { status: "draft", payment_status: "awaiting_payment", method: "cod" },
        primary: "submitDraft",
        secondary: null,
        editable: true,
    },
    {
        name: "pending online",
        fixture: { status: "pending", payment_status: "awaiting_payment", method: "zarinpal" },
        primary: null,
        secondary: null,
        editable: true,
    },
    {
        name: "on-hold COD",
        fixture: { status: "on_hold", payment_status: "awaiting_collection", method: "cod" },
        primary: "ship",
        secondary: "markPaid",
        editable: true,
    },
    {
        name: "on-hold COD shipped",
        fixture: { status: "on_hold", payment_status: "awaiting_collection", method: "cod", shipped: true },
        primary: "markPaid",
        secondary: "editTracking",
        editable: true,
    },
    {
        name: "bank transfer",
        fixture: { status: "on_hold", payment_status: "awaiting_transfer", method: "bank_transfer" },
        primary: "confirmTransfer",
        secondary: null,
        editable: true,
    },
    {
        name: "processing",
        fixture: { status: "processing", payment_status: "paid", method: "zarinpal" },
        primary: "ship",
        secondary: null,
        editable: false,
    },
    {
        name: "completed",
        fixture: { status: "completed", payment_status: "paid", method: "zarinpal", shipped: true },
        primary: null,
        secondary: null,
        editable: false,
    },
    {
        name: "failed",
        fixture: { status: "failed", payment_status: "failed", method: "zarinpal" },
        primary: null,
        secondary: "reopen",
        editable: false,
    },
    {
        name: "cancelled",
        fixture: { status: "cancelled", payment_status: "cancelled", method: "cod" },
        primary: null,
        secondary: null,
        editable: false,
    },
    {
        name: "refunded",
        fixture: { status: "refunded", payment_status: "refunded", method: "zarinpal", refunded: 4_540_000 },
        primary: null,
        secondary: null,
        editable: false,
    },
];

describe("order record page: state-dependent actions", () => {
    it.each(ROWS)("$name", async (row) => {
        fixture = row.fixture;
        await render();
        expect(document.querySelector("h1")?.textContent).toContain("سفارش #۱۲۴۰");
        expect(byTestId("order-primary")?.getAttribute("data-action") ?? null).toBe(row.primary);
        expect(byTestId("next-step-action") === null ? null : "present").toBe(row.secondary === null ? null : "present");
        expect(byTestId("edit-items") !== null).toBe(row.editable);
        /** There is never a free status picker, and at most one violet button. */
        expect(document.querySelectorAll('[data-slot="record-header"] [role="combobox"]')).toHaveLength(0);
        expect(byTestId("customer-note")?.textContent).toContain("لطفاً قبل از ارسال تماس بگیرید");
    });

    it("shows the payment pill only when it adds something to the status", async () => {
        fixture = { status: "on_hold", payment_status: "awaiting_collection", method: "cod" };
        await render();
        expect(byTestId("header-payment-pill")?.textContent).toBe("پرداخت در محل");
        expect(byTestId("receipt-due")?.textContent).toContain("قابل دریافت هنگام تحویل");
    });

    it("never shows the pill for a paid order", async () => {
        fixture = { status: "processing", payment_status: "paid", method: "zarinpal" };
        await render();
        expect(byTestId("header-payment-pill")).toBeNull();
        expect(byTestId("receipt-due")).toBeNull();
    });
});

describe("order record page: items edit mode", () => {
    it("holds every change in a draft and writes only on «ذخیرهٔ اقلام», in order", async () => {
        fixture = { status: "on_hold", payment_status: "awaiting_collection", method: "cod" };
        await render();
        click(byTestId("edit-items"));
        expect(byTestId("save-items")).not.toBeNull();
        expect(byTestId("order-primary")).toBeNull();

        const increase = document.querySelector<HTMLButtonElement>('[data-testid="edit-row"] button[aria-label="افزایش تعداد"]');
        click(increase);
        click(increase);
        await flush();
        expect(api.mutate).not.toHaveBeenCalled();
        expect(byTestId("items-new-total")?.textContent).toContain("+");

        click(byTestId("save-items"));
        await flush();
        expect(api.mutate).toHaveBeenCalledTimes(1);
        expect(api.mutate).toHaveBeenCalledWith(
            "PATCH",
            "orders/1/line-items/11",
            expect.objectContaining({ body: { quantity: 4 } }),
        );
        expect(byTestId("save-items")).toBeNull();
    });

    it("cancel throws the draft away without a request", async () => {
        fixture = { status: "pending", payment_status: "awaiting_payment", method: "zarinpal" };
        await render();
        click(byTestId("edit-items"));
        click(document.querySelector('[data-testid="edit-row"] button[aria-label="حذف از سفارش"]'));
        const cancel = [...document.querySelectorAll("button")].find((button) => button.textContent === "انصراف");
        click(cancel ?? null);
        await flush();
        expect(api.mutate).not.toHaveBeenCalled();
        expect(byTestId("edit-items")).not.toBeNull();
    });
});

describe("ship dialog", () => {
    it("defaults the carrier to the order's method and notifies the customer", async () => {
        fixture = { status: "processing", payment_status: "paid", method: "zarinpal" };
        await render();
        click(byTestId("order-primary"));
        const tracking = (await waitFor('[role="dialog"] input[dir="ltr"]')) as HTMLInputElement;
        expect(tracking).not.toBeNull();
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
            setter?.call(tracking, "TPX-77");
            tracking?.dispatchEvent(new Event("input", { bubbles: true }));
        });
        click(byTestId("ship-submit"));
        await flush();
        expect(api.mutate).toHaveBeenCalledWith(
            "POST",
            "orders/1/mark-shipped",
            expect.objectContaining({
                body: expect.objectContaining({ carrier: "tipax", tracking_number: "TPX-77", notify_customer: true }),
            }),
        );
    });
});

describe("refund dialog", () => {
    it("caps the total at what is refundable and sends an explicit amount and lines", async () => {
        fixture = {
            status: "completed",
            payment_status: "partially_refunded",
            method: "zarinpal",
            shipped: true,
            refunded: 1_000_000,
        };
        await render();
        click(await waitFor('[data-testid="open-refund"]'));
        const increase = await waitFor('[data-testid="refund-line"] button[aria-label="افزایش"]');
        click(increase);
        await flush();
        expect(byTestId("refund-total")?.textContent).toContain("۲۰۰٬۰۰۰");
        click(increase);
        await flush();
        /** Two units are 4,000,000 rial; only 3,540,000 is left to refund. */
        expect(reasonOf(byTestId("refund-submit"))).toContain("۳۵۴٬۰۰۰");
        const decrease = document.querySelector<HTMLButtonElement>('[data-testid="refund-line"] button[aria-label="کاهش"]');
        click(decrease);
        await flush();
        click(byTestId("refund-submit"));
        await flush();
        expect(api.mutate).toHaveBeenCalledWith(
            "POST",
            "orders/1/refunds",
            expect.objectContaining({
                body: expect.objectContaining({
                    amount_minor: 2_000_000,
                    line_items: [{ order_line_item_id: 11, quantity: 1, refund_amount_minor: 2_000_000 }],
                    restock_requested: true,
                }),
            }),
        );
    });
});

describe("a sample order", () => {
    it("offers nothing that writes, and says why once in the banner and on the primary", async () => {
        fixture = { status: "on_hold", payment_status: "awaiting_collection", method: "cod", sample: true };
        await render();
        expect(container.querySelector("[data-slot=record-banner]")?.textContent).toContain(fa.Samples.order);
        expect(reasonOf(byTestId("order-primary"))).toBe(fa.Samples.orderReason);
        click(byTestId("order-primary"));
        expect(document.querySelector("[role=dialog],[role=alertdialog]")).toBeNull();
        for (const id of ["edit-items", "next-step-action", "open-refund"]) expect(byTestId(id)).toBeNull();
        expect(container.querySelector("#order-activity textarea")).toBeNull();
        expect(api.mutate).not.toHaveBeenCalled();
    });
});
