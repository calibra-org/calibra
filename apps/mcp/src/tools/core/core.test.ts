import { describe, expect, it } from "vitest";

import { toolError } from "../../api/errors";
import { makeCtx, makeGrant, runOk, stubApi } from "../../testing/fixtures";
import { fetchShopContext } from "../shop_context";

import { matchRank, search } from "./search";
import { sendFeedback } from "./send_feedback";
import { shopOverview } from "./shop_overview";

const CONTEXT_ROUTE = "admin.mcp.context";

describe("shop_overview", () => {
    const routes = (
        context: unknown = {
            data: {
                shop: { name: "ولتا", storefront_url: "https://volta.raayti.com" },
                member: { name: "Sara" },
                datetime: { timezone: "Asia/Tehran", now: "2026-12-07T06:30:00Z" },
                budgets_today: { customer_rows: { used: 3, limit: 500 } },
            },
        },
    ) => ({
        [CONTEXT_ROUTE]: context,
        "admin.reports.dashboard": {
            data: { kpis: { orders_today: { value: 12 }, revenue_today: { value: 45_000_000 } }, low_stock_bestsellers: 2 },
        },
        "admin.orders.counts": { data: { pending: 3, processing: 4, on_hold: 1, completed: 90 } },
    });

    it("answers the shop, the member, the clock in Jalali and today's numbers", async () => {
        const api = stubApi(routes());
        const ctx = makeCtx(api);
        ctx.shopContext = () => fetchShopContext(api);
        const out = await runOk(shopOverview, {}, ctx);
        expect(out.shop).toEqual({ slug: "volta", name: "ولتا", storefront_url: "https://volta.raayti.com" });
        expect(out.member).toEqual({ name: "Sara", role: "owner" });
        expect(out.today).toMatchObject({ orders: 12, revenue: { rial: 45_000_000, toman: 4_500_000 } });
        expect(out.open_orders).toEqual({ to_fulfil: 5, awaiting_payment: 3 });
        expect(out.low_stock_bestsellers).toBe(2);
        expect(out.__text).toContain("5 orders to fulfil");
        expect(out.__text).toContain("3 awaiting payment");
        expect(out.budgets_today).toEqual({ customer_rows: { used: 3, limit: 500 } });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/dashboard");
        expect(out.__text).toContain("ولتا");
    });

    it("still answers when the context endpoint is not available yet (default conventions)", async () => {
        const api = stubApi({
            ...routes(),
            [CONTEXT_ROUTE]: () => {
                throw toolError("NOT_AVAILABLE_OVER_AI", "Not implemented");
            },
        });
        const ctx = makeCtx(api);
        ctx.shopContext = () => fetchShopContext(api);
        const out = await runOk(shopOverview, {}, ctx);
        expect(out.timezone).toBe("Asia/Tehran");
        expect(out.shop.name).toBe("ولتا");
    });

    it("skips numbers the role cannot see without failing", async () => {
        const grant = makeGrant("staff");
        grant.capabilities = new Set(["catalog.manage"]);
        const api = stubApi(routes());
        const out = await runOk(shopOverview, {}, makeCtx(api, grant));
        expect(out.today).toEqual({ orders: null, revenue: null });
        expect(out.open_orders).toEqual({ to_fulfil: null, awaiting_payment: null });
        expect(out.low_stock_bestsellers).toBeNull();
        expect(api.calls.map((call) => call.route)).not.toContain("admin.orders.counts");
    });
});

describe("search", () => {
    const routes = {
        "admin.links.search": {
            data: {
                results: [
                    { kind: "product", label: "کیف چرمی", secondary: "SKU-1", link: { id: 4 } },
                    { kind: "category", label: "کیف", link: { id: 9 } },
                    { kind: "collection", label: "x", link: { id: 1 } },
                ],
            },
        },
        "admin.orders.index": {
            data: [{ id: 55, order_number: 1042, status: "processing", customer_name: "Ali" }],
            meta: { total: 1, lastPage: 1 },
        },
        "admin.customers.index": {
            data: [{ id: 8, first_name: "کیف", last_name: "فروش", phone: "09121234567" }],
            meta: { total: 1 },
        },
        "admin.coupons.index": { data: [] },
    };

    it("ranks exact matches first and links each hit to the dashboard", async () => {
        const out = await runOk(search, { query: "كيف" }, makeCtx(stubApi(routes)));
        expect(out.results.map((hit: { type: string; id: number }) => `${hit.type}:${hit.id}`)).toEqual([
            "category:9",
            "product:4",
            "customer:8",
        ]);
        expect(out.results[1].admin_url).toBe("https://dashboard.raayti.test/volta/products/4");
        expect(out.truncated).toBe(false);
    });

    it("looks an order up by number only when the query is a number", async () => {
        const api = stubApi(routes);
        const out = await runOk(search, { query: "۱۰۴۲", types: ["order"] }, makeCtx(api));
        expect(out.results).toEqual([expect.objectContaining({ type: "order", id: 55, title: "#1042" })]);
        expect(api.calls[0]!.query).toMatchObject({ "filter[]": ["order_number:eq:1042"] });
        const words = stubApi(routes);
        await runOk(search, { query: "کیف", types: ["order"] }, makeCtx(words));
        expect(words.calls).toEqual([]);
    });

    it("reports a part the API refused instead of failing the whole search", async () => {
        const api = stubApi({
            ...routes,
            "admin.customers.index": () => {
                throw toolError("BUDGET_EXCEEDED", "Over the daily customer rows");
            },
        });
        const out = await runOk(search, { query: "کیف" }, makeCtx(api));
        expect(out.skipped).toEqual([expect.objectContaining({ type: "customer", code: "BUDGET_EXCEEDED" })]);
        expect(out.results.length).toBeGreaterThan(0);
    });

    it("never calls parts the role cannot see", async () => {
        const grant = makeGrant("staff");
        grant.capabilities = new Set(["catalog.manage"]);
        const api = stubApi(routes);
        await runOk(search, { query: "کیف" }, makeCtx(api, grant));
        expect(api.calls.map((call) => call.route)).toEqual(["admin.links.search"]);
    });

    it.each([
        ["کیف", "کیف", 0],
        ["کیف", "کیف چرمی", 1],
        ["چرم", "کیف چرمی", 2],
        ["چرمی کیف", "کیف دستی چرمی", 3],
        ["کفش", "کیف", 4],
    ])("ranks %s in %s as %d", (query, title, rank) => {
        expect(matchRank(query, title)).toBe(rank);
    });
});

describe("send_feedback", () => {
    it("posts the feedback and confirms", async () => {
        const api = stubApi({ "admin.mcp.feedback.store": { data: { id: 1 } } });
        const out = await runOk(
            sendFeedback,
            { tool: "report_run", sentiment: "negative", text: "No profit report." },
            makeCtx(api),
        );
        expect(out.received).toBe(true);
        expect(api.calls[0]).toMatchObject({
            method: "POST",
            body: { tool: "report_run", sentiment: "negative", text: "No profit report." },
        });
    });

    it("refuses an empty text or an unknown key", () => {
        expect(sendFeedback.input.safeParse({ sentiment: "neutral", text: " " }).success).toBe(false);
        expect(sendFeedback.input.safeParse({ sentiment: "neutral", text: "x", email: "a@b.c" }).success).toBe(false);
    });
});
