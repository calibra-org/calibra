import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SalesInvoice } from "#/lib/queries/sales-invoices";
import { TestShop, testShopValue } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";
import { SETTINGS, storedInvoice } from "../fixtures.test-support";

import type { CrashBufferEntry } from "./crash-buffer";
import type { InvoiceEditor, InvoiceEditorOptions } from "./use-invoice-editor";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};
globalThis.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
})) as unknown as typeof matchMedia;

const api = vi.hoisted(() => ({
    get: vi.fn(),
    mutate: vi.fn(),
    ProxyError: class extends Error {
        body: unknown;
        constructor(body: unknown) {
            super("refused");
            this.body = body;
        }
    },
}));
vi.mock("#/lib/queries/api-client", () => ({
    setActiveShop: () => undefined,
    getActiveShop: () => null,
    apiGet: (...args: unknown[]) => api.get(...args),
    apiMutate: (...args: unknown[]) => api.mutate(...args),
    proxyErrorMessage: () => undefined,
    proxyErrorStatus: () => undefined,
    adminProxyUrl: (path: string) => `/api/admin/${path}`,
    ProxyError: api.ProxyError,
}));
const toasts = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock("#/components/ui/toast", () => ({ toast: toasts }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/invoices/9",
}));
const customers = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#/views/orders/shared/customer-search", async (original) => ({
    ...(await original<typeof import("#/views/orders/shared/customer-search")>()),
    fetchCustomer: (...args: unknown[]) => customers.fetch(...args),
}));

const { useInvoiceEditor } = await import("./use-invoice-editor");
const { InvoiceCustomerCard } = await import("./customer-card");
const { InvoiceItemsCard } = await import("./items-card");
const { InvoiceGatewayWarning } = await import("../shared/gateway-warning");
const { emptyInvoiceForm } = await import("./sales-invoice-form");

const LATER = "2026-12-22T10:05:00.000+00:00";
const ADDRESS = {
    recipient_name: "سارا محمدی",
    recipient_phone: null,
    country: "IR",
    region_id: null,
    region_text: "تهران",
    city: "تهران",
    address_line_1: "خیابان بهار",
    address_line_2: null,
    postcode: null,
    plaque: null,
    unit: null,
    source: "customer",
} as unknown as NonNullable<SalesInvoice["address"]>;
const PERSON_B = { id: 22, firstName: "مریم", lastName: "احمدی", phone: "09121112233", addresses: [] };

let root: Root;
let host: HTMLDivElement;
let client: QueryClient;
let editor: InvoiceEditor;
let slots: Map<string, unknown>;
const store = {
    get: async (key: string) => slots.get(key),
    set: async (key: string, value: CrashBufferEntry) => void slots.set(key, value),
    del: async (key: string) => void slots.delete(key),
};

beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    slots = new Map();
    for (const mock of [api.get, api.mutate, toasts.add, customers.fetch]) mock.mockReset();
    api.get.mockResolvedValue({ data: [], meta: { page: 1, limit: 25, total: 0, lastPage: 1 } });
});
afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

const wait = (ms = 30) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

async function show(node: ReactNode) {
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                    <TestShop value={testShopValue({ role: "admin" })}>{node}</TestShop>
                </NextIntlClientProvider>
            </QueryClientProvider>,
        );
    });
    await wait();
}

function Probe({ children, ...options }: Partial<InvoiceEditorOptions> & { children?: (value: InvoiceEditor) => ReactNode }) {
    const value = useInvoiceEditor({ invoice: null, settings: SETTINGS, store, ...options });
    useLayoutEffect(() => {
        editor = value;
    });
    return children?.(value) ?? null;
}

const open = (invoice: SalesInvoice | null, options: Partial<InvoiceEditorOptions> = {}) =>
    show(<Probe invoice={invoice} {...options} />);
const type = (notesCustomer: string) => act(async () => editor.patch({ notesCustomer }));
const save = () => act(async () => void (await editor.save()));
const bodies = () => api.mutate.mock.calls.map(([method, path, options]) => ({ method, path, body: options.body }));
const entry = (overrides: Partial<CrashBufferEntry> = {}): CrashBufferEntry => ({
    v: 2,
    clientRef: "kept-ref",
    revision: null,
    parts: ["notes"],
    at: Date.now(),
    form: { ...emptyInvoiceForm(SETTINGS), notesCustomer: "تحویل عصر" },
    ...overrides,
});
const titles = () => toasts.add.mock.calls.map(([options]) => options.title);

