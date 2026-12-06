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
