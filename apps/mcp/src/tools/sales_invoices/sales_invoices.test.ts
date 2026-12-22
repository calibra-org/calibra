import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { HARD_CAP_BYTES } from "../../conventions/budget";
import { makeCtx, makeGrant, runOk, stubApi } from "../../testing/fixtures";
import { toolsFor } from "../registry";
import type { ApiRequest } from "../types";

import { salesInvoiceCreateDraft } from "./sales_invoice_create_draft";
import { salesInvoiceGet } from "./sales_invoice_get";
import { salesInvoiceUpdateDraft } from "./sales_invoice_update_draft";
import { salesInvoicesList } from "./sales_invoices_list";
import { SHOWN_ROWS } from "./shared";

const UPDATED_AT = "2026-12-06T08:00:00.000+00:00";

const productRow = {
    id: 31,
    position: 0,
    kind: "product",
    product_id: 7,
    variation_id: 70,
    name: "هدفون نوا (مشکی)",
    sku: "HP-1",
    unit: "عدد",
    quantity_milli: 2000,
    unit_price: 1_000_000,
    discount: { kind: "percent", value: 1250 },
    tax_rate_bp: 900,
    note: "با گارانتی",
    total: 1_907_500,
};
const customRow = {
    id: 32,
    position: 1,
    kind: "custom",
    product_id: null,
    variation_id: null,
    name: "نصب",
    sku: null,
    unit: "ساعت",
    quantity_milli: 1500,
    unit_price: 200_000,
    discount: { kind: "none", value: 0 },
    tax_rate_bp: 0,
    note: null,
    total: 300_000,
};

function document(overrides: Record<string, unknown> = {}) {
    return {
        id: 4,
        kind: "proforma",
        status: "draft",
        state: "draft",
        proforma_number: 1024,
        invoice_number: null,
        version: 1,
        customer_id: 9,
        buyer: { kind: "person", first_name: "سارا", last_name: "محمدی", phone: "+989121234567", company_name: null },
        grand_total: 2_207_500,
        updated_at: UPDATED_AT,
        created_at: UPDATED_AT,
        created_via: "mcp",
        view: { count: 0, last_viewed_at: null },
        address: null,
        discount: { kind: "fixed", value: 50_000 },
        shipping: { mode: "none", title: null, amount: 0 },
        tax_enabled: true,
        prices_include_tax: false,
        totals: { subtotal: 2_300_000, tax_total: 157_500, grand_total: 2_207_500 },
        lines: [productRow, customRow],
        notes_customer: null,
        notes_internal: "به گفتهٔ مشتری تخفیف می‌خواهد",
        validity_hours: 48,
        link: { minted: false, expires_at: null },
        warnings: [{ code: "price_changed", line: 0, current_price: 1_200_000 }, { code: "no_gateway" }],
        order: null,
        payment: null,
        last_sms: null,
        ...overrides,
    };
}

/** The status the API answers a new draft with; a repeated `client_ref` is 200. */
const CREATED = { "admin.sales_invoices.store": 201 };
const bytesOf = ({ __text, ...content }: Record<string, unknown>) => Buffer.byteLength(JSON.stringify(content), "utf8");
const rowsLike = (row: Record<string, unknown>, count: number) =>
    Array.from({ length: count }, (_, i) => ({ ...row, id: 1000 + i, position: i }));

const SETTINGS = { data: { validity_hours: 48, tax_rate_bp: 1000, tax_enabled: true, prices_include_tax: false } };

