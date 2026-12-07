import { describe, expect, it } from "vitest";

import { ToolError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import { readShopContext } from "../shop_context";

import { orderListQuery, ordersSearch } from "./orders_search";

const CONTEXT = readShopContext({ datetime: { timezone: "Asia/Tehran", now: "2026-12-07T06:30:00.000Z" } });

const order = {
    id: 55,
    order_number: 1042,
    status: "processing",
    date_paid_at: "2026-12-06T08:00:00.000Z",
    grand_total: 25_000_000,
    customer_id: 8,
    customer: { id: 8, first_name: "علی", last_name: "رضایی", email: "ali@example.com", phone: "09121234567" },
    shipping_city: "تهران",
    shipping_province: { id: 8, country_code: "IR", code: "IR-24", name: "تهران" },
    item_count: 2,
    customer_note: "لطفا زنگ بزنید",
    created_at: "2026-12-06T07:00:00.000Z",
};

describe("orders_search params", () => {
    const parse = (args: unknown) => orderListQuery(ordersSearch.input.parse(args), CONTEXT);

    it("matches a numeric query as an order number and a phone through q", () => {
        expect(parse({ query: "#۱۰۴۲" })).toMatchObject({ q: undefined, "filter[]": ["order_number:eq:1042"] });
        expect(parse({ query: "+989121234567" })).toMatchObject({ q: "09121234567" });
        expect(parse({ query: "ali@example.com" })).toMatchObject({ q: "ali@example.com" });
    });

    it("maps status, paid, customer, totals and sort", () => {
        expect(
            parse({
                status: ["processing", "on_hold"],
                paid: false,
                customer_id: 8,
                total_min: { amount: 1_000_000, unit: "toman" },
                sort: "total_desc",
            }),
        ).toEqual({
            q: undefined,
            province: undefined,
            "filter[]": ["status:in:processing,on_hold", "date_paid_at:isnull", "customer_id:eq:8", "grand_total:gte:10000000"],
            "sort[]": ["grand_total:desc"],
        });
    });

    it("passes a province name or code through for the API to resolve", () => {
        expect(parse({ province: "استان اصفهان" })).toMatchObject({ province: "استان اصفهان" });
        expect(parse({ province: "IR-24" })).toMatchObject({ province: "IR-24" });
    });

    it("turns a period preset into shop-zone instants", () => {
        expect(parse({ period: "today" })["filter[]"]).toEqual([
            "created_at:gte:2026-12-06T20:30:00.000Z",
            "created_at:lte:2026-12-07T20:29:59.999Z",
        ]);
        expect(parse({ created_from: "1405-09-01" })["filter[]"]).toEqual(["created_at:gte:2026-11-21T20:30:00.000Z"]);
    });

    it("refuses a period together with explicit bounds", () => {
        expect(() => parse({ period: "today", created_from: "2026-12-01" })).toThrow(ToolError);
    });
});

describe("orders_search", () => {
    it("returns rows with a customer stub only, money, Jalali dates and counts by status", async () => {
        const api = stubApi({
            "admin.orders.index": { data: [order], meta: { total: 1, lastPage: 1 } },
            "admin.orders.counts": { data: { processing: 4, on_hold: 1, completed: "90" } },
        });
        const out = await runOk(ordersSearch, { status: ["processing"] }, makeCtx(api));
        expect(out.items[0]).toEqual({
            id: 55,
            number: 1042,
            status: "processing",
            paid: true,
            total: expect.objectContaining({ rial: 25_000_000, toman: 2_500_000 }),
            customer: { id: 8, name: "علی رضایی" },
            city: "تهران",
            province: "تهران",
            items_count: 2,
            created_at: expect.objectContaining({ jalali: "1405-09-15" }),
            has_note: true,
            admin_url: "https://dashboard.raayti.test/volta/orders/55",
        });
        expect(JSON.stringify(out)).not.toContain("ali@example.com");
        expect(JSON.stringify(out)).not.toContain("09121234567");
        expect(out.counts_by_status).toEqual({ processing: 4, on_hold: 1, completed: 90 });
        expect(out.next_cursor).toBeNull();
    });

    it("answers no province when the API sends none", async () => {
        const api = stubApi({
            "admin.orders.index": { data: [{ ...order, shipping_province: null }], meta: { total: 1 } },
            "admin.orders.counts": { data: {} },
        });
        const out = await runOk(ordersSearch, {}, makeCtx(api));
        expect(out.items[0]!.province).toBeNull();
    });

    it("still lists orders when the counts call fails", async () => {
        const api = stubApi({
            "admin.orders.index": { data: [], meta: { total: 0 } },
            "admin.orders.counts": () => {
                throw new ToolError({ code: "UPSTREAM_ERROR", message: "down", fix: "retry", retryable: true });
            },
        });
        const out = await runOk(ordersSearch, {}, makeCtx(api));
        expect(out.counts_by_status).toBeNull();
        expect(out.__text).toContain("No orders match.");
    });
});
