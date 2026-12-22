import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SalesInvoice } from "#/lib/queries/sales-invoices";
import { TestShop, testShopValue } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";
import { SETTINGS, storedInvoice } from "../fixtures.test-support";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
        return [];
    }
}
globalThis.ResizeObserver ??= Observer;
globalThis.IntersectionObserver ??= Observer as unknown as typeof IntersectionObserver;
globalThis.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
})) as unknown as typeof matchMedia;
Element.prototype.getAnimations ??= () => [];

const api = vi.hoisted(() => ({ get: vi.fn(), mutate: vi.fn() }));
vi.mock("#/lib/queries/api-client", () => ({
    setActiveShop: () => undefined,
    getActiveShop: () => null,
    apiGet: (...args: unknown[]) => api.get(...args),
    apiMutate: (...args: unknown[]) => api.mutate(...args),
    proxyErrorMessage: () => undefined,
    proxyErrorStatus: () => undefined,
    adminProxyUrl: (path: string) => `/api/admin/${path}`,
    ProxyError: class extends Error {},
}));
vi.mock("idb-keyval", () => ({ get: async () => undefined, set: async () => {}, del: async () => {} }));
vi.mock("next/navigation", async (original) => ({
    ...(await original<typeof import("next/navigation")>()),
    useSearchParams: () => new URLSearchParams(),
}));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/invoices/9",
}));

const { InvoiceDetail } = await import("./invoice-detail");
const { InvoicePaymentCard } = await import("./payment-card");

const text = fa.SalesInvoices;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

const document_ = (overrides: Partial<SalesInvoice>) =>
    storedInvoice({
        view: { count: 0, first_viewed_at: null, last_viewed_at: null },
        payment: null,
        order: null,
        paid_at: null,
        cancel_reason: null,
        last_sms: null,
        refunded: false,
        ...overrides,
    } as Partial<SalesInvoice>);

async function render(node: ReactNode) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                    <NuqsTestingAdapter>
                        <TestShop value={testShopValue()}>{node}</TestShop>
                    </NuqsTestingAdapter>
                </NextIntlClientProvider>
            </QueryClientProvider>,
        );
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
}

async function renderDetail(invoice: SalesInvoice) {
    api.get.mockImplementation(async (path: string) => {
        if (path === "settings/sales-invoices") return { data: SETTINGS };
        if (path === "settings/general") return { data: { options: { provinces: [] } } };
        if (path === `sales-invoices/${invoice.id}`) return { data: invoice };
        return { data: [], meta: { page: 1, limit: 25, total: 0, lastPage: 1 } };
    });
    await render(<InvoiceDetail id={invoice.id} />);
}

const PAID_ORDER = { id: 5, number: 1005, status: "refunded" };

describe("the invoice page", () => {
    it.each([true, false])("marks a paid document whose order was refunded (%s)", async (refunded) => {
        await renderDetail(document_({ status: "paid", state: "paid", refunded, order: PAID_ORDER as never }));
        expect(host.textContent).toContain(text.status.paid);
        expect(host.textContent?.includes(text.status.refunded)).toBe(refunded);
    });

    it("turns renewing off while there are unsaved edits, and says why", async () => {
        await renderDetail(document_({ status: "open", state: "open" }));
        const renewItem = async () => {
            const trigger = host.querySelector<HTMLElement>('[aria-haspopup="menu"]');
            await act(async () => trigger?.click());
            await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
            const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
            const item = items.find((entry) => entry.textContent?.includes(text.actions.renew));
            const seen = { off: item?.getAttribute("aria-disabled") === "true", label: item?.textContent };
            await act(async () => trigger?.click());
            await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
            return seen;
        };
        expect(await renewItem()).toEqual({ off: false, label: text.actions.renew });

        const name = [...host.querySelectorAll("input")].find((input) => input.value === "کابل");
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(name, "کابل شارژ");
            name?.dispatchEvent(new Event("input", { bubbles: true }));
        });
        const dirty = await renewItem();
        expect(dirty.off).toBe(true);
        expect(dirty.label).toContain(text.detail.unsavedReason);
    });
});

describe("the payment card", () => {
    it.each(["failed", "cancelled"])("says a %s attempt did not go through", async (status) => {
        const payment = { status, reason: "psp_failed", gateway_code: "mock" };
        await render(<InvoicePaymentCard invoice={document_({ status: "open", state: "open", payment } as never)} />);
        expect(host.textContent).toContain(text.payment.state.failed);
        expect(host.textContent).toContain(text.payment.lastAttempt);
    });
});