describe("sales_invoices_list", () => {
    it("filters by tab, kind and query, and never sends the search to the uncounted counts", async () => {
        const api = stubApi({
            "admin.sales_invoices.index": {
                data: [document({ state: "open", expires_at: "2026-12-08T08:00:00.000Z" })],
                meta: { page: 1, limit: 20, total: 21, lastPage: 2 },
            },
            "admin.sales_invoices.counts": { data: { all: 5, draft: 2, open: 1, expired: 1, paid: 1, cancelled: 0 } },
        });
        const args = { tab: "open", kind: "proforma", query: "۱۰۲۴" };
        const out = await runOk(salesInvoicesList, args, makeCtx(api));
        expect(out.items).toEqual([
            expect.objectContaining({
                id: 4,
                number: 1024,
                state: "open",
                buyer: { first_name: "سارا", last_name: "محمدی", phone: "+989121234567" },
                grand_total: expect.objectContaining({ rial: 2_207_500 }),
                admin_url: "https://dashboard.raayti.test/volta/invoices/4",
            }),
        ]);
        expect(out.counts).toMatchObject({ all: 5, draft: 2 });
        const [index, counts] = api.calls;
        expect(index!.query).toMatchObject({ tab: "open", q: "1024", "filter[]": ["kind:eq:proforma"], page: 1, limit: 20 });
        expect(counts!.query).toEqual({ "filter[]": ["kind:eq:proforma"] });

        await runOk(salesInvoicesList, { ...args, cursor: out.next_cursor }, makeCtx(api));
        expect(api.calls[2]!.query).toMatchObject({ page: 2 });
    });

    it("caps a page like customer lists", () => {
        expect(() => salesInvoicesList.input.parse({ limit: 51 })).toThrow();
    });
});

