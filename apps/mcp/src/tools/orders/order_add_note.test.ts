import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { orderAddNote } from "./order_add_note";
import { ORDER_EDGES } from "./shared";

describe("order_add_note", () => {
    it("adds an internal note and answers its id and date", async () => {
        const api = stubApi({
            "admin.orders.notes.store": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/orders/41/notes");
                expect(request.body).toEqual({ body: "بسته دوبار چک شد", visibility: "internal" });
                return { data: { id: 7, created_at: "2026-12-07T06:30:00.000Z" } };
            },
        });
        const out = await runOk(orderAddNote, { order: 41, note: "بسته دوبار چک شد", request_id: "note-abc-123" }, makeCtx(api));
        expect(out.note).toMatchObject({ id: 7, created_at: { jalali: "1405-09-16" } });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/orders/41");
    });

    it("maps a missing order to NOT_FOUND", async () => {
        const api = stubApi({
            "admin.orders.notes.store": () => {
                throw mapApiError(
                    { status: 404, body: { errors: [{ code: "E_NOT_FOUND", message: "Order not found" }] } },
                    { access: "read_write" },
                );
            },
        });
        await expect(orderAddNote.handler(orderAddNote.input.parse({ order: 9, note: "x" }), makeCtx(api))).rejects.toMatchObject(
            {
                payload: { code: "NOT_FOUND" },
            },
        );
    });
});

describe("order transitions mirror", () => {
    it("matches the API's ORDER_TRANSITIONS for the settable statuses", () => {
        const source = readFileSync(fileURLToPath(new URL("../../../../api/app/enums/order_status.ts", import.meta.url)), "utf8");
        const snake = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
        const edges = [...source.matchAll(/from: OrderStatus\.(\w+),\s*to: OrderStatus\.(\w+)/g)]
            .map((match) => [snake(match[1]!), snake(match[2]!)] as const)
            .filter(([, to]) => ["processing", "on_hold", "completed", "cancelled"].includes(to));
        expect(edges.map((edge) => edge.join("→")).sort()).toEqual(ORDER_EDGES.map((edge) => edge.join("→")).sort());
    });
});
