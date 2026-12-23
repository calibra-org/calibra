import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { COUPON_REASONS, errorMessageFor } from "#/lib/error-messages";
import { apiError, apiErrorMessage } from "#/lib/errors";

const MESSAGES = {
    en: JSON.parse(readFileSync(new URL("../../messages/en.json", import.meta.url), "utf8")),
    fa: JSON.parse(readFileSync(new URL("../../messages/fa.json", import.meta.url), "utf8")),
};

function backend(status: number, body: unknown) {
    return Object.assign(new Error("x"), { status, body });
}

describe("apiError", () => {
    it("reads the self-handled errors envelope with its meta", () => {
        const info = apiError(backend(422, { errors: [{ message: "Only 3 left", code: "E_INSUFFICIENT_STOCK", available: 3 }] }));
        assert.equal(info.status, 422);
        assert.equal(info.code, "E_INSUFFICIENT_STOCK");
        assert.equal(info.meta.available, 3);
        assert.equal(info.transport, null);
    });

    it("reads the products a refusal names, dropping malformed entries", () => {
        const products = [{ id: 7, name: "تی‌شرت" }, { id: "x", name: "?" }, { id: 8 }, null];
        const info = apiError(
            backend(422, { errors: [{ message: "x", code: "E_SAMPLE_PRODUCT", product_ids: [7, 8], products }] }),
        );
        assert.deepEqual(info.products, [{ id: 7, name: "تی‌شرت" }]);
        const message = errorMessageFor(info, "checkout");
        assert.deepEqual(message, { key: "sampleProduct", values: { count: 1 }, retryable: false });
        assert.ok(MESSAGES.fa.errors[message.key] && MESSAGES.en.errors[message.key]);
        assert.equal(apiError(backend(422, { errors: [{ message: "x", code: "E_OUT_OF_STOCK" }] })).products, undefined);
    });

    it("takes the coupon reason from `error`, not the coupon code in `code`", () => {
        const info = apiError(backend(422, { error: "below_minimum", message: "x", code: "WELCOME10", hint: "5000000" }));
        assert.equal(info.code, "below_minimum");
        assert.equal(info.meta.hint, "5000000");
    });

    it("keeps the field of a validation error", () => {
        const info = apiError(backend(422, { errors: [{ message: "bad", rule: "regex", field: "billing_address.postcode" }] }));
        assert.equal(info.field, "billing_address.postcode");
        assert.equal(info.meta.rule, "regex");
    });

    it("classifies transport failures", () => {
        assert.equal(apiError(new TypeError("fetch failed")).transport, "network");
        assert.equal(apiError(Object.assign(new Error("t"), { name: "TimeoutError" })).transport, "timeout");
    });

    it("never surfaces a developer message from a plain Error", () => {
        assert.equal(apiErrorMessage(new Error("ECONNREFUSED 127.0.0.1"), "Something went wrong"), "Something went wrong");
    });
});

describe("errorMessageFor", () => {
    const info = (over: Partial<ReturnType<typeof apiError>>) => ({ ...apiError(null), ...over });

    it("maps every refusal of a sales invoice's link to its own sentence, in both languages", () => {
        const codes = [
            "NOT_FOUND",
            "PAID",
            "NOT_PAYABLE",
            "EXPIRED",
            "CHANGED",
            "ADDRESS_REQUIRED",
            "ADDRESS_LOCKED",
            "PAYMENT_PENDING",
        ];
        const keys = codes.map((code) => errorMessageFor(info({ status: 409, code: `E_SALES_INVOICE_${code}` }), "payment").key);
        assert.equal(new Set(keys).size, codes.length);
        for (const key of keys) {
            assert.match(key, /^salesInvoice/);
            assert.ok(MESSAGES.fa.errors[key] && MESSAGES.en.errors[key], key);
        }
    });

    it("maps stock refusals, with the available count", () => {
        assert.deepEqual(errorMessageFor(info({ status: 422, code: "E_INSUFFICIENT_STOCK", meta: { available: 2 } }), "cart"), {
            key: "insufficientStock",
            values: { available: 2 },
            retryable: false,
        });
        assert.equal(errorMessageFor(info({ code: "E_INSUFFICIENT_STOCK", meta: {} }), "cart").key, "outOfStock");
        assert.equal(errorMessageFor(info({ code: "E_OUT_OF_STOCK" }), "cart").key, "outOfStock");
    });

    it("formats a coupon's minimum spend in the shop currency", () => {
        const message = errorMessageFor(
            info({ status: 422, code: "below_minimum", meta: { hint: "5000000" } }),
            "coupon",
            (n) => `${n / 10} T`,
        );
        assert.deepEqual(message, { key: "coupon_below_minimum_amount", values: { amount: "500000 T" }, retryable: false });
    });

    it("tells transport and server trouble apart from shop refusals, and marks them retryable", () => {
        assert.deepEqual(errorMessageFor(info({ transport: "timeout" })), { key: "timeout", retryable: true });
        assert.deepEqual(errorMessageFor(info({ transport: "network" })), { key: "network", retryable: true });
        assert.deepEqual(errorMessageFor(info({ status: 503 })), { key: "server", retryable: true });
        assert.equal(errorMessageFor(info({ status: 401 })).key, "sessionExpired");
        assert.equal(errorMessageFor(info({ status: 404, code: "E_NOT_FOUND" }), "cart").key, "lineGone");
        assert.equal(errorMessageFor(info({ status: 404 }), "coupon").key, "coupon_not_found");
    });

    it("every key it can produce exists in both catalogs", () => {
        const keys = new Set<string>();
        const codes = [
            "E_OUT_OF_STOCK",
            "E_PRODUCT_UNAVAILABLE",
            "E_VARIATION_REQUIRED",
            "E_VARIATION_MISMATCH",
            "E_CART_EMPTY",
            "E_DRAFT_MISSING",
            "E_ORDER_NOT_DRAFT",
            "E_BILLING_REQUIRED",
            "E_PAYMENT_REQUIRED",
            "E_PRICE_CHANGED",
            "E_COUPON_LIMIT_EXHAUSTED",
            "E_PAYMENT_GATEWAY_INVALID",
            "E_ORDER_NOT_PAYABLE",
            "E_INVALID_OTP",
            "E_OTP_LOCKED",
            "E_OTP_RATE_LIMITED",
            "E_ACCOUNT_LOCKED",
            ...COUPON_REASONS,
        ];
        for (const code of codes) keys.add(errorMessageFor(info({ status: 422, code }), "coupon").key);
        keys.add(errorMessageFor(info({ code: "below_minimum", meta: { hint: 10 } }), "coupon").key);
        keys.add(errorMessageFor(info({ code: "above_maximum", meta: { hint: 10 } }), "coupon").key);
        for (const status of [401, 404, 409, 429, 500]) keys.add(errorMessageFor(info({ status })).key);
        keys.add(errorMessageFor(info({ status: 422, field: "x" })).key);
        keys.add(errorMessageFor(info({ code: "E_INSUFFICIENT_STOCK", meta: { available: 1 } })).key);
        keys.add("generic");
        for (const locale of ["en", "fa"] as const) {
            for (const key of keys) assert.ok(typeof MESSAGES[locale].errors[key] === "string", `${locale}: errors.${key}`);
        }
    });
});