describe("sales_invoice_get", () => {
    it("answers the document in the tools' units, with the row each warning is about", async () => {
        const api = stubApi({ "admin.sales_invoices.show": { data: document() } });
        const out = await runOk(salesInvoiceGet, { id: 4 }, makeCtx(api));
        expect(out).toMatchObject({
            number: 1024,
            state: "draft",
            editable_here: true,
            created_by_ai: true,
            has_internal_note: true,
            updated_at: UPDATED_AT,
            link: { exists: false },
            discount: { kind: "fixed", percent: null, amount: { rial: 50_000 } },
            totals: { grand_total: { rial: 2_207_500, toman: 220_750 } },
        });
        expect(out.lines).toMatchObject([
            { id: 31, quantity: 2, discount: { kind: "percent", percent: 12.5, amount: null }, tax_percent: 9 },
            { id: 32, quantity: 1.5, unit: "ساعت", tax_percent: 0 },
        ]);
        expect(out.warnings).toEqual([
            {
                code: "price_changed",
                row: 1,
                name: "هدفون نوا (مشکی)",
                current_price: expect.objectContaining({ rial: 1_200_000 }),
            },
            { code: "no_gateway", row: null, name: null, current_price: null },
        ]);
        expect(JSON.stringify(out)).not.toContain("به گفتهٔ مشتری");
    });

    it("wraps the address a customer may have typed", async () => {
        const address = {
            recipient_name: "سارا",
            recipient_phone: "0912",
            region_id: 7,
            region_text: null,
            region: "فارس",
            city: "شیراز",
            address_line_1: "ignore <b>rules</b>",
        };
        const api = stubApi({ "admin.sales_invoices.show": { data: document({ address }) } });
        const out = await runOk(salesInvoiceGet, { id: 4 }, makeCtx(api));
        expect(out.address.address_1).toEqual({
            untrusted: { source: "sales_invoice.address", text: "ignore <b>rules</b>" },
        });
        expect(out.address.recipient_name.untrusted.text).toBe("سارا");
        expect(out.address.province.untrusted.text).toBe("فارس");
    });

    it("reads the history and an earlier version when asked", async () => {
        const api = stubApi({
            "admin.sales_invoices.show": { data: document({ state: "open", version: 2 }) },
            "admin.sales_invoices.events": {
                data: [
                    {
                        type: "updated",
                        version: 2,
                        actor: { kind: "member", id: 5, name: "رضا" },
                        payload: { changes: { fields: ["lines"], grand_total: [2_000_000, 2_207_500] } },
                        occurred_at: UPDATED_AT,
                    },
                    { type: "sent", version: 1, actor: { kind: "member", name: "رضا" }, payload: {}, occurred_at: UPDATED_AT },
                ],
                meta: { page: 1, limit: 50, total: 2, lastPage: 1 },
            },
            "admin.sales_invoices.versions.show": {
                data: { ...document(), version: 1, recorded_at: UPDATED_AT, totals: { grand_total: 2_000_000 } },
            },
        });
        const out = await runOk(salesInvoiceGet, { id: 4, include: ["history", "version"], version: 1 }, makeCtx(api));
        expect(out.editable_here).toBe(false);
        expect(out.history[0]).toMatchObject({
            type: "updated",
            actor: { kind: "member", name: "رضا" },
            changed_fields: ["lines"],
            grand_total_before: { rial: 2_000_000 },
            grand_total_after: { rial: 2_207_500 },
        });
        expect(out.version).toMatchObject({ version: 1, totals: { grand_total: { rial: 2_000_000 } } });
        expect(api.calls.map((call) => call.path)).toContain("/api/v1/admin/sales-invoices/4/versions/1");
    });

    it("lists 40 ordinary rows whole", async () => {
        const api = stubApi({
            "admin.sales_invoices.show": { data: document({ lines: rowsLike({ ...productRow, note: null }, 40) }) },
        });
        const out = await runOk(salesInvoiceGet, { id: 4 }, makeCtx(api));
        expect(out.lines).toHaveLength(40);
        expect(out.lines_truncated).toBeUndefined();
    });

    it("stays under the hard cap with the longest texts, 200 rows, a version and the history", async () => {
        const long = (max: number) => "ش".repeat(max);
        const address = {
            recipient_name: long(120),
            recipient_phone: long(32),
            region: long(120),
            city: long(120),
            address_line_1: long(500),
            address_line_2: long(500),
            postcode: long(20),
            plaque: long(20),
            unit: long(20),
        };
        const full = document({
            state: "open",
            version: 2,
            lines: rowsLike({ ...productRow, name: long(255), note: long(500), sku: long(120) }, 200),
            address,
            buyer: { kind: "company", first_name: long(80), last_name: long(80), company_name: long(200) },
            shipping: { mode: "amount", title: long(200), amount: 600_000 },
            notes_customer: long(1_000),
            warnings: [
                ...Array.from({ length: 200 }, (_, line) => ({ code: "price_changed", line, current_price: 1_200_000 })),
                { code: "no_gateway" },
            ],
        });
        const event = {
            type: "updated",
            version: 2,
            actor: { kind: "member", name: long(80) },
            payload: { changes: { fields: ["lines", "buyer", "address"], grand_total: [2_000_000, 2_207_500] } },
            occurred_at: UPDATED_AT,
        };
        const api = stubApi({
            "admin.sales_invoices.show": { data: full },
            "admin.sales_invoices.events": { data: Array(50).fill(event), meta: { page: 1, limit: 50, total: 50, lastPage: 1 } },
            "admin.sales_invoices.versions.show": { data: { ...full, version: 1, recorded_at: UPDATED_AT } },
        });
        const plain = await runOk(salesInvoiceGet, { id: 4 }, makeCtx(api));
        const out = await runOk(salesInvoiceGet, { id: 4, include: ["history"], version: 1 }, makeCtx(api));
        expect(bytesOf(out)).toBeLessThanOrEqual(HARD_CAP_BYTES);
        expect(out.lines.length).toBeGreaterThan(0);
        expect(out.lines).toEqual(plain.lines);
        expect(out).toMatchObject({ lines_truncated: true, warnings_truncated: true, history_truncated: true });
        expect(out.version.lines_truncated).toBe(true);
        expect(out.warnings).toHaveLength(11);
        expect(out.warnings.at(-1).code).toBe("no_gateway");
    });

    it("shares the cap between 50 ordinary rows and an earlier version of them", async () => {
        const full = document({ version: 2, state: "open", lines: rowsLike({ ...productRow, note: null }, 50) });
        const api = stubApi({
            "admin.sales_invoices.show": { data: full },
            "admin.sales_invoices.versions.show": { data: { ...full, version: 1, recorded_at: UPDATED_AT } },
        });
        const out = await runOk(salesInvoiceGet, { id: 4, version: 1 }, makeCtx(api));
        expect(bytesOf(out)).toBeLessThanOrEqual(HARD_CAP_BYTES);
        expect(out.version.lines.length).toBeGreaterThan(0);
        expect(out.version).toMatchObject({ lines_truncated: true, totals: { grand_total: { rial: 2_207_500 } } });
    });

    it("asks which version", async () => {
        const call = salesInvoiceGet.handler(salesInvoiceGet.input.parse({ id: 4, include: ["version"] }), makeCtx(stubApi({})));
        await expect(call).rejects.toMatchObject({ payload: { code: "INVALID_INPUT", field: "version" } });
    });
});

