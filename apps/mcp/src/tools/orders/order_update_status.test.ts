import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { orderUpdateStatus } from "./order_update_status";

const listRow = (status: string, paid: boolean, method = "zarinpal") => ({
    data: [
        {
            id: 41,
            order_number: 1043,
            status,
            date_paid_at: paid ? "2026-12-06T08:00:00.000Z" : null,
            payment_method_code: method,
        },
    ],
});

describe("order_update_status", () => {
    it("moves a pending order on hold and answers the transition", async () => {
        const api = stubApi({
            "admin.orders.index": listRow("pending", false),
            "admin.orders.status": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/orders/41/status");
                expect(request.body).toEqual({ to_status: "on_hold", reason: "منتظر موجودی" });
                return { data: { id: 41, order_number: 1043, status: "on_hold" } };
            },
        });
        const out = await runOk(
            orderUpdateStatus,
            { order: 41, action: "set_status", to_status: "on_hold", reason: "منتظر موجودی" },
            makeCtx(api),
        );
        expect(out.transition).toEqual({ from: "pending", to: "on_hold" });
        expect(out.shop).toEqual({ slug: "volta", name: "ولتا" });
    });

    it("refuses cancelling a paid order as PHASE_2 before any write", async () => {
        const api = stubApi({ "admin.orders.index": listRow("processing", true) });
        await expect(
            orderUpdateStatus.handler(
                orderUpdateStatus.input.parse({ order: 41, action: "set_status", to_status: "cancelled" }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "PHASE_2", admin_url: "https://dashboard.raayti.test/volta/orders/41" } });
        expect(api.calls.map((call) => call.route)).toEqual(["admin.orders.index"]);
    });

    it("sends an unpaid order to the dashboard to be marked paid", async () => {
        const api = stubApi({ "admin.orders.index": listRow("on_hold", false) });
        await expect(
            orderUpdateStatus.handler(
                orderUpdateStatus.input.parse({ order: 41, action: "set_status", to_status: "processing" }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "NOT_AVAILABLE_OVER_AI" } });
    });

    it("refuses an illegal move with the open ones in the fix", async () => {
        const api = stubApi({ "admin.orders.index": listRow("completed", true) });
        await expect(
            orderUpdateStatus.handler(
                orderUpdateStatus.input.parse({ order: 41, action: "set_status", to_status: "on_hold" }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "INVALID_INPUT", field: "to_status" } });
    });

    it("marks shipped with the carrier's code and the tracking number", async () => {
        const api = stubApi({
            "admin.orders.index": listRow("processing", true),
            "admin.shippingCarriers.index": {
                data: [
                    { code: "post", name: { fa: "پست", en: "Post" } },
                    { code: "tipax", name: { fa: "تیپاکس", en: "Tipax" } },
                ],
            },
            "admin.orders.markShipped": (request: ApiRequest) => {
                expect(request.body).toEqual({ notify_customer: true, carrier: "tipax", tracking_number: "TPX-12345" });
                return {
                    data: { id: 41, status: "completed", shipping_info: { carrier: "tipax", tracking_number: "TPX-12345" } },
                };
            },
        });
        const out = await runOk(
            orderUpdateStatus,
            { order: { number: 1043 }, action: "mark_shipped", carrier: "تیپاکس", tracking_number: "TPX-12345" },
            makeCtx(api),
        );
        expect(out.transition).toEqual({ from: "processing", to: "completed" });
        expect(out.shipment).toEqual({ carrier: "tipax", tracking_number: "TPX-12345" });
    });

    it("rejects a tracking number outside the pattern at the schema", () => {
        expect(() =>
            orderUpdateStatus.input.parse({ order: 41, action: "mark_shipped", tracking_number: "https://x.ir/t?1" }),
        ).toThrow();
    });

    it("maps the API's phase-2 refusal to PHASE_2", async () => {
        const api = stubApi({
            "admin.orders.index": listRow("pending", false),
            "admin.orders.status": () => {
                throw mapApiError(
                    {
                        status: 422,
                        body: {
                            errors: [{ code: "E_MCP_FIELD_FORBIDDEN", message: "No", field: "to_status", reason: "phase_2" }],
                        },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            orderUpdateStatus.handler(
                orderUpdateStatus.input.parse({ order: 41, action: "set_status", to_status: "cancelled" }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "PHASE_2" } });
    });
});
