import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    type CheckoutValues,
    formFieldFor,
    isIranPostcode,
    isSafeRedirect,
    validateCheckout,
    validateField,
} from "#/lib/checkout-validation";

const VALID: CheckoutValues = {
    firstName: "Sara",
    lastName: "Ahmadi",
    phone: "09121234567",
    email: "",
    region: "8",
    city: "Tehran",
    addressLine1: "Valiasr St, No. 12",
    addressLine2: "",
    postcode: "1234567890",
    note: "",
};

describe("isIranPostcode", () => {
    it("accepts 10 digits in any script", () => {
        assert.equal(isIranPostcode("1234567890"), true);
        assert.equal(isIranPostcode("۱۲۳۴۵۶۷۸۹۰"), true);
        assert.equal(isIranPostcode("12345-67890"), true);
    });

    it("rejects wrong length, a leading zero, letters, and one repeated digit", () => {
        assert.equal(isIranPostcode("123456789"), false);
        assert.equal(isIranPostcode("0123456789"), false);
        assert.equal(isIranPostcode("12345a7890"), false);
        assert.equal(isIranPostcode("1111111111"), false);
    });
});

describe("validateField", () => {
    it("checks the Iranian mobile format in any script", () => {
        assert.equal(validateField("phone", { ...VALID, phone: "۰۹۱۲۱۲۳۴۵۶۷" }), null);
        assert.equal(validateField("phone", { ...VALID, phone: "+989121234567" }), null);
        assert.equal(validateField("phone", { ...VALID, phone: "0212345678" }), "phone");
        assert.equal(validateField("phone", { ...VALID, phone: " " }), "required");
    });

    it("email is optional but must look like one when given", () => {
        assert.equal(validateField("email", VALID), null);
        assert.equal(validateField("email", { ...VALID, email: "sara@" }), "email");
        assert.equal(validateField("email", { ...VALID, email: "sara@example.com" }), null);
    });

    it("requires the province", () => {
        assert.equal(validateField("region", { ...VALID, region: "" }), "provinceRequired");
    });
});

describe("validateCheckout", () => {
    it("passes a complete form", () => {
        assert.deepEqual(validateCheckout(VALID, { needsShipping: true, hasRate: true, hasMethod: true }), {});
    });

    it("lists every problem, including a missing delivery rate and payment method", () => {
        const errors = validateCheckout(
            { ...VALID, firstName: "", postcode: "12" },
            { needsShipping: true, hasRate: false, hasMethod: false },
        );
        assert.deepEqual(errors, {
            firstName: "required",
            postcode: "postcode",
            shippingRate: "shippingRequired",
            paymentMethod: "paymentRequired",
        });
    });

    it("does not ask for a rate when nothing ships", () => {
        assert.deepEqual(validateCheckout(VALID, { needsShipping: false, hasRate: false, hasMethod: true }), {});
    });
});

describe("formFieldFor", () => {
    it("maps API validation fields onto form fields", () => {
        assert.equal(formFieldFor("billing_address.postcode"), "postcode");
        assert.equal(formFieldFor("shipping_address.region_id"), "region");
        assert.equal(formFieldFor("payment_gateway_id"), "paymentMethod");
        assert.equal(formFieldFor("something_else"), null);
        assert.equal(formFieldFor(null), null);
    });
});

describe("isSafeRedirect", () => {
    it("only follows http(s) gateway URLs", () => {
        assert.equal(isSafeRedirect("https://pay.example/start/1"), true);
        assert.equal(isSafeRedirect("javascript:alert(1)"), false);
        assert.equal(isSafeRedirect("not a url"), false);
        assert.equal(isSafeRedirect(null), false);
    });
});
