import { expect, test } from "@playwright/test";

import { isPhone, openReady } from "./ready";

/**
 * The pages around the landing, and the two ways into the product from any of them: «شروع رایگان»
 * goes to `/signup` with the place it was pressed, «ورود» to the dashboard. Neither needs a script.
 */
const SITE_PAGES = ["/", "/brand", "/contact", "/terms", "/privacy", "/no-such-page"];

test.describe("ways in", () => {
    test("every start button on every page is a plain link to /signup that names its place", async ({ request }, info) => {
        test.skip(info.project.name !== "1440", "HTTP only: one project is enough");
        /** The 404's HTML is empty until its script runs (Next draws it in the browser), so the browser test below has it. */
        for (const path of SITE_PAGES.filter((page) => page !== "/no-such-page")) {
            const html = await (await request.get(path)).text();
            const ctas = [...html.matchAll(/<a [^>]*data-ref="[^>]*>/g)].map(([tag]) => ({
                ref: /data-ref="([^"]*)"/.exec(tag)?.[1],
                href: /href="([^"]*)"/.exec(tag)?.[1],
            }));
            expect(
                ctas.map((cta) => cta.ref),
                path,
            ).toEqual(expect.arrayContaining(["header", "footer"]));
            for (const { ref, href } of ctas) expect(href, path).toBe(`/signup?ref=${ref}`);
        }
    });

    test("no page asks for a number or opens a dialog any more", async ({ page }, info) => {
        test.skip(info.project.name !== "1440", "one width is enough for the markup");
        for (const path of SITE_PAGES) {
            await openReady(page, path);
            await expect(page.locator("dialog, input[type=tel], form"), path).toHaveCount(0);
        }
        expect((await page.goto("/start"))?.status()).toBe(404);
    });

    test("the landing's closing button opens the sign-up", async ({ page }) => {
        await openReady(page);
        const cta = page.locator("section[aria-labelledby='final-title'] a[data-ref=final]");
        await cta.scrollIntoViewIfNeeded();
        await cta.click();
        await expect(page).toHaveURL(/\/signup\?ref=final$/);
        await expect(page.locator("#signup-phone")).toBeVisible();
    });
});

test.describe("pages", () => {
    for (const path of ["/terms", "/privacy", "/contact"]) {
        test(`${path} renders with the site's header and footer and is noindex`, async ({ page }) => {
            await openReady(page, path);
            await expect(page.locator("header")).toBeVisible();
            await expect(page.locator("footer")).toBeVisible();
            await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
        });
    }

    test("contact sends a shop to the dashboard's support and a newcomer to the sign-up", async ({ page }) => {
        await openReady(page, "/contact");
        const main = page.locator("main");
        await expect(main).toContainText("از بخش «پشتیبانی» در پنل مدیریت تیکت بفرستید");
        const dashboard = await page.locator("footer").getByRole("link", { name: "ورود", exact: true }).getAttribute("href");
        await expect(main.getByRole("link", { name: "ورود به پنل مدیریت" })).toHaveAttribute("href", dashboard!);
        await expect(main.locator("a[data-ref=contact]")).toHaveAttribute("href", "/signup?ref=contact");
    });

    test("the privacy page owns up to the sign-up's cookie, and the site sets none before it", async ({ page, context }) => {
        await openReady(page, "/privacy");
        await expect(page.locator("main")).toContainText("حداکثر ۲۰ دقیقه");
        for (const path of ["/", "/signup"]) await openReady(page, path);
        expect(await context.cookies()).toEqual([]);
    });

    test("an unknown path answers 404 inside the site's layout", async ({ page }) => {
        const response = await page.goto("/no-such-page");
        expect(response?.status()).toBe(404);
        await expect(page.locator("header")).toBeVisible();
        await expect(page.locator("main h1")).toHaveText("این صفحه پیدا نشد.");
        await expect(page.locator("main a[data-ref=notFound]")).toHaveAttribute("href", "/signup?ref=notFound");
    });

    test("continuity shows three cards of one height in a row from 1024 up", async ({ page }) => {
        test.skip(isPhone(page) || page.viewportSize()!.width < 1024, "one column below 1024");
        await openReady(page);
        const cards = page.locator("section[aria-labelledby='continuity-title'] > div > ul > li");
        await cards.first().scrollIntoViewIfNeeded();
        await expect(cards).toHaveCount(3);
        const boxes = await cards.evaluateAll((els) =>
            els.map((el) => {
                const { top, height } = el.getBoundingClientRect();
                return `${Math.round(top)}:${Math.round(height)}`;
            }),
        );
        expect(new Set(boxes).size).toBe(1);
    });
});
