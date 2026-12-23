import { expect, test } from "@playwright/test";

import { openReady } from "../ready";

/**
 * The happy path against the real API (PLAN P9 ACCEPTANCE), run only when `SIGNUP_LIVE_API` names
 * one: the worktree API with `SIGNUP_MODE=open`, the `mock` SMS driver (its in-process gateway keeps
 * every text) and `ADMIN_URL_TEMPLATE=http://admin.localhost:3435/{slug}`, so the handoff lands on the
 * stub's admin stand-in. The code is read from the mock gateway's inbox, as a person would read the
 * SMS. Never point it at a shared database: it creates a real shop.
 *
 *   SIGNUP_LIVE_API=http://127.0.0.1:3433 pnpm exec playwright test -c playwright.signup.config.ts live
 */
const LIVE = process.env.SIGNUP_LIVE_API;

test.describe("signup against the live API", () => {
    test.skip(!LIVE, "set SIGNUP_LIVE_API to a running API with SIGNUP_MODE=open and the mock SMS driver");

    test("number, the texted code, kind, shop with samples, then the handoff with a one-time sgh_ code", async ({ page }) => {
        const phone = `0935${String(Date.now()).slice(-7)}`;
        /** `cp-` so the API's Japa fixtures sweep the shop out of the shared test database afterwards. */
        const slug = `cp-live-${Date.now().toString(36)}`;
        await openReady(page, "/signup?ref=hero&utm_source=e2e");
        /** The API silently drops a number sent under 2 s after the page hydrated (its bot check); a person is slower. */
        await page.waitForTimeout(2_100);
        await page.locator("#signup-phone").fill(phone);
        await page.getByRole("button", { name: "ادامه" }).click();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("کد تأیید را وارد کنید");

        const latest = await (await fetch(`${LIVE}/__mock/sms/api/messages/latest`)).json();
        expect(latest.data.receptor).toBe(phone);
        expect(latest.data.text).toMatch(/@raayti\.com #\d{5}$/);
        await page.locator("#signup-code").fill(latest.data.otp);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("چه چیزی می‌فروشید؟");
        await page.getByRole("button", { name: "خوراکی" }).click();
        if (page.viewportSize()!.width >= 1024) await page.getByRole("button", { name: "ادامه", exact: true }).click();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("نام فروشگاهتان چیست؟");

        await page.locator("#signup-shopName").fill("فروشگاه آزمایشی");
        await page.locator("#signup-slug").fill(slug);
        await expect(page.locator("#signup-slug-status")).toHaveText("این نشانی آزاد است.");
        const handoff = page.waitForURL(/^http:\/\/admin\.localhost:3435\/api\/signup-handoff\?code=sgh_/);
        await page.getByRole("button", { name: "ساخت فروشگاه" }).click({ clickCount: 2 });
        await handoff;

        await page.goBack();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("فروشگاهتان را بسازید");
        const check = await (await fetch(`${LIVE}/api/v1/signup/slug-check?slug=${slug}`)).json();
        expect(check.data).toMatchObject({ available: false, reason: "taken" });
    });
});
