// @vitest-environment jsdom
import { createTabController, type TabController } from "@raayti/shared/tab";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const RLM = "\u200f";
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const icon = () => document.head.querySelector('link[rel="icon"]')?.getAttribute("href");
const a = Symbol("a");
const b = Symbol("b");
let tab: TabController;

describe("the browser tab's one writer", () => {
    beforeEach(() => {
        document.head.innerHTML = `<title>${RLM}سفارش · ولتا</title><link rel="icon" href="/icon.svg"><link rel="apple-touch-icon" href="/apple.png">`;
        tab = createTabController(document);
    });
    afterEach(() => tab.dispose());

    it("lays the record, the count and the unsaved dot over what the server wrote, and takes them off again", async () => {
        tab.setPage(a, "سفارش ۱۲ · لغوشده");
        tab.setNews(2, () => "۲");
        tab.setUnsaved(a, true);
        await settle();
        expect(document.title).toBe(`${RLM}(۲) ● سفارش ۱۲ · لغوشده · ولتا`);
        expect(icon()).toMatch(/^data:image\/svg/);
        expect(document.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/apple.png");

        tab.setPage(a, null);
        tab.setNews(0, String);
        tab.setUnsaved(a, false);
        await settle();
        expect(document.title).toBe(`${RLM}سفارش · ولتا`);
        expect(icon()).toBe("/icon.svg");
    });

    it("keeps the state when Next writes the next page's title", async () => {
        tab.setNews(1, () => "۱");
        await settle();
        document.head.querySelector("title")?.remove();
        tab.setPage(a, null);
        await settle();
        expect(document.querySelectorAll("title"), "nothing is written while there is no title").toHaveLength(0);
        const title = document.createElement("title");
        title.textContent = `${RLM}مشتریان · ولتا`;
        document.head.append(title);
        await settle();
        await settle();
        expect(document.title).toBe(`${RLM}(۱) مشتریان · ولتا`);
    });

    it("lets a leaving page's hook go without touching the one that arrived", async () => {
        tab.setPage(a, "الف");
        tab.setPage(b, "ب");
        tab.setPage(a, null);
        await settle();
        expect(document.title).toBe(`${RLM}ب · ولتا`);
    });

    it("makes a printed page's title the bare file name", async () => {
        tab.setFileName(a, "INV-1405-12");
        await settle();
        expect(document.title).toBe("INV-1405-12");
        tab.setFileName(a, null);
        await settle();
        expect(document.title).toBe(`${RLM}سفارش · ولتا`);
    });
});
