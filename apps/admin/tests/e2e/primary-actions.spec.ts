import { expect, type Page, test } from "@playwright/test";

/**
 * One primary per view (design-system spec §5.1, §7.2). The dev-only `PrimaryActionAudit` mounted in
 * the authenticated layout recounts the visible, enabled `[data-variant="primary"]` buttons after
 * every DOM change and sets `data-primary-conflict` on `<html>` when a view shows more than one.
 * This smoke visits the routes read-only, in Persian light, and asserts the flag stays unset.
 * Runs against a dev server (the audit is a no-op in production builds).
 */

const LOGIN_EMAIL = process.env.ADMIN_LOGIN_EMAIL ?? "admin@bulk.raayti.dev";
const LOGIN_PASSWORD = process.env.ADMIN_LOGIN_PASSWORD ?? "Passw0rd1!";

/** Recount debounce in the audit (400ms) plus slack for late widgets. */
const SETTLE_MS = 1200;

const ROUTES = [
    "/dashboard",
    "/products",
    "/products/new",
    "/products/categories",
    "/products/tags",
    "/products/brands",
    "/products/attributes",
    "/products/reviews",
    "/products/import",
    "/products/export",
    "/media",
    "/orders",
    "/orders/new",
    "/returns",
    "/coupons",
    "/customers",
    "/marketing/deals",
    "/marketing/collections",
    "/pages",
    "/design",
    "/analytics",
    "/analytics/revenue",
    "/settings/general",
    "/settings/media",
    "/tax/classes",
    "/tax/rates",
    "/shipping/zones",
    "/shipping/methods",
    "/payments",
    "/profile",
] as const;

async function login(page: Page) {
    await page.goto("/login");
    if (!page.url().includes("/login")) return;
    await page.getByLabel(/ایمیل|email/i).fill(LOGIN_EMAIL);
    await page.getByLabel(/رمز|password/i).fill(LOGIN_PASSWORD);
    await page.getByRole("button", { name: /ورود|sign in|login/i }).click();
    await page.waitForURL(/\/dashboard|\/$/);
}

test.describe("one primary action per view", () => {
    test.use({ locale: "fa-IR", colorScheme: "light" });

    for (const path of ROUTES) {
        test(`${path} shows at most one primary`, async ({ page }) => {
            await login(page);
            await page.goto(path);
            await page.waitForLoadState("networkidle");
            await page.waitForTimeout(SETTLE_MS);
            const conflict = await page.evaluate(() => document.documentElement.dataset.primaryConflict ?? null);
            expect(conflict, `${path} renders ${conflict} primary buttons`).toBeNull();
        });
    }
});
