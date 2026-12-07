import { describe, expect, it } from "vitest";

import { mapApiError } from "../../api/errors";
import { makeCtx, makeGrant, runOk, stubApi } from "../../testing/fixtures";
import type { ApiRequest } from "../types";

import { productsExportStart } from "./products_export_start";

describe("products_export_start", () => {
    it("starts an export with the filters in the exporter's vocabulary and Rial bounds", async () => {
        const api = stubApi({
            "admin.exports.start": (request: ApiRequest) => {
                expect(request.body).toEqual({
                    status: ["publish"],
                    categories: [3],
                    price_min: 1_000_000,
                    scope: "filter",
                    columns: ["sku", "name", "regular_price", "sale_price", "stock_quantity"],
                    format: "csv",
                });
                return { data: { id: 77, status: "queued", is_downloadable: false } };
            },
        });
        const out = await runOk(
            productsExportStart,
            {
                filter: { status: ["publish"], category_id: 3, price_min: { amount: 100_000, unit: "toman" } },
                columns_preset: "pricing",
            },
            makeCtx(api, makeGrant("staff", "read")),
        );
        expect(out).toEqual({
            job: "product_export:77",
            status: "queued",
            admin_url: "https://dashboard.raayti.test/volta/products/export/history",
            __text: expect.stringContaining("jobs_get"),
        });
    });

    it("exports every product with the default columns when no filter is given", async () => {
        const api = stubApi({ "admin.exports.start": { data: { id: 1, status: "queued" } } });
        await runOk(productsExportStart, {}, makeCtx(api));
        expect(api.calls[0]!.body).toMatchObject({ scope: "all", format: "csv" });
        expect((api.calls[0]!.body as { columns: string[] }).columns).toContain("description");
    });

    it("maps a rate limit to RATE_LIMITED", async () => {
        const api = stubApi({
            "admin.exports.start": () => {
                throw mapApiError({ status: 429, body: {}, retryAfter: 30 }, { access: "read" });
            },
        });
        await expect(productsExportStart.handler({}, makeCtx(api))).rejects.toMatchObject({
            payload: { code: "RATE_LIMITED", retryable: true },
        });
    });
});
