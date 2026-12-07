import { expect, type Page, test } from "@playwright/test";

import { inShop, login } from "./support";

/**
 * End-to-end coverage for the date-filter primitive in its canonical home — the orders list
 * toolbar chip. The same chip is mounted on customers and the export wizard, but exercising one
 * concrete surface gives us full confidence in the primitive's wiring (URL round-trip, instant
 * commit, operator menu, granularity tabs, free-text input, range mode).
 *
 * NOTE: tests assume the bulk seed has run (`admin@bulk.raayti.dev` / `Passw0rd1!`). The
 * webServer in playwright.config wires that up automatically in dev; CI runs against a seeded
 * preview spin per packages/spin/README.md.
 */

/**
 * Opens the orders list's empty "created" chip: one button named after its field (a calendar icon,
 * no `+` text), "Created" in English and «تاریخ ثبت» in Persian. Returns the picker dialog, found by
 * its period tabs because the page keeps other (closed) dialogs mounted.
 */
async function openCreatedPicker(page: Page, name: string) {
    await page.getByRole("button", { name, exact: true }).click();
    const dialog = page.getByRole("dialog").filter({ has: page.getByRole("tablist") });
    await expect(dialog).toBeVisible();
    return dialog;
}

test.describe("date filter chip — Gregorian flow", () => {
    test.beforeEach(({ page }) => login(page, undefined, { locale: "en" }));

    test("opens, picks a day, and reflects the filter in the URL + chip", async ({ page }) => {
        await page.goto(inShop("/en/orders"));
        const dialog = await openCreatedPicker(page, "Created");

        /** Day buttons are named by their full date ("Tuesday, December 15th, 2026"); two months show. */
        await dialog
            .getByRole("button", { name: / 15th, \d{4}$/ })
            .first()
            .click();

        await expect(dialog).not.toBeVisible();

        await expect(page).toHaveURL(/created=before(%3A|:)\d{4}-\d{2}-15/);
        await expect(page.getByRole("button", { name: /change operator/i })).toHaveText(/before/);
    });

    test("switches operator without reopening the calendar", async ({ page }) => {
        await page.goto(inShop("/en/orders?created=before%3A2026-05-15"));
        const operatorTrigger = page.getByRole("button", { name: /change operator/i });
        await operatorTrigger.click();
        await page.getByRole("menuitemradio", { name: "after" }).click();
        await expect(page).toHaveURL(/created=after(%3A|:)2026-05-15/);
    });

    test("typed input + Apply commits a quarter", async ({ page }) => {
        await page.goto(inShop("/en/orders"));
        const dialog = await openCreatedPicker(page, "Created");

        await dialog.getByRole("combobox", { name: "Created" }).fill("Q4 2026");
        await dialog.getByRole("button", { name: /^apply/i }).click();

        await expect(dialog).not.toBeVisible();
        await expect(page).toHaveURL(/created=[a-z]+(%3A|:)2026-Q4/);
    });

    test("unreadable input says so and disables Apply", async ({ page }) => {
        await page.goto(inShop("/en/orders"));
        const dialog = await openCreatedPicker(page, "Created");

        /** Text the parser cannot read is a muted "not understood yet", not a red error. */
        await dialog.getByRole("combobox", { name: "Created" }).fill("asdfasdf");
        await expect(dialog.getByText(/not understood yet/i)).toBeVisible();
        await expect(dialog.getByRole("button", { name: /^apply/i })).toBeDisabled();
    });

    test("clear button removes the filter", async ({ page }) => {
        await page.goto(inShop("/en/orders?created=before%3A2026-05-15"));
        await page
            .getByRole("button", { name: /clear filter/i })
            .first()
            .click();
        await expect(page).toHaveURL(/^[^?]*\/en\/[^/]+\/orders\/?(\?(?!created=))?[^?]*$/);
    });
});

test.describe("date filter chip — Jalali / Persian flow", () => {
    test.beforeEach(({ page }) => login(page));

    test("renders Persian month names + Jalali year in Day grid", async ({ page }) => {
        await page.goto(inShop("/orders"));
        const dialog = await openCreatedPicker(page, "تاریخ ثبت");

        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        await expect(dialog.getByRole("grid").first()).toHaveAccessibleName(
            /(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند) (۱۴|14)\S\S/,
        );
    });

    test("commits a Jalali year filter", async ({ page }) => {
        await page.goto(inShop("/orders"));
        const dialog = await openCreatedPicker(page, "تاریخ ثبت");

        await dialog.getByRole("tab", { name: /^سال$/ }).click();
        await dialog
            .getByRole("button", { name: /1405|۱۴۰۵/ })
            .first()
            .click();
        await expect(dialog).not.toBeVisible();
        await expect(page).toHaveURL(/created=before(%3A|:)1405/);
    });
});
