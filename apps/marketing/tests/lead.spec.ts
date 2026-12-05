import { expect, test } from "@playwright/test";

import { openReady } from "./ready";

/**
 * P5 lead-form probes (PLAN §4 P5 ACCEPTANCE). Those that need no API: the phone field reads left
 * to right, a mistyped number is answered in the polite live region (checked locally before any
 * API call), the dialog opens from the header and hero CTAs, Esc closes it and focus returns to the
 * link, and without JavaScript a submit lands on `/start` by a redirect, so a refresh never posts
 * again. The success path needs a running API (`API_BASE_URL`) and is a manual or staging check.
 */
test.describe("lead form", () => {
    test("reads the number left to right, in the inline form and the dialog", async ({ page }) => {
        await openReady(page);
        expect(await page.locator("#lead-phone").evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
        await page.locator("header a[data-ref=header]").click();
        await expect(page.locator(".mk-lead-dialog")).toHaveJSProperty("open", true);
        expect(await page.locator("#lead-dialog-phone").evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
    });

    for (const ref of ["header", "hero"]) {
        test(`opens the dialog from the ${ref} CTA, Esc closes it and focus returns`, async ({ page }) => {
            await openReady(page);
            const link = page.locator(`a[data-ref=${ref}]`).first();
            await link.click();
            const dialog = page.locator(".mk-lead-dialog");
            await expect(dialog).toHaveJSProperty("open", true);
            await expect(page.locator("#lead-dialog-phone")).toBeFocused();
            await page.keyboard.press("Escape");
            await expect(dialog).toHaveJSProperty("open", false);
            await expect(link).toBeFocused();
        });
    }

    test("tidies a valid number on blur and announces a mistyped one politely", async ({ page }) => {
        await openReady(page);
        await page.locator("main a[data-ref=hero]").click();
        const phone = page.locator("#lead-dialog-phone");
        for (const typed of ["۰۹۱۲۱۲۳۴۵۶۷", "0912 123 4567", "+989121234567"]) {
            await phone.fill(typed);
            await phone.blur();
            await expect(phone).toHaveValue("۰۹۱۲ ۱۲۳ ۴۵۶۷");
        }
        await phone.fill("12345");
        await page.locator(".mk-lead-dialog button[type=submit]").click();
        const status = page.locator("#lead-dialog-status");
        await expect(status).toHaveAttribute("aria-live", "polite");
        await expect(status).toHaveText("این شماره درست به نظر نمی‌رسد. یک شمارهٔ موبایل ایرانی وارد کنید.");
        await expect(phone).toHaveAttribute("aria-invalid", "true");
        await expect(phone).toHaveValue("12345");
    });

    test("without JavaScript, a submit redirects to /start and a refresh does not post again", async ({ browser }, info) => {
        test.skip(info.project.name !== "1440", "one project is enough");
        const context = await browser.newContext({ javaScriptEnabled: false, baseURL: info.project.use.baseURL });
        const page = await context.newPage();
        const posts: string[] = [];
        page.on("request", (request) => {
            if (request.method() === "POST") posts.push(request.url());
        });
        await page.goto("/#start");
        await page.fill("#lead-phone", "12345");
        await page.click("#start button[type=submit]");
        await page.waitForURL(/\/start\?s=invalid/);
        await expect(page.locator("#lead-start-status")).toContainText("این شماره درست به نظر نمی‌رسد.");
        await page.reload();
        expect(posts).toHaveLength(1);
        await context.close();
    });
});

test.describe("pages", () => {
    for (const path of ["/terms", "/privacy", "/contact", "/start"]) {
        test(`${path} renders with the site's header and footer and is noindex`, async ({ page }) => {
            await openReady(page, path);
            await expect(page.locator("header")).toBeVisible();
            await expect(page.locator("footer")).toBeVisible();
            await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
        });
    }

    test("an unknown path answers 404 inside the site's layout", async ({ page }) => {
        const response = await page.goto("/no-such-page");
        expect(response?.status()).toBe(404);
        await expect(page.locator("header")).toBeVisible();
        await expect(page.locator("main h1")).toHaveText("این صفحه پیدا نشد.");
    });
});
