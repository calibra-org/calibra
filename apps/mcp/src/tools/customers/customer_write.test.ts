import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { customerCreate } from "./customer_create";
import { customerUpdate } from "./customer_update";

describe("customer_create", () => {
    it("creates a guest, then tags it and adds a note, each with its own operation index", async () => {
        const api = stubApi({
            "admin.customers.store": (request: ApiRequest) => {
                expect(request.body).toEqual({ first_name: "سارا", last_name: "احمدی", phone: "09121234567" });
                return { data: { id: 9, first_name: "سارا", last_name: "احمدی" } };
            },
            "admin.customers.tags.attach": (request: ApiRequest) => ({
                data: { id: 4, name: (request.body as { tag: string }).tag },
            }),
            "admin.customers.notes.store": { data: { id: "5" } },
        });
        const out = await runOk(
            customerCreate,
            { first_name: "سارا", last_name: "احمدی", phone: "09121234567", tags: ["عمده", "وفادار"], note: "از نمایشگاه" },
            makeCtx(api),
        );
        expect(out).toMatchObject({ customer: { id: 9, name: "سارا احمدی" }, tags: ["عمده", "وفادار"], note_id: 5 });
        expect(api.calls.map((call) => call.operationIndex ?? 0)).toEqual([0, 1, 2, 3]);
    });

    it("has no email or password input", () => {
        expect(() => customerCreate.input.parse({ first_name: "a", last_name: "b", email: "a@b.ir" })).toThrow();
    });

    it("maps a field refusal", async () => {
        const api = stubApi({
            "admin.customers.store": () => {
                throw mapApiError(
                    { status: 422, body: { errors: [{ code: "E_MCP_FIELD_FORBIDDEN", message: "No", field: "email" }] } },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            customerCreate.handler(customerCreate.input.parse({ first_name: "a", last_name: "b" }), makeCtx(api)),
        ).rejects.toMatchObject({ payload: { code: "FIELD_NOT_ALLOWED", field: "email" } });
    });
});

describe("customer_update", () => {
    it("renames, tags, untags, notes and blocks in order", async () => {
        const api = stubApi({
            "admin.customers.update": (request: ApiRequest) => {
                expect(request.method).toBe("PUT");
                expect(request.body).toEqual({ last_name: "رضایی" });
                return { data: { id: 9, first_name: "سارا", last_name: "رضایی", status: "active" } };
            },
            "admin.customers.tags.attach": { data: { id: 4, name: "عمده" } },
            "admin.customers.tags.detach": null,
            "admin.customers.notes.store": { data: { id: 5 } },
            "admin.customers.status.update": (request: ApiRequest) => {
                expect(request.body).toEqual({ status: "suspended", reason: "سفارش‌های جعلی" });
                return { data: { from_status: "active", to_status: "suspended" } };
            },
        });
        const out = await runOk(
            customerUpdate,
            {
                customer: 9,
                changes: { last_name: "رضایی" },
                tags_add: ["عمده"],
                tags_remove: [3],
                add_note: "تماس گرفته شد",
                status: "blocked",
                status_reason: "سفارش‌های جعلی",
            },
            makeCtx(api),
        );
        expect(out.changed).toEqual(["last_name", "tag+عمده", "tag-3", "note", "status"]);
        expect(out.customer).toEqual({ id: 9, name: "سارا رضایی", status: "blocked" });
        expect(api.calls.map((call) => call.operationIndex)).toEqual([0, 1, 2, 3, 4]);
        expect(api.calls[2]!.path).toBe("/api/v1/admin/customers/9/tags/3");
    });

    it("has no phone or email change", () => {
        expect(() => customerUpdate.input.parse({ customer: 9, changes: { phone: "09120000000" } })).toThrow();
    });

    it("refuses an empty update", async () => {
        const api = stubApi({});
        await expect(customerUpdate.handler(customerUpdate.input.parse({ customer: 9 }), makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT" },
        });
    });
});
