import { expect, type Page, test } from "@playwright/test";

import { inShop, login } from "./support";

/**
 * The blog post editor in a real browser (blog spec §5.3): «نوشتهٔ تازه» makes a draft and opens its
 * editor, the title and body autosave until the pill says «ذخیره شد», the slash menu inserts a
 * callout and a product card, «انتشار…» publishes now, and the list shows the post as published.
 * Runs against a spin (`BASE_URL`, see `support.ts`); it writes one post into the shop.
 */

/** The ProseMirror body (tiptap loads lazily behind a placeholder). */
function body(page: Page) {
    return page.locator(".ProseMirror[contenteditable=true]").first();
}

async function slashInsert(page: Page, query: string, label: RegExp) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(`/${query}`);
    const option = page.getByRole("listbox").getByRole("option", { name: label }).first();
    await expect(option).toBeVisible();
    await page.keyboard.press("Enter");
}

test.describe("post editor", () => {
    test.use({ locale: "fa-IR", colorScheme: "light" });

    test("creates, writes, inserts blocks, autosaves and publishes a post", async ({ page }) => {
        test.setTimeout(120_000);
        await login(page);
        await page.goto(inShop("/posts/new"));
        await page.waitForURL(/\/posts\/\d+$/, { timeout: 30_000 });

        const title = `نوشتهٔ آزمایشی ${Date.now().toString(36)}`;
        const titleField = page.getByTestId("post-title");
        await expect(titleField).toBeVisible();
        await titleField.fill(title);

        const editor = body(page);
        await expect(editor).toBeVisible({ timeout: 30_000 });
        await editor.click();
        await page.keyboard.type("این بند نخست نوشته است و برای آزمون مرورگر نوشته شده.");

        await slashInsert(page, "نکته", /نکته/);
        await page.keyboard.type("یک نکتهٔ کوتاه");
        await expect(editor.locator("[data-callout], [data-type=callout], aside").first()).toBeVisible();

        await editor.locator("p").first().click();
        await page.keyboard.press("End");
        await slashInsert(page, "محصول", /کارت محصول/);
        const pick = page.getByRole("button", { name: /انتخاب محصول/ }).first();
        await expect(pick).toBeVisible();
        await pick.click();
        const product = page.getByRole("option").first();
        await expect(product).toBeVisible({ timeout: 15_000 });
        await product.click();
        await page.keyboard.press("Escape");

        await expect(page.getByTestId("post-save-state")).toContainText("ذخیره شد", { timeout: 20_000 });

        await page.getByTestId("post-publish").click();
        await page.getByTestId("post-publish-confirm").click();
        await expect(page.getByTestId("post-view-on-store")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByTestId("post-status-section")).toContainText("منتشرشده");
        await expect(page.getByTestId("post-health")).toBeVisible();

        await page.goto(inShop("/posts"));
        await page
            .getByPlaceholder(/جست‌وجو/)
            .first()
            .fill(title);
        const row = page.getByRole("row", { name: new RegExp(title) });
        await expect(row).toBeVisible({ timeout: 15_000 });
        await expect(row).toContainText("منتشرشده");
    });
});
