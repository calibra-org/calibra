import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MemberRole } from "#/lib/shop/capabilities";
import { testCapabilities, TestShop, testShopValue } from "#/test/shop-fixture";

import fa from "../../../messages/fa.json";

import type { CrashBufferEntry, CrashBufferStore } from "./editor/crash-buffer";
import { SETTINGS, storedInvoice } from "./fixtures.test-support";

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

globalThis.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
})) as unknown as typeof matchMedia;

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
const buffer = vi.hoisted(() => ({
    get: vi.fn(async () => undefined as unknown),
    set: vi.fn(async () => {}),
    del: vi.fn(async () => {}),
}));
vi.mock("idb-keyval", () => buffer);
vi.mock("next/navigation", async (original) => ({
    ...(await original<typeof import("next/navigation")>()),
    useSearchParams: () => new URLSearchParams(),
}));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/invoices/new",
}));

const { NewInvoice } = await import("./editor/new-invoice");
const { SmsPreview } = await import("./send/send-sheet");
const { InvoiceSettings } = await import("#/views/settings/invoices/invoice-settings");
const { useInvoiceEditor } = await import("./editor/use-invoice-editor");
const { emptyInvoiceForm } = await import("./editor/sales-invoice-form");
const { InvoiceView } = await import("#/views/orders/print/invoice-view");

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    api.get.mockReset();
    api.mutate.mockReset();
    toasts.add.mockReset();
    api.get.mockImplementation(async (path: string) => {
        if (path === "settings/sales-invoices") return { data: SETTINGS };
        if (path === "settings/general") return { data: { options: { provinces: [] } } };
        return { data: [], meta: { page: 1, limit: 25, total: 0, lastPage: 1 } };
    });
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
});

async function render(node: ReactNode, shop: { role?: MemberRole; capabilities?: ReturnType<typeof testCapabilities> } = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                    <TestShop value={testShopValue(shop)}>{node}</TestShop>
                </NextIntlClientProvider>
            </QueryClientProvider>,
        );
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
}

describe("the new invoice", () => {
    it("lets staff write one, and says why it cannot be sent yet", async () => {
        await render(<NewInvoice />, { role: "staff" });
        const send = host.querySelector<HTMLButtonElement>('[data-testid="invoice-send"]');
        expect(send?.disabled).toBe(true);
        expect(send?.closest('[data-testid="invoice-blocked-reason"]')?.textContent).toContain(fa.SalesInvoices.actions.send);
        expect(host.textContent).toContain(fa.SalesInvoices.lines.empty);
    });

    it("restores unsaved work under its own client reference", async () => {
        const form = { ...emptyInvoiceForm(SETTINGS), notesCustomer: "تحویل عصر" };
        const entry: CrashBufferEntry = { v: 2, clientRef: "kept-ref", revision: null, parts: ["notes"], at: Date.now(), form };
        const store: CrashBufferStore = { get: async () => entry, set: async () => {}, del: vi.fn(async () => {}) };
        api.mutate.mockImplementation(async () => ({ data: storedInvoice({ notes_customer: "تحویل عصر" }) }));
        function Probe() {
            const editor = useInvoiceEditor({ invoice: null, settings: SETTINGS, store });
            return (
                <button type="button" onClick={() => void editor.save()}>
                    {editor.form.notesCustomer}
                </button>
            );
        }
        await render(<Probe />);
        const button = host.querySelector("button");
        expect(button?.textContent).toBe("تحویل عصر");
        expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ title: fa.SalesInvoices.editor.recovered }));

        await act(async () => button?.click());
        expect(api.mutate.mock.calls[0]?.[2]).toMatchObject({ body: { client_ref: "kept-ref", notes_customer: "تحویل عصر" } });
        expect(store.del).toHaveBeenCalled();
    });
});

describe("the SMS preview", () => {
    it("shows the text and what it costs", async () => {
        await render(<SmsPreview preview={{ text: "سلام", characters: 130, parts: 2, exact: true } as never} />);
        const preview = host.querySelector('[data-testid="sms-preview"]');
        expect(preview?.textContent).toContain("سلام");
        expect(preview?.textContent).toContain("۱۳۰ نویسه · ۲ پیامک");
    });
});

describe("the invoice settings", () => {
    it("are read-only for staff and editable for an admin", async () => {
        await render(<InvoiceSettings />, { role: "staff", capabilities: testCapabilities(["settings.manage"], "admin") });
        const field = () => host.querySelector<HTMLInputElement>("#invoice-seller-name");
        expect(field()).not.toBeNull();
        expect(field()?.matches(":disabled")).toBe(true);
        await render(<InvoiceSettings />, { role: "admin" });
        expect(field()?.matches(":disabled")).toBe(false);
    });
});

describe("printing the order of a sales invoice", () => {
    it("asks for the document's PDF and never draws a second invoice", async () => {
        const fetched = vi.fn(
            async (_url: string) => new Response(JSON.stringify({ errors: [{ message: "بعداً" }] }), { status: 503 }),
        );
        vi.stubGlobal("fetch", fetched);
        const address = { first_name: "", last_name: "", address_line_1: "", city: "", country: "IR", postcode: "", phone: "" };
        api.get.mockResolvedValue({
            data: {
                id: 1,
                order_number: 1240,
                status: "processing",
                payment_status: "paid",
                sales_invoice: { id: 9, number: 1007, kind: "invoice" },
                created_at: "2026-12-20T10:00:00.000Z",
                payment: {},
                totals: {},
                line_items: [],
                shipping_lines: [],
                fee_lines: [],
                coupon_lines: [],
                tax_lines: [],
                billing_address: address,
                shipping_address: address,
            },
        });
        await render(<InvoiceView orderId={1} autoPrint={false} />);
        expect(fetched.mock.calls[0]?.[0]).toContain("sales-invoices/9/pdf");
        expect(host.querySelector('[data-testid="print-document-failed"]')?.textContent).toContain("بعداً");
        expect(host.querySelector("article")).toBeNull();
    });
});
