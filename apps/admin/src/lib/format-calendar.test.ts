import { describe, expect, it } from "vitest";

import { calendarForLocale, getDateLib } from "#/components/ui/date-picker/date-lib";

import { formatWithPattern } from "./format";

const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";
const toPersianDigits = (value: string) => value.replace(/[0-9]/g, (d) => PERSIAN[Number(d)] ?? d);

const DATES = ["2026-03-20T10:15:00Z", "2026-03-21T00:30:00Z", "2025-12-31T23:59:00Z", "2024-02-29T12:00:00Z"];
const PATTERNS = ["d MMMM yyyy", "yyyy/MM/dd", "EEEE d MMM", "HH:mm", "do LLLL", "wo 'week' RRRR", "eeee"];

/**
 * `formatWithPattern` imports only `format` from `date-fns-jalali` to keep the date picker's `DateLib`
 * out of the shell bundle; it must still render exactly what the picker's `DateLib` renders.
 */
describe("formatWithPattern matches the date picker's DateLib", () => {
    for (const locale of ["fa", "en"] as const) {
        const lib = getDateLib(calendarForLocale(locale));
        const expected = (date: Date, pattern: string) => {
            const out = lib.format(date, pattern);
            return locale === "fa" ? toPersianDigits(out) : out;
        };
        it.each(PATTERNS)(`${locale}: %s`, (pattern) => {
            for (const iso of DATES) {
                expect(formatWithPattern(iso, pattern, locale)).toBe(expected(new Date(iso), pattern));
            }
        });
    }

    it("localizes the pattern comma per locale", () => {
        const iso = "2026-05-21T09:00:00Z";
        expect(formatWithPattern(iso, "MMMM d, yyyy", "en")).toBe("May 21, 2026");
        expect(formatWithPattern(iso, "MMMM d، yyyy", "en")).toBe("May 21, 2026");
        expect(formatWithPattern(iso, "MMMM d, yyyy", "fa")).toContain("،");
        expect(formatWithPattern(iso, "MMMM d, yyyy", "fa")).not.toContain(",");
    });

    it("falls back to the default date format on a malformed pattern", () => {
        const iso = DATES[0] as string;
        expect(formatWithPattern(iso, "yyyy-MM-dd jjj", "en")).toBe(formatWithPattern(iso, "d MMMM yyyy", "en"));
        expect(formatWithPattern(iso, "yyyy-MM-dd jjj", "fa")).toBe(formatWithPattern(iso, "d MMMM yyyy", "fa"));
    });
});