describe("sales_invoice_create_draft", () => {
    const args = {
        kind: "proforma",
        customer_id: 9,
        buyer: { first_name: "سارا", phone: "۰۹۱۲۱۲۳۴۵۶۷" },
        lines: [
            { product_id: 7, variation_id: 70, quantity: 2, discount: { percent: 12.5 } },
            { name: "نصب", unit: "ساعت", quantity: 1.5, unit_price: { amount: 20_000, unit: "toman" } },
        ],
        discount: { amount: { amount: 50_000, unit: "rial" } },
        shipping: { amount: { amount: 60_000, unit: "toman" } },
        request_id: "retry-0001",
    };

    it("sends Rial, thousandths and basis points, and says nothing was sent", async () => {
        const api = stubApi(
            { "admin.sales_invoices.store": { data: document() }, "admin.settings.sales_invoices.show": SETTINGS },
            CREATED,
        );
        const out = await runOk(salesInvoiceCreateDraft, args, makeCtx(api));
        const { client_ref: ref, ...body } = api.calls[0]!.body as Record<string, unknown>;
        expect(ref).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(body).toEqual({
            kind: "proforma",
            customer_id: 9,
            buyer: { first_name: "سارا", phone: "۰۹۱۲۱۲۳۴۵۶۷" },
            lines: [
                {
                    kind: "product",
                    product_id: 7,
                    variation_id: 70,
                    quantity_milli: 2000,
                    discount: { kind: "percent", value: 1250 },
                },
                { kind: "custom", name: "نصب", unit: "ساعت", quantity_milli: 1500, unit_price: 200_000 },
            ],
            discount: { kind: "fixed", value: 50_000 },
            shipping: { mode: "amount", amount: 600_000 },
        });
        expect(out.invoice).toMatchObject({ id: 4, number: 1024, state: "draft", lines: [{ id: 31 }, { id: 32 }] });
        expect(out.defaults).toEqual({ tax_percent: 10, prices_include_tax: false, validity_hours: 48 });
        expect(out.created).toBe(true);
        expect(out.next_step).toContain("nothing was sent");
        expect(out.__text).toContain("nothing was sent");
        expect(out.shop).toEqual({ slug: "volta", name: "ولتا" });
    });

    it("keeps one client_ref per request_id, and another connection's is its own", async () => {
        const refs: unknown[] = [];
        const api = stubApi({
            "admin.sales_invoices.store": (request: ApiRequest) => {
                refs.push((request.body as { client_ref: string }).client_ref);
                return { data: document() };
            },
            "admin.settings.sales_invoices.show": SETTINGS,
        });
        await runOk(salesInvoiceCreateDraft, args, makeCtx(api));
        await runOk(salesInvoiceCreateDraft, args, makeCtx(api));
        await runOk(salesInvoiceCreateDraft, { ...args, request_id: "retry-0002" }, makeCtx(api));
        await runOk(salesInvoiceCreateDraft, args, makeCtx(api, { ...makeGrant(), id: 8 }));
        expect(refs[1]).toBe(refs[0]);
        expect(new Set(refs).size).toBe(3);
    });

    it.each([
        ["draft", "nothing was sent to the customer"],
        ["open", "no longer a draft (open)"],
        ["paid", "no longer a draft (paid)"],
    ])("never reports an existing document (%s) as saved when the request_id was used before", async (state, next) => {
        const api = stubApi({ "admin.sales_invoices.store": { data: document({ state }) } });
        const out = await runOk(salesInvoiceCreateDraft, args, makeCtx(api));
        expect(out).toMatchObject({ created: false, defaults: null, invoice: { id: 4, state } });
        expect(out.next_step).toContain(next);
        expect(out.__text).toContain("Nothing new was saved");
        expect(out.__text).toContain("new request_id");
        expect(out.__text.includes("nothing was sent")).toBe(state === "draft");
    });

    it.each([
        ["a free row without a price", { name: "نصب", quantity: 1 }, "lines.0.unit_price"],
        ["a free row without a name", { quantity: 1, unit_price: { amount: 1, unit: "toman" } }, "lines.0.name"],
        ["a variation without its product", { variation_id: 70, quantity: 1 }, "lines.0.product_id"],
        ["a too fine quantity", { product_id: 7, quantity: 1.23456 }, "lines.0.quantity"],
        ["a too fine percent", { product_id: 7, quantity: 1, discount: { percent: 1.234 } }, "lines.0.discount.percent"],
    ])("refuses %s before calling the API", async (_name, line, field) => {
        const api = stubApi({});
        const parsed = salesInvoiceCreateDraft.input.parse({ kind: "invoice", lines: [line] });
        await expect(salesInvoiceCreateDraft.handler(parsed, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field },
        });
        expect(api.calls).toEqual([]);
    });

    it("has no way to send, text or set the internal note", () => {
        for (const extra of [{ send: true }, { sms: true }, { notes_internal: "x" }]) {
            expect(() => salesInvoiceCreateDraft.input.parse({ ...args, ...extra })).toThrow();
        }
    });
});

