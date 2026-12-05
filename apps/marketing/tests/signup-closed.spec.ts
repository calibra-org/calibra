import { expect, test } from "@playwright/test";

/**
 * While `NEXT_PUBLIC_SIGNUP_OPEN` is off (the shipped default, PLAN P9), signup does not exist for a
 * visitor: `/signup` is the 404 page and every «شروع رایگان» still opens the lead form at `/#start`.
 * The flag-on half is `tests/signup/signup.spec.ts` (`playwright.signup.config.ts`).
 */
test.describe("signup closed", () => {
    test.skip(process.env.NEXT_PUBLIC_SIGNUP_OPEN === "true", "a flag-on build is covered by the signup run");

    test("/signup is a 404 and every start CTA links to the lead form", async ({ page }, info) => {
        test.skip(info.project.name !== "1440", "one width is enough");
        const response = await page.goto("/signup?ref=hero");
        expect(response?.status()).toBe(404);
        await page.goto("/");
        for (const cta of await page.locator("a[data-ref]").all()) {
            expect(await cta.getAttribute("href")).toBe("/#start");
        }
        await expect(page.locator("dialog.mk-lead-dialog")).toHaveCount(1);
    });
});
