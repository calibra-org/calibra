import { describe, expect, it } from "vitest";

import { ProxyError } from "#/lib/queries/api-client";

import { hasDetail, parseCouponSaveError } from "./coupon-save-errors";

describe("parseCouponSaveError", () => {
    it("maps VineJS field paths onto editor fields, keeping the first message per field", () => {
        const error = new ProxyError("422", 422, {
            errors: [
                { field: "code", rule: "minLength", message: "Code too short" },
                { field: "code", rule: "maxLength", message: "second code message" },
                { field: "amount_percent", rule: "max", message: "At most 100" },
                { field: "translations.0.description", rule: "maxLength", message: "fa too long" },
                { field: "translations.1.description", rule: "maxLength", message: "en too long" },
                { field: "email_restrictions.2", rule: "minLength", message: "Bad email" },
                { field: "usage_limit_per_user", rule: "min", message: "At least 1" },
            ],
        });

        const parsed = parseCouponSaveError(error);

        expect(parsed.status).toBe(422);
        expect(parsed.fieldErrors).toEqual({
            code: "Code too short",
            amountPercent: "At most 100",
            descriptionFa: "fa too long",
            descriptionEn: "en too long",
            emailRestrictions: "Bad email",
            usageLimitPerUser: "At least 1",
        });
        expect(parsed.otherMessages).toEqual([]);
        expect(hasDetail(parsed)).toBe(true);
    });

    it("sends unmapped fields to the banner without duplicates", () => {
        const error = new ProxyError("422", 422, {
            errors: [
                { field: "product_constraints.0.product_id", message: "Unknown product" },
                { field: "product_constraints.1.product_id", message: "Unknown product" },
                { message: "No field at all" },
                { field: "code", message: "" },
            ],
        });

        const parsed = parseCouponSaveError(error);

        expect(parsed.fieldErrors).toEqual({});
        expect(parsed.otherMessages).toEqual(["Unknown product", "No field at all"]);
    });

    it("falls back to a top-level message for domain errors", () => {
        const parsed = parseCouponSaveError(new ProxyError("404", 404, { message: "coupon not found" }));

        expect(parsed).toEqual({ fieldErrors: {}, otherMessages: ["coupon not found"], status: 404 });
    });

    it.each([500, 503])("hides %i bodies so raw server text never reaches the operator", (status) => {
        const parsed = parseCouponSaveError(
            new ProxyError(String(status), status, { message: 'duplicate key value violates unique constraint "coupons_code"' }),
        );

        expect(parsed).toEqual({ fieldErrors: {}, otherMessages: [], status });
        expect(hasDetail(parsed)).toBe(false);
    });

    it("treats network / non-proxy failures as detail-less", () => {
        const parsed = parseCouponSaveError(new TypeError("Failed to fetch"));

        expect(parsed).toEqual({ fieldErrors: {}, otherMessages: [], status: undefined });
        expect(hasDetail(parsed)).toBe(false);
    });

    it("tolerates a non-JSON (text) body", () => {
        const parsed = parseCouponSaveError(new ProxyError("400", 400, "Bad Request"));

        expect(parsed).toEqual({ fieldErrors: {}, otherMessages: [], status: 400 });
    });
});