describe("a sent document whose customer types the address", () => {
    const sent = storedInvoice({ status: "open", state: "open" });

    it("keeps the address out of a save that never saw it", async () => {
        api.mutate.mockResolvedValue({ data: storedInvoice({ status: "open", state: "open", version: 2, address: ADDRESS }) });
        await open(sent);
        await type("تحویل عصر");
        await save();
        expect(bodies()[0]?.body).toMatchObject({ notes_customer: "تحویل عصر", expected_version: 1 });
        expect(bodies()[0]?.body).not.toHaveProperty("address");
        expect(editor.form.address.address_line_1).toBe("خیابان بهار");
    });

    it("shows it at the same version, under unsaved edits too", async () => {
        await open(sent);
        await type("تحویل عصر");
        await open({ ...sent, address: ADDRESS, updated_at: LATER });
        expect(editor.form).toMatchObject({ addressMode: "entered", notesCustomer: "تحویل عصر" });
        expect(editor.form.address.address_line_1).toBe("خیابان بهار");
        expect(editor.dirty).toBe(true);
    });
});

describe("a draft someone else saved", () => {
    const changed = storedInvoice({ notes_customer: "از همکار", updated_at: LATER });

    it("replaces a clean form", async () => {
        await open(storedInvoice());
        await open(changed);
        expect(editor.form.notesCustomer).toBe("از همکار");
        expect(editor.dirty).toBe(false);
    });

    it("refuses the stale save, and offers this member's changes back", async () => {
        api.mutate.mockRejectedValue(new api.ProxyError({ errors: [{ code: "E_SALES_INVOICE_VERSION_CONFLICT" }] }));
        api.get.mockResolvedValue({ data: changed });
        await open(storedInvoice());
        await type("تحویل عصر");
        await open(changed);
        expect(editor.form.notesCustomer).toBe("تحویل عصر");
        await save();
        expect(bodies()[0]?.body).toMatchObject({ expected_updated_at: storedInvoice().updated_at });
        expect(editor.form.notesCustomer).toBe("از همکار");
        const toast = toasts.add.mock.calls[0]?.[0];
        expect(toast.title).toBe(fa.SalesInvoices.editor.conflict);
        await act(async () => toast.data.action.onAction());
        expect(editor.form.notesCustomer).toBe("تحویل عصر");
    });

    it("is not covered by an older crash buffer", async () => {
        const key = "raayti:sales-invoice:";
        const older = entry({ revision: `draft:${storedInvoice().updated_at}` });
        const any = { ...store, get: async (name: string) => (name.startsWith(key) ? older : undefined) };
        await open(changed, { store: any });
        expect(editor.form.notesCustomer).toBe("از همکار");
        await act(async () => root.unmount());
        root = createRoot(host);
        await open(storedInvoice(), { store: any });
        expect(editor.form.notesCustomer).toBe("تحویل عصر");
    });
});

describe("a new document's crash buffer", () => {
    const personA = {
        ...emptyInvoiceForm(SETTINGS),
        customerTouched: true,
        buyer: { ...emptyInvoiceForm(SETTINGS).buyer, first_name: "علی", phone: "09120000000" },
        notesCustomer: "تحویل عصر",
    };

    it("never opens over another customer", async () => {
        customers.fetch.mockResolvedValue(PERSON_B);
        await open(null);
        await act(async () => editor.setForm(personA));
        await wait(450);
        expect(slots.size).toBe(1);
        await act(async () => root.unmount());
        root = createRoot(host);
        await open(null, { presetCustomerId: 22 });
        expect(editor.form).toMatchObject({ customerId: 22, notesCustomer: "" });
        expect(editor.form.buyer).toMatchObject({ first_name: "مریم", phone: "09121112233" });
    });

    it.each([
        ["before", 0, 20],
        ["after", 20, 0],
    ])("settles the same when it is read %s the preset customer", async (_label, bufferMs, customerMs) => {
        const later = <T,>(value: T, ms: number) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
        customers.fetch.mockImplementation(() => later(PERSON_B, customerMs));
        await open(null, { presetCustomerId: 22, store: { ...store, get: () => later(entry(), bufferMs) } });
        await wait();
        expect(editor.form).toMatchObject({ customerId: 22, notesCustomer: "تحویل عصر" });
        expect(editor.form.buyer.phone).toBe("09121112233");
    });

    it("follows a replayed create with the recovered content", async () => {
        const store_ = { ...store, get: async () => entry() };
        api.mutate.mockImplementation(async (method: string) => ({
            data: storedInvoice(method === "PUT" ? { notes_customer: "تحویل عصر", updated_at: LATER } : {}),
        }));
        await open(null, { store: store_ });
        await save();
        expect(bodies()).toMatchObject([
            { method: "POST", body: { client_ref: "kept-ref" } },
            { method: "PUT", path: "sales-invoices/9", body: { notes_customer: "تحویل عصر" } },
        ]);
        expect(editor.form.notesCustomer).toBe("تحویل عصر");
    });

    it("can be dropped for an empty form that saves as another document", async () => {
        api.mutate.mockResolvedValue({ data: storedInvoice() });
        await open(null, { store: { ...store, get: async () => entry() } });
        await act(async () => toasts.add.mock.calls[0]?.[0].data.action.onAction());
        expect(editor.dirty).toBe(false);
        await save();
        expect(bodies()).toHaveLength(1);
        expect(bodies()[0]?.body.client_ref).not.toBe("kept-ref");
    });

    it("goes with the changes the member chose to drop", async () => {
        await open(null);
        await type("تحویل عصر");
        await wait(450);
        expect(slots.size).toBe(1);
        await act(async () => editor.guard.answer(false));
        expect(slots.size).toBe(1);
        await act(async () => editor.guard.answer(true));
        window.dispatchEvent(new Event("pagehide"));
        await wait();
        expect(slots.size).toBe(0);
    });
});

