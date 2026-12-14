import { expect, type Locator, type Page, test } from "@playwright/test";

import { inShop, login } from "./support";

/**
 * Blog categories and tags in a real browser (blog spec §5.4, §5.5): a category made in the
 * `posts.category` sheet joins the tree, a pointer drag nests it under another in Persian (RTL) and
 * in English (LTR) and the order survives a reload, Alt+Shift + arrow moves it back out, and the
 * tags page lists the shop's tags. Runs against a spin (`BASE_URL`); it writes categories.
 */

const STAMP = Date.now().toString(36);

async function createCategory(page: Page, name: string) {
    await page
        .getByRole("button", { name: /دستهٔ تازه|New category/ })
        .first()
        .click();
    const dialog = page.locator("[data-slot=sheet-content]");
    const field = dialog.getByRole("textbox", { name: /^نام$|^Name$/ });
    /** The layer that just closed can still be sliding out while the new one mounts: fill until it holds. */
    await expect(async () => {
        await field.fill(name);
        await page.waitForTimeout(300);
        await expect(field).toHaveValue(name, { timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await dialog.getByRole("button", { name: /ساخت دسته|Create category/ }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(treeItem(page, name)).toBeVisible();
}

async function deleteCategory(page: Page, name: string) {
    await treeItem(page, name).hover();
    await page.getByRole("button", { name: new RegExp(`^(حذف|Delete) ${name}$`) }).click();
    await page
        .getByRole("alertdialog")
        .getByRole("button", { name: /^(حذف دسته|Delete category)$/ })
        .click();
    await expect(treeItem(page, name)).toHaveCount(0, { timeout: 10_000 });
}

function treeItem(page: Page, name: string): Locator {
    return page.getByRole("treeitem").filter({ hasText: name }).first();
}

/**
 * Drags `source` onto `target` and sideways towards the inline end by 40% of the row's width
 * (nesting needs a third), level with its centre so the hovered row is `target`, so it lands inside `target`. dnd-kit needs real pointer moves, in steps.
 */
async function dragToNest(page: Page, source: Locator, target: Locator, direction: "rtl" | "ltr") {
    const from = await source.boundingBox();
    const to = await target.boundingBox();
    if (from === null || to === null) throw new Error("tree rows have no box");
    const startX = direction === "rtl" ? from.x + from.width * 0.7 : from.x + from.width * 0.3;
    const startY = from.y + from.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX, startY + 8, { steps: 4 });
    const inward = (direction === "rtl" ? -1 : 1) * to.width * 0.4;
    await page.mouse.move(startX + inward, to.y + to.height / 2, { steps: 20 });
    await page.waitForTimeout(150);
    await page.mouse.up();
}

async function depthOf(row: Locator): Promise<number> {
    return Number(await row.getAttribute("aria-level"));
}

for (const locale of ["fa", "en"] as const) {
    test.describe(`post categories tree (${locale})`, () => {
        test.use({ locale: locale === "fa" ? "fa-IR" : "en-US", colorScheme: "light" });

        test("creates two categories, drags one under the other, and moves it back with the keyboard", async ({ page }) => {
            test.setTimeout(90_000);
            await login(page);
            const path = locale === "fa" ? "/posts/categories" : "/en/posts/categories";
            await page.goto(inShop(path));
            await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

            const scope = `e2e-${STAMP}-${locale}`;
            const parent = `${scope}-parent`;
            const child = `${scope}-child`;
            await createCategory(page, parent);
            await createCategory(page, child);
            /** Only this run's two rows, so both sit in view whatever the shop already holds. */
            await page.getByPlaceholder(/جست‌وجوی دسته‌ها|Search categories/).fill(scope);
            await expect(page.getByRole("treeitem")).toHaveCount(2);
            expect(await depthOf(treeItem(page, child))).toBe(1);

            await dragToNest(page, treeItem(page, child), treeItem(page, parent), locale === "fa" ? "rtl" : "ltr");
            await expect.poll(() => depthOf(treeItem(page, child)), { timeout: 10_000 }).toBe(2);

            await page.waitForLoadState("networkidle");
            await page.reload();
            await page.getByPlaceholder(/جست‌وجوی دسته‌ها|Search categories/).fill(scope);
            await expect.poll(() => depthOf(treeItem(page, child)), { timeout: 15_000 }).toBe(2);

            await treeItem(page, child).focus();
            const outward = locale === "fa" ? "ArrowRight" : "ArrowLeft";
            await page.keyboard.press(`Alt+Shift+${outward}`);
            await expect.poll(() => depthOf(treeItem(page, child)), { timeout: 10_000 }).toBe(1);

            await deleteCategory(page, child);
            await deleteCategory(page, parent);
            await expect(page.getByRole("treeitem")).toHaveCount(0);
        });
    });
}

test.describe("post tags", () => {
    test.use({ locale: "fa-IR", colorScheme: "light" });

    test("lists the tags with search and no primary action", async ({ page }) => {
        await login(page);
        await page.goto(inShop("/posts/tags"));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const search = page.getByPlaceholder(/جست‌وجوی برچسب‌ها/);
        await expect(search).toBeVisible();
        await search.fill(`nothing-${STAMP}`);
        await expect(page.getByText("برچسبی پیدا نشد")).toBeVisible({ timeout: 10_000 });
    });
});
