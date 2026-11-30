import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    defaultVerificationPhone,
    needsPhoneVerification,
    parseAccountWelcome,
    verificationFailureTarget,
} from "#/lib/checkout-account";
import { normalizeIranMobile } from "#/lib/phone";

describe("needsPhoneVerification", () => {
    it("asks a guest when the shop creates accounts", () => {
        assert.equal(needsPhoneVerification({ signedIn: false, guestAutoAccount: true, verified: false }), true);
    });

    it("never asks a signed-in shopper, a verified guest, or when the shop turned it off", () => {
        assert.equal(needsPhoneVerification({ signedIn: true, guestAutoAccount: true, verified: false }), false);
        assert.equal(needsPhoneVerification({ signedIn: false, guestAutoAccount: true, verified: true }), false);
        assert.equal(needsPhoneVerification({ signedIn: false, guestAutoAccount: false, verified: false }), false);
    });
});

describe("verificationFailureTarget", () => {
    it("keeps code and phone problems in the verification step", () => {
        for (const code of ["E_INVALID_OTP", "E_OTP_LOCKED", "E_OTP_RATE_LIMITED", "E_PHONE_INVALID", "E_STAFF_ACCOUNT"]) {
            assert.equal(verificationFailureTarget({ code, field: null }), "step", code);
        }
        assert.equal(verificationFailureTarget({ code: "E_PHONE", field: "verifyPhone" }), "step");
    });

    it("sends address, cart and network problems back to the form", () => {
        assert.equal(verificationFailureTarget({ code: "E_VALIDATION_ERROR", field: "postcode" }), "form");
        assert.equal(verificationFailureTarget({ code: "E_PHONE", field: "phone" }), "form");
        assert.equal(verificationFailureTarget({ code: "E_CART_EMPTY", field: null }), "form");
        assert.equal(verificationFailureTarget({ code: null, field: null }), "form");
    });
});

describe("parseAccountWelcome", () => {
    it("reads a stored note", () => {
        assert.deepEqual(parseAccountWelcome('{"created":true,"claimedOrders":2}'), { created: true, claimedOrders: 2 });
        assert.deepEqual(parseAccountWelcome('{"created":false}'), { created: false, claimedOrders: 0 });
    });

    it("rejects anything malformed", () => {
        assert.equal(parseAccountWelcome(null), null);
        assert.equal(parseAccountWelcome(""), null);
        assert.equal(parseAccountWelcome("not json"), null);
        assert.equal(parseAccountWelcome('{"claimedOrders":1}'), null);
        assert.deepEqual(parseAccountWelcome('{"created":true,"claimedOrders":-3}'), { created: true, claimedOrders: 0 });
    });
});

describe("defaultVerificationPhone", () => {
    it("normalises the recipient number when it parses", () => {
        assert.equal(defaultVerificationPhone("۰۹۱۲ ۱۲۳ ۴۵۶۷", normalizeIranMobile), "09121234567");
        assert.equal(defaultVerificationPhone("+98 912 123 4567", normalizeIranMobile), "09121234567");
    });

    it("keeps what was typed otherwise, so the shopper can fix it", () => {
        assert.equal(defaultVerificationPhone(" 0212 ", normalizeIranMobile), "0212");
    });
});
