import { expect, test } from "@playwright/test";

import { inShop, login, SHOP } from "./support";

test("the root opens the account's only shop, in Persian by default", async ({ page }) => {
    await login(page);
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`/${SHOP}/dashboard/?$`));
    await expect(page.locator("html")).toHaveAttribute("lang", "fa");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("english locale renders LTR", async ({ page }) => {
    await login(page);
    await page.goto(inShop("/en/dashboard"));
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("the dashboard renders its KPI tiles and cards", async ({ page }) => {
    await login(page);
    await page.goto(inShop("/dashboard"));
    for (const tile of [
        /^سفارش‌های امروز$|^orders today$/i,
        /^درآمد امروز$|^revenue today$/i,
        /^در انتظار ارسال$|^awaiting shipment$/i,
        /^مشتریان جدید$|^new customers$/i,
    ]) {
        await expect(page.getByText(tile).first()).toBeVisible();
    }
    for (const card of [
        /روند فروش|sales trend/i,
        /سفارش‌ها بر اساس وضعیت|orders by status/i,
        /سفارش‌های اخیر|recent orders/i,
        /پرفروش‌ترین محصولات|best sellers/i,
    ]) {
        await expect(page.getByRole("heading", { name: card })).toBeVisible();
    }
});
