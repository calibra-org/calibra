import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, makeGrant, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { destructivePreview } from "./destructive_preview";
import { settingsGet } from "./settings_get";
import { diffValues, settingsUpdate } from "./settings_update";
import { shippingTaxUpdate } from "./shipping_tax_update";

describe("settings_get", () => {
    it("reads a staff-readable group through its literal route", async () => {
        const api = stubApi({
            "admin.settings.groups.products.show": {
                data: { group: "products", values: { reviews_enabled: true, weight_unit: "g" } },
            },
        });
        const out = await runOk(settingsGet, { area: "products" }, makeCtx(api, makeGrant("staff")));
        expect(out).toMatchObject({ area: "products", values: { reviews_enabled: true, weight_unit: "g" } });
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/settings/products");
    });

    it("needs settings.manage for the managed groups", async () => {
        await expect(settingsGet.handler({ area: "returns" }, makeCtx(stubApi({}), makeGrant("staff")))).rejects.toMatchObject({
            payload: { code: "ROLE_REQUIRED", required_role: "admin" },
        });
        const api = stubApi({
            "admin.settings.groups.show": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/settings/returns");
                return { data: { group: "returns", values: { window_days: 7 } } };
            },
        });
        expect(await runOk(settingsGet, { area: "returns" }, makeCtx(api))).toMatchObject({ values: { window_days: 7 } });
    });

    it("reads shipping zones with their methods, the methods and the calendar", async () => {
        const api = stubApi({
            "admin.shippingZones.index": { data: [{ id: 1, name: "تهران" }], meta: { total: 1 } },
            "admin.shippingZoneMethods.index": (request: ApiRequest) => {
                expect(request.path).toBe("/api/v1/admin/shipping-zones/1/methods");
                return { data: [{ id: 10, method_id: 2, settings: { cost: 500_000, taxable: false } }] };
            },
            "admin.shippingMethods.index": { data: [{ id: 2, title_default: "پیک" }], meta: { total: 1 } },
            "admin.shippingCalendar.show": { data: { working_days: [6, 7, 1, 2, 3], holidays: [] } },
        });
        const out = await runOk(settingsGet, { area: "shipping" }, makeCtx(api));
        expect(out.zones[0]).toMatchObject({ id: 1, name: "تهران", methods: [{ id: 10 }] });
        expect(out.zones[0].methods[0].settings).toEqual({
            cost: { rial: 500_000, toman: 50_000, display: expect.any(String) },
            taxable: false,
        });
        expect(out.calendar).toEqual({ working_days: [6, 7, 1, 2, 3], holidays: [] });
        expect(out.__text).toContain("1 shipping zone(s)");
    });
});

describe("settings_update", () => {
    it("patches a registry group with { values } and reports from → to", async () => {
        let stored = { window_days: 7, restocking_fee: 0 };
        const api = stubApi({
            "admin.settings.groups.show": () => ({ data: { group: "returns", values: stored } }),
            "admin.settings.groups.update": (request: ApiRequest) => {
                expect(request).toMatchObject({
                    method: "PATCH",
                    path: "/api/v1/admin/settings/returns",
                    body: { values: { window_days: 14 } },
                });
                stored = { ...stored, window_days: 14 };
                return { data: { group: "returns", values: stored } };
            },
        });
        const out = await runOk(settingsUpdate, { area: "returns", values: { window_days: 14 } }, makeCtx(api));
        expect(out.changed).toEqual({ window_days: { from: 7, to: 14 } });
    });

    it("patches general with the nested body and diffs one level deep", async () => {
        const before = { store_address: { city: "تهران", postcode: "1" } };
        const api = stubApi({
            "admin.settings.general.show": { data: before },
            "admin.settings.general.update": (request: ApiRequest) => {
                expect(request.body).toEqual({ store_address: { city: "اصفهان" } });
                return { data: { store_address: { city: "اصفهان", postcode: "1" } } };
            },
        });
        const out = await runOk(settingsUpdate, { area: "general", values: { store_address: { city: "اصفهان" } } }, makeCtx(api));
        expect(out.changed).toEqual({ "store_address.city": { from: "تهران", to: "اصفهان" } });
        expect(diffValues({ a: 1 }, { a: 1 }, ["a"])).toEqual({});
    });

    it("refuses unknown keys before writing and passes the API's field refusal through", async () => {
        const api = stubApi({ "admin.settings.groups.show": { data: { values: { window_days: 7 } } } });
        await expect(settingsUpdate.handler({ area: "returns", values: { nope: 1 } }, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "values.nope" },
        });
        expect(api.calls).toHaveLength(1);
        const refused = stubApi({
            "admin.settings.general.show": { data: {} },
            "admin.settings.general.update": () => {
                throw mapApiError(
                    {
                        status: 422,
                        body: { errors: [{ code: "E_MCP_FIELD_FORBIDDEN", field: "currency", reason: "dashboard_only" }] },
                    },
                    { access: "read_write" },
                );
            },
        });
        await expect(
            settingsUpdate.handler({ area: "general", values: { currency: { code: "USD" } } }, makeCtx(refused)),
        ).rejects.toMatchObject({
            payload: { code: "FIELD_NOT_ALLOWED", field: "currency" },
        });
    });
});

