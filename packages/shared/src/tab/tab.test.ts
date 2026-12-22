import { describe, expect, it } from "vitest";

import { countNews, type NewsItem, parseSeenNews, rememberNews } from "./seen";
import { resolveTab, type TabSignals } from "./state";
import {
    absoluteTitle,
    clipTitleText,
    composeTitle,
    RLM,
    tidyTitleText,
    titleParts,
    titleTemplate,
    titleValue,
    UNSAVED_LEAD,
} from "./title";

const FSI = "\u2068";
const PDI = "\u2069";

describe("title text", () => {
    it("keeps a Persian half-space and drops stray direction marks and double spaces", () => {
        expect(tidyTitleText("  سفارش‌ها \u202E  تازه\n")).toBe("سفارش‌ها تازه");
    });

    it("cuts at a word's end and never in the middle of a character", () => {
        expect(clipTitleText("گوشی موبایل سامسونگ مدل گلکسی", 20)).toBe("گوشی موبایل…");
        expect(clipTitleText("👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧", 2)).toBe("👨‍👩‍👧…");
        expect(clipTitleText("کوتاه", 20)).toBe("کوتاه");
    });

    it("isolates only what is written in the other script", () => {
        expect(titleValue("iPhone 17", "fa")).toBe(`${FSI}iPhone 17${PDI}`);
        expect(titleValue("کفش", "fa")).toBe("کفش");
        expect(titleValue("کفش", "en")).toBe(`${FSI}کفش${PDI}`);
        expect(titleValue("Shoes", "en")).toBe("Shoes");
    });

    it("keeps the separator ours", () => {
        expect(titleValue("کفش · چرم", "fa")).toBe("کفش - چرم");
        expect(titleParts("سفارش", null, "", false, "پرداخت‌شده")).toBe("سفارش · پرداخت‌شده");
    });

    it("starts right-to-left titles with a direction mark, and others without", () => {
        expect(titleTemplate("ولتا", "fa")).toBe(`${RLM}%s · ولتا`);
        expect(titleTemplate("Volta", "en")).toBe("%s · Volta");
        expect(absoluteTitle("fa", "یافت نشد", "رایتی")).toBe(`${RLM}یافت نشد · رایتی`);
    });
});

describe("composeTitle", () => {
    const base = `${RLM}سفارش · ولتا`;

    it("leaves the server's title alone when there is nothing to add", () => {
        expect(composeTitle(base, { page: null, lead: null, count: null })).toBe(base);
    });

    it("names the record and keeps the shop", () => {
        expect(composeTitle(base, { page: "سفارش ۱۰۲۴ · تکمیل‌شده", lead: null, count: null })).toBe(
            `${RLM}سفارش ۱۰۲۴ · تکمیل‌شده · ولتا`,
        );
    });

    it("puts the count first, then the lead", () => {
        expect(composeTitle(base, { page: null, lead: UNSAVED_LEAD, count: "۲" })).toBe(`${RLM}(۲) ● سفارش · ولتا`);
        expect(composeTitle(base, { page: null, lead: "۴۰٪", count: "۲" })).toBe(`${RLM}(۲) ۴۰٪ · سفارش · ولتا`);
    });

    it("says which view of a list is open, after the noun", () => {
        expect(composeTitle(`${RLM}سفارش‌ها · ولتا`, { page: null, view: "لغوشده", lead: null, count: null })).toBe(
            `${RLM}سفارش‌ها: لغوشده · ولتا`,
        );
        expect(composeTitle(`${RLM}تأییدها · هوش مصنوعی · ولتا`, { page: null, view: "منقضی", lead: null, count: null })).toBe(
            `${RLM}تأییدها: منقضی · هوش مصنوعی · ولتا`,
        );
    });

    it("replaces a title that names no owner whole", () => {
        expect(composeTitle("رایتی", { page: "INV-7", lead: null, count: null })).toBe("INV-7");
    });
});

describe("resolveTab", () => {
    const quiet: TabSignals = { problem: null, job: null, news: 0, unsaved: false };

    it.each<[string, Partial<TabSignals>, ReturnType<typeof resolveTab>]>([
        ["nothing", {}, { lead: null, mark: null, news: 0 }],
        ["news", { news: 3 }, { lead: null, mark: "news", news: 3 }],
        ["unsaved work, which never marks the icon", { unsaved: true }, { lead: UNSAVED_LEAD, mark: null, news: 0 }],
        [
            "a problem over everything",
            { problem: "ذخیره نشد", job: { state: "done", label: "آماده" }, news: 2, unsaved: true },
            { lead: "ذخیره نشد", mark: "problem", news: 2 },
        ],
        [
            "a finished job over news",
            { job: { state: "done", label: "آماده" }, news: 2 },
            { lead: "آماده", mark: "done", news: 2 },
        ],
        ["a failed job", { job: { state: "failed", label: "ناموفق" } }, { lead: "ناموفق", mark: "problem", news: 0 }],
        [
            "news over a running job's ring, both in the title",
            { job: { state: "running", label: "۴۰٪" }, news: 1 },
            { lead: "۴۰٪", mark: "news", news: 1 },
        ],
    ])("%s", (_name, signals, face) => {
        expect(resolveTab({ ...quiet, ...signals })).toEqual(face);
    });
});

describe("news since the person last looked", () => {
    const item = (id: number, over: Partial<NewsItem> = {}): NewsItem => ({ id, wanted: true, waiting: false, ...over });

    it("never announces the backlog of a shop opened for the first time", () => {
        expect(countNews([item(3), item(2)], null)).toBe(0);
    });

    it("counts what arrived, and only what needs the person", () => {
        const seen = rememberNews([item(3), item(2)], null, false);
        expect(countNews([item(5, { wanted: false }), item(4), item(3), item(2)], seen)).toBe(1);
    });

    it("counts a lower id that was written late", () => {
        const seen = rememberNews([item(5), item(3)], null, false);
        expect(countNews([item(5), item(4), item(3)], seen)).toBe(1);
    });

    it("does not count an old item that slides back onto the page", () => {
        const seen = rememberNews([item(9), item(8)], null, true);
        expect(countNews([item(9), item(2)], seen)).toBe(0);
    });

    it("counts an order once it is paid, even after it was looked at unpaid", () => {
        const seen = rememberNews([item(4, { waiting: true })], null, true);
        expect(countNews([item(4, { waiting: true })], seen)).toBe(0);
        expect(countNews([item(4)], seen)).toBe(1);
    });

    it("forgets what it cannot read", () => {
        expect(parseSeenNews("nonsense")).toBeNull();
        expect(parseSeenNews('{"floor":"1"}')).toBeNull();
        expect(parseSeenNews('{"floor":1,"ids":[2,"x"]}')).toEqual({ floor: 1, ids: [2] });
    });
});
