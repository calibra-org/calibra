import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { CONTEXT, makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { customersSearch } from "./customers_search";

const CONTEXT_WITH_BUDGET = { ...CONTEXT, budgets_today: { customer_rows_per_day: { used: 100, limit: 500 } } };

const customer = (id: number) => ({
    id,
    first_name: "سارا",
    last_name: "احمدی",
    phone: "+989121234567",
    status: "suspended",
    tags: ["وفادار"],
    lifetime_order_count: 3,
    lifetime_spend_minor: 7_500_000,
    last_order_at: "2026-12-01T10:00:00.000Z",
    user: { email: "sara@example.com" },
});

describe("customers_search", () => {
    it("searches a mobile by its national digits and answers contact details and the rows left", async () => {
        const api = stubApi({
            "admin.customers.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({
                    q: "9121234567",
                    tags: "وفادار",
                    with_orders: true,
                    include_stats: true,
                    "filter[]": ["status:eq:suspended"],
                    limit: 20,
                });
                return { data: [customer(9)], meta: { page: 1, limit: 20, total: 1, lastPage: 1 } };
            },
        });
        const out = await runOk(
            customersSearch,
            { query: "۰۹۱۲ ۱۲۳ ۴۵۶۷", tags: ["وفادار"], status: "blocked", has_orders: true },
            makeCtx(api, undefined, CONTEXT_WITH_BUDGET),
        );
        expect(out.items[0]).toMatchObject({
            id: 9,
            name: "سارا احمدی",
            phone: "+989121234567",
            email: "sara@example.com",
            status: "blocked",
            orders_count: 3,
            total_spent: { rial: 7_500_000 },
        });
        expect(out.rows_left_today).toBe(399);
    });

    it("stops paging when the API clamped the page to the budget", async () => {
        const api = stubApi({
            "admin.customers.index": { data: [customer(1), customer(2)], meta: { page: 1, limit: 2, total: 80, lastPage: 40 } },
        });
        const out = await runOk(customersSearch, { limit: 50 }, makeCtx(api, undefined, CONTEXT_WITH_BUDGET));
        expect(out.next_cursor).toBeNull();
        expect(out.hint).toContain("customers_export_preview");
    });

    it("caps limit at 50", () => {
        expect(() => customersSearch.input.parse({ limit: 51 })).toThrow();
    });

    it("maps the exhausted daily budget to BUDGET_EXCEEDED", async () => {
        const api = stubApi({
            "admin.customers.index": () => {
                throw mapApiError(
                    {
                        status: 409,
                        body: {
                            errors: [
                                {
                                    code: "E_AI_BUDGET_EXCEEDED",
                                    message: "سقف",
                                    metric: "customer_rows_per_day",
                                    approvable: false,
                                },
                            ],
                        },
                    },
                    { access: "read" },
                );
            },
        });
        await expect(customersSearch.handler(customersSearch.input.parse({}), makeCtx(api))).rejects.toMatchObject({
            payload: { code: "BUDGET_EXCEEDED", field: "customer_rows_per_day" },
        });
    });
});