describe("shipping_tax_update", () => {
    it("creates a zone method under its zone and previews a delivery estimate", async () => {
        const api = stubApi({
            "admin.shippingZoneMethods.store": (request: ApiRequest) => {
                expect(request).toMatchObject({
                    method: "POST",
                    path: "/api/v1/admin/shipping-zones/1/methods",
                    body: { method_id: 2, settings: { cost: 500_000, taxable: true } },
                });
                return { data: { id: 11, method_id: 2, title_override: "پیک فوری", settings: { cost: 500_000, taxable: true } } };
            },
            "admin.shippingMethods.estimatePreview": (request: ApiRequest) => {
                expect(request.operationIndex).toBe(1);
                return { data: { dispatch_date: "2026-12-08", estimated_delivery: { from: "2026-12-09", to: "2026-12-10" } } };
            },
        });
        const out = await runOk(
            shippingTaxUpdate,
            {
                entity: "zone_method",
                op: "create",
                zone_id: 1,
                data: { method_id: 2, settings: { cost: { amount: 50_000, unit: "toman" }, taxable: true } },
                estimate_preview: { delivery_mode: "standard", handling_days: 1 },
            },
            makeCtx(api),
        );
        expect(out).toMatchObject({
            entity: "zone_method",
            created: true,
            item: { id: 11, settings: { cost: { rial: 500_000, toman: 50_000 }, taxable: true } },
            estimate: { dispatch_date: "2026-12-08" },
        });
    });

    it("refuses a zone method price without a unit, or outside settings, before writing", async () => {
        const api = stubApi({});
        const base = { entity: "zone_method" as const, op: "update" as const, zone_id: 1, id: 11 };
        await expect(
            shippingTaxUpdate.handler({ ...base, data: { settings: { cost: 50_000 } } }, makeCtx(api)),
        ).rejects.toMatchObject({ payload: { code: "INVALID_MONEY", field: "data.settings.cost" } });
        await expect(
            shippingTaxUpdate.handler({ ...base, data: { settings: { min_amount: "500000" } } }, makeCtx(api)),
        ).rejects.toMatchObject({ payload: { code: "INVALID_MONEY", field: "data.settings.min_amount" } });
        await expect(shippingTaxUpdate.handler({ ...base, data: { cost: 50_000 } }, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "INVALID_INPUT", field: "data.cost" },
        });
        expect(api.calls).toHaveLength(0);
    });

    it("updates a tax rate by id and refuses missing ids", async () => {
        const api = stubApi({
            "admin.taxRates.update": (request: ApiRequest) => {
                expect(request).toMatchObject({ method: "PATCH", path: "/api/v1/admin/tax-rates/3", body: { rate: 10 } });
                return { data: { id: 3, label: "مالیات بر ارزش افزوده", rate: 10 } };
            },
        });
        const out = await runOk(shippingTaxUpdate, { entity: "tax_rate", op: "update", id: 3, data: { rate: 10 } }, makeCtx(api));
        expect(out.admin_url).toBe("https://dashboard.raayti.test/volta/tax/rates");
        await expect(
            shippingTaxUpdate.handler({ entity: "zone", op: "update", data: { name: "x" } }, makeCtx(api)),
        ).rejects.toMatchObject({
            payload: { field: "id" },
        });
        await expect(
            shippingTaxUpdate.handler({ entity: "zone_method", op: "create", data: { a: 1 } }, makeCtx(api)),
        ).rejects.toMatchObject({
            payload: { field: "zone_id" },
        });
    });
});

