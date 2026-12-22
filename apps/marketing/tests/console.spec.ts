import { expect, test } from "@playwright/test";

import { openReady, walkPage } from "./ready";

/**
 * PLAN §4 P10 ACCEPTANCE "no console errors": every page, the home page walked to the bottom (so each
 * island, script chunk and the map's fetch has run), logs no error and throws nothing. The 404 page's
 * own document status is the one expected "failed to load" line.
 */
const PAGES = ["/", "/start", "/start?s=ok", "/brand", "/contact", "/privacy", "/terms", "/no-such-page"];

test.describe("console", () => {
    for (const path of PAGES) {
        test(`${path} logs no error`, async ({ page }) => {
            test.setTimeout(60_000);
            const errors: string[] = [];
            page.on("console", (message) => {
                if (message.type() === "error") errors.push(message.text());
            });
            page.on("pageerror", (error) => errors.push(error.message));
            await openReady(page, path);
            if (path === "/") await walkPage(page);
            const unexpected = errors.filter((text) => !(path === "/no-such-page" && /status of 404/.test(text)));
            expect(unexpected).toEqual([]);
        });
    }
});
