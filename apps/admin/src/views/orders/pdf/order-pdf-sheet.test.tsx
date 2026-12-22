import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

import { parseOrderPdfHandle } from "./handle";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

const state = vi.hoisted(() => ({ order: null as Record<string, unknown> | null, params: null as unknown }));
vi.mock("#/lib/queries/orders", async (original) => ({
    ...(await original<typeof import("#/lib/queries/orders")>()),
    useOrder: () => ({ data: state.order ?? undefined, isError: false }),
}));
vi.mock("#/lib/queries/sales-invoices", async (original) => ({
    ...(await original<typeof import("#/lib/queries/sales-invoices")>()),
    useSalesInvoiceSettings: () => ({ data: { pdf_template: "official" }, isPending: false }),
}));
vi.mock("./sheet-definition", async (original) => ({
    ...(await original<typeof import("./sheet-definition")>()),
    orderPdfSheet: { useParams: () => state.params },
}));
vi.mock("#/components/pdf-viewer", () => ({ preloadPdfViewer: () => undefined, PdfViewer: () => null }));
vi.mock("#/components/ui/sheet", () => {
    const Box = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
    return { SheetHeader: Box, SheetTitle: Box, SheetDescription: Box, SheetFooter: Box };
});
vi.mock("#/lib/sheets", async (original) => ({
    ...(await original<typeof import("#/lib/sheets")>()),
    SheetBackButton: () => null,
    useIsTopSheet: () => true,
}));
vi.mock("#/lib/i18n/navigation", () => ({ Link: () => null }));

const { OrderPdfSheet } = await import("./order-pdf-sheet");

let root: Root;
let host: HTMLDivElement;
const fetched = vi.fn(async (_url: string) => new Response("%PDF", { status: 200 }));

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    fetched.mockClear();
    vi.stubGlobal("fetch", fetched);
    URL.createObjectURL = () => "blob:pdf";
    URL.revokeObjectURL = () => undefined;
    state.order = { id: 12, orderNumber: 1208, grandTotal: 1000, updatedAt: "2026-12-22", salesInvoice: null };
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
});

async function open(params: unknown) {
    state.params = params;
    await act(async () =>
        root.render(
            <QueryClientProvider client={new QueryClient()}>
                <NextIntlClientProvider locale="fa" messages={fa as never}>
                    <TestShop>
                        <OrderPdfSheet />
                    </TestShop>
                </NextIntlClientProvider>
            </QueryClientProvider>,
        ),
    );
}
const query = (call: number) => new URL(String(fetched.mock.calls[call]?.[0]), "http://x").searchParams;
const pick = (name: string) => act(async () => host.querySelector<HTMLElement>(`[data-testid="order-pdf-${name}"]`)?.click());

describe("the orders PDF sheet", () => {
    it("opens the invoice in the shop's layout, then the packing slip, each made once", async () => {
        await open({ ids: [12], document: "invoice" });
        expect(Object.fromEntries(query(0))).toEqual({ ids: "12", document: "invoice", template: "official" });
        expect(host.textContent).toContain("سفارش");

        await pick("packing_slip");
        expect(Object.fromEntries(query(1))).toEqual({ ids: "12", document: "packing_slip" });
        await pick("official");
        expect(fetched).toHaveBeenCalledTimes(2);
    });

    it("asks for one file of several orders", async () => {
        await open({ ids: [12, 15], document: "packing-slip" });
        expect(Object.fromEntries(query(0))).toEqual({ ids: "12,15", document: "packing_slip" });
        expect(host.textContent).toContain("۲ سفارش در یک فایل");
    });

    it("says when an order prints the sales invoice it was paid through", async () => {
        state.order = { ...state.order, salesInvoice: { id: 9, number: 1007, kind: "invoice" } };
        await open({ ids: [12], document: "invoice" });
        expect(host.textContent).toContain("پرداخت شده و همان سند چاپ می‌شود");
        await pick("packing_slip");
        expect(host.textContent).not.toContain("پرداخت شده و همان سند چاپ می‌شود");
    });
});

describe("the sheet's handle", () => {
    it("reads orders and the document, and refuses anything else", () => {
        expect(parseOrderPdfHandle("12:invoice")).toEqual({ ids: [12], document: "invoice" });
        expect(parseOrderPdfHandle("12.15.12:packing-slip")).toEqual({ ids: [12, 15], document: "packing-slip" });
        const many = Array.from({ length: 31 }, (_, index) => index + 1).join(".");
        for (const bad of ["12", "0:invoice", "12:receipt", "12.:invoice", `${many}:invoice`]) {
            expect(parseOrderPdfHandle(bad)).toBeNull();
        }
    });
});
