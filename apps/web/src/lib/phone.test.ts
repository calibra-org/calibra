import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asciiDigits, normalizeIranMobile } from "#/lib/phone";

describe("normalizeIranMobile", () => {
    it("accepts every common way of typing a mobile number", () => {
        for (const raw of [
            "09121234567",
            "۰۹۱۲۱۲۳۴۵۶۷",
            "+989121234567",
            "00989121234567",
            "989121234567",
            "9121234567",
            "0912 123 4567",
        ]) {
            assert.equal(normalizeIranMobile(raw), "09121234567", raw);
        }
    });

    it("rejects landlines and junk", () => {
        for (const raw of ["02188776655", "0912123", "hello", ""]) {
            assert.equal(normalizeIranMobile(raw), null, raw);
        }
    });
});

describe("asciiDigits", () => {
    it("keeps only digits, converting Persian ones", () => {
        assert.equal(asciiDigits("۱۲۳ ۴۵۶"), "123456");
    });
});
