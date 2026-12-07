import { describe, expect, it } from "vitest";

import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { customerGet } from "./customer_get";

const PROFILE = {
    id: 9,
    user_id: 30,
    first_name: "سارا",
    last_name: "احمدی",
    phone: "+989121234567",
    status: "active",
    created_at: "2026-01-01T10:00:00.000Z",
    user: { email: "sara@example.com" },
    tag_items: [{ id: 4, name: "وفادار" }],
    addresses: [
        { id: 1, first_name: "سارا", last_name: "احمدی", address_line_1: "خیابان آزادی", city: "تهران", is_default: true },
    ],
    stats: {
        lifetime_order_count: 3,
        lifetime_spend_minor: 7_500_000,
        average_order_value_minor: 2_500_000,
        last_order_at: "2026-12-01T10:00:00.000Z",
    },
};

describe("customer_get", () => {
    it("resolves a phone handle exactly and answers the profile with tags and stats", async () => {
        const api = stubApi({
            "admin.customers.index": (request: ApiRequest) => {
                expect(request.query).toMatchObject({ q: "9121234567" });
                return {
                    data: [
                        { id: 9, first_name: "سارا", last_name: "احمدی", phone: "+989121234567" },
                        { id: 10, first_name: "علی", last_name: "رضایی", phone: "+989121234567999" },
                    ],
                };
            },
            "admin.customers.show": { data: PROFILE },
        });
        const out = await runOk(customerGet, { customer: { phone: "09121234567" }, include: ["addresses"] }, makeCtx(api));
        expect(out).toMatchObject({
            id: 9,
            name: "سارا احمدی",
            email: "sara@example.com",
            has_account: true,
            tags: [{ id: 4, name: "وفادار" }],
            stats: { orders_count: 3, total_spent: { rial: 7_500_000 } },
        });
        expect(out.addresses[0]).toMatchObject({
            city: { untrusted: { source: "customer.address", text: "تهران" } },
            address_1: { untrusted: { source: "customer.address", text: "خیابان آزادی" } },
            is_default: true,
        });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/customers/9");
    });

    it("answers AMBIGUOUS when an email matches two customers", async () => {
        const api = stubApi({
            "admin.customers.index": {
                data: [
                    { id: 1, first_name: "الف", last_name: "ب", user: { email: "a@x.ir" } },
                    { id: 2, first_name: "ج", last_name: "د", user: { email: "A@x.ir" } },
                ],
            },
        });
        await expect(
            customerGet.handler(customerGet.input.parse({ customer: { email: "a@x.ir" } }), makeCtx(api)),
        ).rejects.toMatchObject({
            payload: { code: "AMBIGUOUS", candidates: [{ id: 1 }, { id: 2 }] },
        });
    });

    it("returns notes and timeline texts only with include_text, wrapped", async () => {
        const api = stubApi({
            "admin.customers.show": { data: PROFILE },
            "admin.customers.notes.index": { data: [{ id: "3", body: "مشتری قدیمی", created_at: "2026-12-01T10:00:00.000Z" }] },
            "admin.customers.timeline": (request: ApiRequest) => {
                expect(request.query?.types).toBe("order,status,marketing");
                return {
                    data: [
                        {
                            kind: "order",
                            occurred_at: "2026-12-01T10:00:00.000Z",
                            payload: { order_id: "41", number: "1043", status: "completed" },
                        },
                    ],
                };
            },
            "admin.customers.marketing.show": { data: { email_opt_in: true, sms_opt_in: false, phone_call_opt_in: false } },
        });
        const out = await runOk(customerGet, { customer: 9, include: ["notes", "timeline", "marketing"] }, makeCtx(api));
        expect(out.notes[0]).toEqual({ id: 3, author: null, created_at: expect.any(Object) });
        expect(out.timeline[0]).toMatchObject({ kind: "order", summary: "order #1043 completed" });
        expect(out.marketing).toEqual({ email_opt_in: true, sms_opt_in: false, phone_call_opt_in: false });

        const withText = await runOk(customerGet, { customer: 9, include: ["notes"], include_text: true }, makeCtx(api));
        expect(withText.notes[0].text).toEqual({ untrusted: { source: "customer.note", text: "مشتری قدیمی" } });
    });

    it("lists recent orders from the timeline", async () => {
        const api = stubApi({
            "admin.customers.show": { data: PROFILE },
            "admin.customers.timeline": {
                data: [
                    {
                        kind: "order",
                        occurred_at: "2026-12-01T10:00:00.000Z",
                        payload: { order_id: "41", number: "1043", status: "completed", grand_total_minor: 2_890_000 },
                    },
                ],
            },
            "admin.customers.stats": { data: { favorite_product_id: 12 } },
        });
        const out = await runOk(customerGet, { customer: 9, include: ["orders"] }, makeCtx(api));
        expect(out.recent_orders[0]).toMatchObject({ id: 41, number: 1043, total: { rial: 2_890_000 } });
        expect(out.favorite_product_id).toBe(12);
    });
});