describe("destructive_preview", () => {
    const plan = {
        id: "mpl_z",
        tier: 2,
        status: "previewed",
        expires_at: "2026-12-07T06:45:00Z",
        approval_url: null,
        rendered: {
            items: [
                {
                    entity_kind: "shipping_zone",
                    entity_id: 1,
                    name: "تهران",
                    before: { id: 1, name: "تهران" },
                    after: { deleted: true },
                },
            ],
            skipped: [],
            affected: { methods: 3 },
        },
    };

    it("creates a destructive plan with one DELETE and renders what it takes with it", async () => {
        const api = stubApi({
            "admin.mcp.plans.store": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    kind: "destructive",
                    tool: "destructive_preview",
                    operations: [
                        {
                            route: "admin.shippingZones.destroy",
                            method: "DELETE",
                            path: "/api/v1/admin/shipping-zones/1",
                            body: null,
                        },
                    ],
                });
                return { data: plan };
            },
        });
        const out = await runOk(destructivePreview, { action: "delete_zone", id: 1 }, makeCtx(api));
        expect(out).toMatchObject({
            plan_id: "mpl_z",
            tier: 2,
            requires_approval: false,
            rendered: {
                action: "delete_zone",
                affected: { methods: 3 },
                items: [{ id: 1, kind: "shipping_zone", name: "تهران" }],
            },
        });
        expect(out.__text).toContain("3 methods");
        expect(out.__text).toContain("plan_apply");
    });

    it("replaces the calendar with the whole new value, and refuses data on deletes", async () => {
        const api = stubApi({
            "admin.mcp.plans.store": (request: ApiRequest) => {
                expect((request.body as { operations: unknown[] }).operations).toEqual([
                    {
                        route: "admin.shippingCalendar.update",
                        method: "PUT",
                        path: "/api/v1/admin/shipping-calendar",
                        body: { working_days: [6, 7], holidays: ["2026-12-21"] },
                    },
                ]);
                return { data: { ...plan, rendered: { items: [], skipped: [] } } };
            },
        });
        await runOk(
            destructivePreview,
            { action: "replace_shipping_calendar", data: { working_days: [6, 7], holidays: ["2026-12-21"] } },
            makeCtx(api),
        );
        await expect(
            destructivePreview.handler({ action: "delete_tax_rate", id: 2, data: { a: 1 } }, makeCtx(api)),
        ).rejects.toMatchObject({
            payload: { field: "data" },
        });
        await expect(destructivePreview.handler({ action: "replace_delivery_slots", id: 2 }, makeCtx(api))).rejects.toMatchObject(
            {
                payload: { field: "data" },
            },
        );
    });

    it("lets catalog staff delete a review reply draft but not a shipping zone", async () => {
        const api = stubApi({ "admin.mcp.plans.store": { data: plan } });
        await runOk(destructivePreview, { action: "delete_review_reply", id: 7 }, makeCtx(api, makeGrant("staff")));
        expect((api.calls[0]!.body as { operations: Array<{ path: string }> }).operations[0]!.path).toBe(
            "/api/v1/admin/reviews/7/reply",
        );
        await expect(
            destructivePreview.handler({ action: "delete_zone", id: 1 }, makeCtx(api, makeGrant("staff"))),
        ).rejects.toMatchObject({
            payload: { code: "ROLE_REQUIRED" },
        });
    });
});