describe("saving and closing", () => {
    it("keeps what changed while the save was in flight", async () => {
        let answer: (value: unknown) => void = () => undefined;
        api.mutate.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        await open(storedInvoice());
        await type("تحویل عصر");
        let saving: Promise<unknown> = Promise.resolve();
        await act(async () => void (saving = editor.save()));
        expect(editor.saving).toBe(true);
        await act(async () => editor.patch({ validityHours: 72 }));
        await act(async () => {
            answer({ data: storedInvoice({ notes_customer: "تحویل عصر", updated_at: LATER }) });
            await saving;
        });
        expect(editor.form).toMatchObject({ notesCustomer: "تحویل عصر", validityHours: 72 });
        expect(editor.dirty).toBe(true);
    });

    it("drops unsaved edits once the document is paid, and says so", async () => {
        const sent = storedInvoice({ status: "open", state: "open" });
        await open(sent);
        await type("تحویل عصر");
        await wait(450);
        expect(slots.size).toBe(1);
        await open({ ...sent, status: "paid", state: "paid", updated_at: LATER });
        expect(editor.dirty).toBe(false);
        expect(editor.guard.when).toBe(false);
        expect(editor.form.notesCustomer).toBe("");
        expect(slots.size).toBe(0);
        expect(titles()).toEqual([fa.SalesInvoices.editor.closedUnsaved]);
    });
});

describe("the customer card", () => {
    const match = (id: number, name: string) => ({
        data: { customer: { id, name, orders_count: 2, last_order_at: null } },
    });

    it("shows an AI draft's match without changing the document", async () => {
        api.get.mockResolvedValue(match(22, "مریم احمدی"));
        await show(
            <Probe invoice={storedInvoice({ customer_id: null, created_via: "mcp" })}>
                {(value) => <InvoiceCustomerCard editor={value} focusPhone={false} />}
            </Probe>,
        );
        await wait(350);
        await wait();
        expect(host.querySelector('[data-testid="invoice-customer"]')?.textContent).toContain("مریم احمدی");
        expect(customers.fetch).not.toHaveBeenCalled();
        expect(editor.dirty).toBe(false);
    });

    it("ignores a customer whose number was corrected meanwhile", async () => {
        let answer: (value: unknown) => void = () => undefined;
        customers.fetch.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        api.get.mockImplementation(async (path: string, options: { query?: { phone?: string } }) =>
            path === "sales-invoices/customer-match" && options.query?.phone === "09120000000"
                ? match(11, "علی رضایی")
                : { data: { customer: null } },
        );
        await show(<Probe>{(value) => <InvoiceCustomerCard editor={value} focusPhone={false} />}</Probe>);
        const input = host.querySelector<HTMLInputElement>("#invoice-phone");
        const enter = (value: string) =>
            act(async () => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
                input?.dispatchEvent(new Event("input", { bubbles: true }));
            });
        await enter("09120000000");
        await wait(350);
        await wait();
        expect(customers.fetch).toHaveBeenCalledTimes(1);
        await enter("09120000001");
        await act(async () => answer({ ...PERSON_B, id: 11 }));
        expect(editor.form).toMatchObject({ customerId: null, buyer: { phone: "09120000001", first_name: "" } });
    });
});

describe("what the shop is warned about", () => {
    it("a deleted product, until its row becomes a custom one", async () => {
        const invoice = storedInvoice({ warnings: [{ line: 0, code: "product_deleted" }] as never });
        const warning = fa.SalesInvoices.lines.warnings.product_deleted;
        await show(<Probe invoice={invoice}>{(value) => <InvoiceItemsCard editor={value} taxRateBp={1000} />}</Probe>);
        expect(host.textContent).toContain(warning);
        await act(async () =>
            editor.setForm((form) => ({
                ...form,
                lines: form.lines.map((line) => ({ ...line, kind: "custom" as const, productId: null })),
            })),
        );
        expect(host.textContent).not.toContain(warning);
    });

    it("no live gateway, with the way to fix it", async () => {
        await show(<InvoiceGatewayWarning invoice={{ warnings: [{ code: "no_gateway" }] as never }} />);
        expect(host.textContent).toContain(fa.SalesInvoices.gateway.title);
        expect(host.querySelector("a")?.getAttribute("href")).toBe("/payments");
        await show(<InvoiceGatewayWarning invoice={{ warnings: [] }} />);
        expect(host.textContent).toBe("");
    });
});
