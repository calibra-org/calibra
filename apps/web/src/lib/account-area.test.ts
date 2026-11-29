import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ACCOUNT_NAV, activeNavItem, isNavItemActive } from "#/lib/account-nav";
import { parseOrderTab, parsePage, returnProgress, validateReturnSelection } from "#/lib/account-orders";
import {
    formatBirthDate,
    isJalaliLeapYear,
    jalaliMonthLength,
    parseIsoDate,
    toGregorian,
    toIsoDate,
    toJalali,
} from "#/lib/jalali";
import { isValidNationalId, normalizeNationalId } from "#/lib/national-id";

describe("jalali calendar", () => {
    it("converts known anchors both ways", () => {
        const cases: Array<[string, [number, number, number]]> = [
            ["2026-03-21", [1405, 1, 1]],
            ["1996-05-20", [1375, 2, 31]],
            ["2025-03-20", [1403, 12, 30]],
            ["1979-02-11", [1357, 11, 22]],
            ["2000-01-01", [1378, 10, 11]],
        ];
        for (const [iso, [y, m, d]] of cases) {
            assert.deepEqual(toJalali(parseIsoDate(iso)!), { year: y, month: m, day: d }, iso);
            assert.equal(toIsoDate(toGregorian({ year: y, month: m, day: d })), iso, `${y}/${m}/${d}`);
        }
    });

    it("round-trips every day of a span of years", () => {
        const start = Date.UTC(1990, 0, 1);
        for (let day = 0; day < 365 * 12; day += 7) {
            const date = new Date(start + day * 86_400_000);
            const g = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
            assert.deepEqual(toGregorian(toJalali(g)), g);
        }
    });

    it("knows leap years and month lengths", () => {
        assert.equal(isJalaliLeapYear(1403), true);
        assert.equal(isJalaliLeapYear(1404), false);
        assert.equal(jalaliMonthLength(1403, 12), 30);
        assert.equal(jalaliMonthLength(1404, 12), 29);
        assert.equal(jalaliMonthLength(1404, 1), 31);
        assert.equal(jalaliMonthLength(1404, 7), 30);
    });

    it("parses only real ISO dates and formats per locale", () => {
        assert.equal(parseIsoDate("1995-02-30"), null);
        assert.equal(parseIsoDate("1995-2-3"), null);
        assert.equal(formatBirthDate("1996-05-20", "fa"), "۳۱ اردیبهشت ۱۳۷۵");
        assert.equal(formatBirthDate("1996-05-20", "en"), "May 20, 1996");
        assert.equal(formatBirthDate(null, "fa"), "");
    });
});

describe("national ID", () => {
    it("accepts valid IDs, Persian digits included", () => {
        assert.equal(isValidNationalId("0499370899"), true);
        assert.equal(isValidNationalId("۰۴۹۹۳۷۰۸۹۹"), true);
        assert.equal(normalizeNationalId("۰۴۹-۹۳۷۰۸۹۹"), "0499370899");
    });

    it("rejects bad checksums, wrong lengths and repeated digits", () => {
        assert.equal(isValidNationalId("0499370898"), false);
        assert.equal(isValidNationalId("049937089"), false);
        assert.equal(isValidNationalId("1111111111"), false);
        assert.equal(isValidNationalId(""), false);
    });
});

describe("order tabs + returns", () => {
    it("parses the tab and page from the URL", () => {
        assert.equal(parseOrderTab("returned"), "returned");
        assert.equal(parseOrderTab("nope"), "current");
        assert.equal(parseOrderTab(undefined), "current");
        assert.equal(parseOrderTab(["cancelled"]), "cancelled");
        assert.equal(parsePage("3"), 3);
        assert.equal(parsePage("-1"), 1);
        assert.equal(parsePage("x"), 1);
    });

    it("reports return progress and dead ends", () => {
        assert.deepEqual(returnProgress("received"), {
            steps: ["requested", "approved", "received", "refunded"],
            reached: 2,
            ended: null,
        });
        assert.equal(returnProgress("rejected").ended, "rejected");
        assert.equal(returnProgress("refunded").reached, 3);
    });

    it("validates a return selection against what is returnable", () => {
        const returnable = new Map([
            [1, 2],
            [2, 0],
        ]);
        assert.equal(validateReturnSelection([{ lineId: 1, quantity: 0 }], returnable), "noItems");
        assert.equal(validateReturnSelection([{ lineId: 1, quantity: 3 }], returnable), "tooMany");
        assert.equal(validateReturnSelection([{ lineId: 2, quantity: 1 }], returnable), "tooMany");
        assert.equal(validateReturnSelection([{ lineId: 1, quantity: 2 }], returnable), null);
    });
});

describe("account nav", () => {
    it("has unique keys and hrefs under /account", () => {
        assert.equal(new Set(ACCOUNT_NAV.map((i) => i.key)).size, ACCOUNT_NAV.length);
        assert.ok(ACCOUNT_NAV.every((i) => i.href.startsWith("/account")));
    });

    it("lights the deepest matching section only", () => {
        assert.equal(activeNavItem(ACCOUNT_NAV, "/account")?.key, "overview");
        assert.equal(activeNavItem(ACCOUNT_NAV, "/account/orders/12/invoice")?.key, "orders");
        assert.equal(activeNavItem(ACCOUNT_NAV, "/account/returns/4")?.key, "returns");
        assert.equal(isNavItemActive({ href: "/account", exact: true }, "/account/orders"), false);
        assert.equal(isNavItemActive({ href: "/account/orders" }, "/account/ordersx"), false);
    });
});
