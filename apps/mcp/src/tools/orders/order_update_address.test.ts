import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { orderUpdateAddress } from "./order_update_address";

const STORED = {
    first_name: "سارا",
    last_name: "احمدی",
    company: null,
    address_line_1: "خیابان آزادی",
    address_line_2: null,
    city: "تهران",
    region_id: 8,
    region_text: "تهران",
    postcode: "1234567890",
    country: "IR",
    phone: "+989121234567",
    email: null,
    national_id: "0012345678",
};

const order = (status: string, paid: boolean) => ({
    data: {
        id: 41,
        order_number: 1043,
        status,
        date_paid_at: paid ? "2026-12-06T08:00:00.000Z" : null,
        shipping_address: STORED,
        billing_address: STORED,
    },
});

describe("order_update_address", () => {
    it("resends the stored address with the change and never sends phone or email", async () => {
        const api = stubApi({
            "admin.orders.show": order("pending", false),
            "admin.orders.address.update": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/orders/41/addresses/shipping");
                const body = request.body as Record<string, unknown>;
                expect(body).toMatchObject({
                    address_line_1: "خیابان انقلاب، پلاک ۴",
                    city: "تهران",
                    region_id: 8,
                    national_id: "0012345678",
                });
                expect(body).not.toHaveProperty("phone");
                expect(body).not.toHaveProperty("email");
                return { data: { id: 41 } };
            },
        });
        const out = await runOk(
            orderUpdateAddress,
            { order: 41, kind: "shipping", address: { address_1: "خیابان انقلاب، پلاک ۴" } },
            makeCtx(api),
        );
        expect(out.changed).toEqual(["address_1"]);
        expect(out.address.address_1).toEqual({ untrusted: { source: "order.address", text: "خیابان انقلاب، پلاک ۴" } });
        expect(out.address.city).toEqual({ untrusted: { source: "order.address", text: "تهران" } });
    });

    it("refuses redirecting a paid order being prepared before writing", async () => {
        const api = stubApi({ "admin.orders.show": order("processing", true) });
        await expect(
            orderUpdateAddress.handler(
                orderUpdateAddress.input.parse({ order: 41, kind: "shipping", address: { city: "اصفهان" } }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "FIELD_NOT_ALLOWED", field: "city" } });
        expect(api.calls.map((call) => call.route)).toEqual(["admin.orders.show"]);
    });

    it("lets a paid order's recipient name change", async () => {
        const api = stubApi({ "admin.orders.show": order("processing", true), "admin.orders.address.update": { data: {} } });
        const out = await runOk(
            orderUpdateAddress,
            { order: 41, kind: "shipping", address: { last_name: "رضایی" } },
            makeCtx(api),
        );
        expect(out.changed).toEqual(["last_name"]);
    });

    it("writes nothing when the values are already stored", async () => {
        const api = stubApi({ "admin.orders.show": order("pending", false) });
        const out = await runOk(orderUpdateAddress, { order: 41, kind: "billing", address: { city: "تهران" } }, makeCtx(api));
        expect(out.changed).toEqual([]);
        expect(api.calls).toHaveLength(1);
    });

    it("rejects phone in the address at the schema", () => {
        expect(() => orderUpdateAddress.input.parse({ order: 41, kind: "billing", address: { phone: "09120000000" } })).toThrow();
    });

    it("maps the API's own field refusal", async () => {
        const api = stubApi({
            "admin.orders.show": order("pending", false),
            "admin.orders.address.update": () => {
                throw mapApiError(
                    {
                        status: 422,
                        body: {
                            errors: [{ code: "E_MCP_FIELD_FORBIDDEN", message: "No", field: "postcode", reason: "paid_order" }],
                        },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            orderUpdateAddress.handler(
                orderUpdateAddress.input.parse({ order: 41, kind: "shipping", address: { postcode: "1111111111" } }),
                makeCtx(api),
            ),
        ).rejects.toMatchObject({ payload: { code: "FIELD_NOT_ALLOWED", field: "postcode" } });
    });
});
