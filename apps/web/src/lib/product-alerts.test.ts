import assert from "node:assert/strict";
import { test } from "node:test";

import { FALLBACK_MONEY_CONFIG } from "#/lib/format";
import { favoriteIntent, suggestedTargets, validateAlertForm } from "#/lib/product-alerts";

const guest = { signedIn: false, email: null };
const member = { signedIn: true, email: "sara@example.com" };
const base = { type: "back_in_stock" as const, channels: ["email" as const], email: "", target: "" };

test("guests cannot pick SMS and must type an email", () => {
    assert.deepEqual(validateAlertForm({ ...base, channels: ["sms"] }, guest, 1000, FALLBACK_MONEY_CONFIG), {
        ok: false,
        problem: { field: "channels", reason: "signIn" },
    });
    assert.deepEqual(validateAlertForm(base, guest, 1000, FALLBACK_MONEY_CONFIG), {
        ok: false,
        problem: { field: "email", reason: "required" },
    });
    assert.deepEqual(validateAlertForm({ ...base, email: "nope" }, guest, 1000, FALLBACK_MONEY_CONFIG), {
        ok: false,
        problem: { field: "email", reason: "invalid" },
    });
    assert.deepEqual(validateAlertForm({ ...base, email: " A@B.co " }, guest, 1000, FALLBACK_MONEY_CONFIG), {
        ok: true,
        email: "a@b.co",
        targetPrice: null,
    });
});

test("signed-in shoppers can use their account email and need at least one channel", () => {
    assert.deepEqual(validateAlertForm({ ...base, channels: [] }, member, 1000, FALLBACK_MONEY_CONFIG), {
        ok: false,
        problem: { field: "channels", reason: "none" },
    });
    assert.deepEqual(validateAlertForm({ ...base, channels: ["sms", "email"] }, member, 1000, FALLBACK_MONEY_CONFIG), {
        ok: true,
        email: null,
        targetPrice: null,
    });
});

test("price-drop targets are typed in the display currency, in any digit script, and must be lower", () => {
    const drop = { ...base, type: "price_drop" as const, channels: ["sms" as const] };
    /** Toman fallback: 90,000 toman = 900,000 rial minor units. */
    assert.deepEqual(validateAlertForm({ ...drop, target: "۹۰٬۰۰۰" }, member, 1_000_000, FALLBACK_MONEY_CONFIG), {
        ok: true,
        email: null,
        targetPrice: 900_000,
    });
    assert.deepEqual(validateAlertForm({ ...drop, target: "100000" }, member, 1_000_000, FALLBACK_MONEY_CONFIG), {
        ok: false,
        problem: { field: "target", reason: "notLower" },
    });
    assert.deepEqual(validateAlertForm({ ...drop, target: "abc" }, member, 1_000_000, FALLBACK_MONEY_CONFIG), {
        ok: false,
        problem: { field: "target", reason: "invalid" },
    });
});

test("favoriteIntent collapses a burst of taps into at most one request", () => {
    assert.equal(favoriteIntent(false, false), null);
    assert.equal(favoriteIntent(true, true), null);
    assert.equal(favoriteIntent(false, true), "add");
    assert.equal(favoriteIntent(true, false), "remove");
});

test("suggested targets read like prices, sit below today's price and never repeat", () => {
    const toman = { ...FALLBACK_MONEY_CONFIG, baseRatio: 10 };
    const major = (price: number) => suggestedTargets(price * 10, toman).map((t) => t.price / 10);
    assert.deepEqual(major(7_900_000), [7_110_000, 6_320_000]);
    assert.deepEqual(
        major(1_234_567),
        [1_110_000, 987_000].map((n) => Math.floor(n / 10_000) * 10_000),
    );
    assert.deepEqual(major(1), []);
});
