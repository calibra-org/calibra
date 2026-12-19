import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { splitProductName } from "./product";

describe("splitProductName", () => {
    it("splits a phone name into its type + brand and its model", () => {
        assert.deepEqual(
            splitProductName("گوشی موبایل سامسونگ مدل Galaxy A56 دو سیم کارت ظرفیت 256 گیگابایت و رم 8 گیگابایت - ویتنام"),
            {
                kind: "گوشی موبایل سامسونگ",
                model: "Galaxy A56",
            },
        );
        assert.deepEqual(splitProductName("گوشی موبایل شیائومی مدل Redmi Note 15 Pro 5G دو سیم کارت ظرفیت 256 گیگابایت"), {
            kind: "گوشی موبایل شیائومی",
            model: "Redmi Note 15 Pro 5G",
        });
    });

    it("cuts the bundle and «با» tails", () => {
        assert.equal(
            splitProductName("شارژر دیواری 45 وات سامسونگ مدل EP-T4511 Low Standby به همراه کابل").model,
            "EP-T4511 Low Standby",
        );
        assert.equal(splitProductName("هدفون بی سیم انکر مدل Soundcore P30i با قابلیت حذف نویز").model, "Soundcore P30i");
    });

    it("keeps a name without a model word whole", () => {
        assert.deepEqual(splitProductName("پاوربانک ۱۰ هزار"), { kind: null, model: "پاوربانک ۱۰ هزار" });
        assert.deepEqual(splitProductName("گوشی مدل"), { kind: null, model: "گوشی مدل" });
    });
});