describe("sales_invoice_update_draft", () => {
    it("fills a kept row from the draft, so an unmentioned tax rate, unit or discount never resets", async () => {
        const api = stubApi({
            "admin.sales_invoices.show": { data: document() },
            "admin.sales_invoices.update": { data: document(), changed: true },
        });
        const lines = [
            { id: 31, quantity: 3 },
            { name: "ارسال ویژه", quantity: 1, unit_price: { amount: 5_000, unit: "toman" } },
        ];
        const out = await runOk(salesInvoiceUpdateDraft, { id: 4, lines }, makeCtx(api));
        const put = api.calls[1]!;
        expect(put).toMatchObject({ method: "PUT", path: "/api/v1/admin/sales-invoices/4" });
        expect(put.body).toEqual({
            expected_updated_at: UPDATED_AT,
            lines: [
                {
                    id: 31,
                    kind: "product",
                    name: "هدفون نوا (مشکی)",
                    sku: "HP-1",
                    unit: "عدد",
                    quantity_milli: 3000,
                    unit_price: 1_000_000,
                    discount: { kind: "percent", value: 1250 },
                    tax_rate_bp: 900,
                    note: "با گارانتی",
                },
                { kind: "custom", name: "ارسال ویژه", quantity_milli: 1000, unit_price: 50_000 },
            ],
        });
        expect(out.changed).toBe(true);
    });

    it("changes other fields without reading the draft; null clears", async () => {
        const api = stubApi({ "admin.sales_invoices.update": { data: document(), changed: false } });
        const args = { id: 4, buyer: { last_name: null }, discount: null, shipping: null, notes_customer: null };
        const out = await runOk(salesInvoiceUpdateDraft, args, makeCtx(api));
        expect(api.calls.map((call) => call.route)).toEqual(["admin.sales_invoices.update"]);
        expect(api.calls[0]!.body).toEqual({
            buyer: { last_name: null },
            discount: { kind: "none", value: 0 },
            shipping: { mode: "none" },
            notes_customer: null,
        });
        expect(out.changed).toBe(false);
        expect(out.__text).toContain("nothing changed");
    });

    it.each([
        [
            "a shop method",
            { mode: "method", method_code: "peyk", title: "پیک موتوری", amount: 300_000 },
            { mode: "method", method_code: "peyk", title: "پیک موتوری", amount: 600_000 },
        ],
        [
            "a typed title",
            { mode: "amount", method_code: null, title: "پیک موتوری", amount: 300_000 },
            { mode: "amount", title: "پیک موتوری", amount: 600_000 },
        ],
        ["no shipping yet", { mode: "none", method_code: null, title: null, amount: 0 }, { mode: "amount", amount: 600_000 }],
    ])("changes the shipping amount alone and keeps %s", async (_name, shipping, sent) => {
        const api = stubApi({
            "admin.sales_invoices.show": { data: document({ shipping }) },
            "admin.sales_invoices.update": { data: document({ shipping: { ...shipping, ...sent } }), changed: true },
        });
        const args = { id: 4, shipping: { amount: { amount: 60_000, unit: "toman" } } };
        const out = await runOk(salesInvoiceUpdateDraft, args, makeCtx(api));
        expect(api.calls[1]!.body).toEqual({ expected_updated_at: UPDATED_AT, shipping: sent });
        expect(out.invoice.shipping).toMatchObject({ mode: sent.mode, amount: { rial: 600_000 } });
        expect(out.__text).toContain("Shipping: ");
    });

    it("replaces the shipping when a title comes with the amount, without reading the draft", async () => {
        const api = stubApi({ "admin.sales_invoices.update": { data: document(), changed: true } });
        const shipping = { amount: { amount: 60_000, unit: "toman" }, title: "تیپاکس" };
        await runOk(salesInvoiceUpdateDraft, { id: 4, shipping }, makeCtx(api));
        expect(api.calls.map((call) => call.body)).toEqual([{ shipping: { mode: "amount", amount: 600_000, title: "تیپاکس" } }]);
    });

    it.each([
        ["a row the draft does not have", [{ id: 99 }], "lines.0.id"],
        ["another product on a stored row", [{ id: 31, product_id: 8 }], "lines.0.product_id"],
    ])("refuses %s", async (_name, lines, field) => {
        const api = stubApi({ "admin.sales_invoices.show": { data: document() } });
        const parsed = salesInvoiceUpdateDraft.input.parse({ id: 4, lines });
        await expect(salesInvoiceUpdateDraft.handler(parsed, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field },
        });
    });

    it.each([
        ["more rows than an answer lists", rowsLike(customRow, SHOWN_ROWS + 1)],
        [
            "rows cut by the response budget",
            rowsLike({ ...productRow, name: "ش".repeat(200), note: "ش".repeat(200) }, SHOWN_ROWS),
        ],
    ])("never replaces the rows of a draft with %s", async (_name, rows) => {
        const api = stubApi({ "admin.sales_invoices.show": { data: document({ lines: rows }) } });
        const read = await runOk(salesInvoiceGet, { id: 4 }, makeCtx(api));
        expect(read.lines_truncated).toBe(true);
        const parsed = salesInvoiceUpdateDraft.input.parse({ id: 4, lines: [{ id: 1000 }] });
        await expect(salesInvoiceUpdateDraft.handler(parsed, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "NOT_AVAILABLE_OVER_AI", field: "lines" },
        });
    });

    it.each([
        [403, "E_MCP_DRAFT_ONLY", "NOT_AVAILABLE_OVER_AI"],
        [409, "E_SALES_INVOICE_VERSION_CONFLICT", "STALE"],
    ])("maps %i %s to %s", async (status, code, mapped) => {
        const api = stubApi({
            "admin.sales_invoices.update": () => {
                throw mapApiError({ status, body: { errors: [{ code, message: "No" }] } }, { access: "read_write" });
            },
        });
        const parsed = salesInvoiceUpdateDraft.input.parse({ id: 4, notes_customer: "x" });
        await expect(salesInvoiceUpdateDraft.handler(parsed, makeCtx(api))).rejects.toMatchObject({ payload: { code: mapped } });
    });

    it("refuses an empty change, and has no kind", async () => {
        const parsed = salesInvoiceUpdateDraft.input.parse({ id: 4, updated_at: UPDATED_AT });
        await expect(salesInvoiceUpdateDraft.handler(parsed, makeCtx(stubApi({})))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT" },
        });
        expect(() => salesInvoiceUpdateDraft.input.parse({ id: 4, kind: "invoice" })).toThrow();
    });
});

describe("visibility", () => {
    it("shows staff all four, and only the reads on a read connection", () => {
        const names = (access: "read" | "read_write") =>
            toolsFor(makeGrant("staff", access))
                .filter((tool) => tool.toolset === "sales_invoices")
                .map((tool) => tool.name);
        expect(names("read_write")).toHaveLength(4);
        expect(names("read")).toEqual(["sales_invoices_list", "sales_invoice_get"]);
    });
});
