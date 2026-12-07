import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test, type TestInfo } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { openReady } from "../ready";

/**
 * Signup e2e (PLAN P9 ACCEPTANCE), run by `playwright.signup.config.ts` against a flag-on build and
 * the scripted API stand-in (`api-stub.mjs`, which picks each case from the typed number, code or
 * address). The happy path ends on the new shop's admin handoff URL, answered by the stub's admin
 * stand-in on :3435 (the admin app is not part of this run). `MK_AUDIT_DIR` set: every step and refusal is also saved
 * as a full-page PNG under `$MK_AUDIT_DIR/<project>/`.
 */

const STUB = `http://127.0.0.1:${process.env.STUB_PORT ?? "3434"}`;

test.skip(Boolean(process.env.SIGNUP_LIVE_API), "the scripted cases need the stand-in API, not a live one");
const ADMIN = /^http:\/\/admin\.localhost:3435\/api\/signup-handoff\?/;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

const COPY = {
    phoneTitle: "فروشگاهتان را بسازید",
    codeTitle: "کد تأیید را وارد کنید",
    shopTitle: "فروشگاهتان چه نامی دارد؟",
    existingTitle: "با این شماره فروشگاه دارید",
    buildingTitle: "در حال ساخت فروشگاه شما…",
    readyTitle: "فروشگاهتان ساخته شد",
    pausedTitle: "ثبت‌نام آنلاین فعلاً بسته است",
};

/** A full-page capture for the reviewer, only when `MK_AUDIT_DIR` is set; always attached to the report. */
async function shot(page: Page, info: TestInfo, name: string) {
    await page.evaluate(() => document.fonts.ready);
    const body = await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" });
    await info.attach(`${name}.png`, { body, contentType: "image/png" });
    const dir = process.env.MK_AUDIT_DIR;
    if (!dir) return;
    const folder = join(dir, info.project.name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${name}.png`), body);
}

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

async function sendCode(page: Page, phone: string, { terms = true } = {}) {
    await page.locator("#signup-phone").fill(phone);
    if (terms) await page.locator("#signup-terms").check();
    await page.getByRole("button", { name: "دریافت کد" }).click();
}

async function verify(page: Page, code = "۱۱۱۱۱") {
    await expect(heading(page)).toHaveText(COPY.codeTitle);
    await page.locator("#signup-code").fill(code);
    await page.getByRole("button", { name: "تأیید و ادامه" }).click();
}

async function toShopStep(page: Page, phone = "09120000001") {
    await openReady(page, "/signup?ref=hero");
    await sendCode(page, phone);
    await verify(page);
    await expect(heading(page)).toHaveText(COPY.shopTitle);
}

async function create(page: Page, slug: string, name = "گل‌فروشی بهار") {
    await page.locator("#signup-shopName").fill(name);
    await page.locator("#signup-slug").fill(slug);
    await page.getByRole("button", { name: "ساخت فروشگاه" }).click();
}

async function expectNoViolations(page: Page, info: TestInfo) {
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const summary = violations.map((v) => ({ rule: v.id, targets: v.nodes.slice(0, 4).map((n) => n.target.join(" ")) }));
    if (summary.length)
        await info.attach("axe.json", { body: JSON.stringify(summary, null, 2), contentType: "application/json" });
    expect(summary).toEqual([]);
}

/** A unique address per run, so the stub's per-address counts belong to this test. */
const fresh = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

test.describe("signup with JavaScript", () => {
    test("happy path: number, code, shop, building, then the new shop's admin handoff, one shop for a double click", async ({
        page,
    }, info) => {
        await openReady(page, "/signup?ref=hero&utm_source=instagram");
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await shot(page, info, "signup-01-phone");

        const phone = page.locator("#signup-phone");
        expect(await phone.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
        await phone.fill("۰۹۱۲۰۰۰۰۰۰۱");
        await phone.blur();
        await expect(phone).toHaveValue("۰۹۱۲ ۰۰۰ ۰۰۰۱");
        await page.locator("#signup-terms").check();
        await page.getByRole("button", { name: "دریافت کد" }).click();

        await expect(heading(page)).toHaveText(COPY.codeTitle);
        await expect(heading(page)).toBeFocused();
        await expect(page.getByText("۰۹۱۲****۰۰۱")).toBeVisible();
        await expect(page.locator("#signup-code")).toHaveAttribute("autocomplete", "one-time-code");
        await expect(page.locator("#signup-code")).toHaveAttribute("inputmode", "numeric");
        await shot(page, info, "signup-02-code");

        await page.locator("#signup-code").fill("۱۱۱۱۱");
        await page.getByRole("button", { name: "تأیید و ادامه" }).click();
        await expect(heading(page)).toHaveText(COPY.shopTitle);

        const slug = fresh("bahar");
        await page.locator("#signup-shopName").fill("گل‌فروشی بهار");
        await page.locator("#signup-slug").fill(slug.toUpperCase());
        await expect(page.locator("#signup-slug-status")).toHaveText("این نشانی آزاد است.");
        await expect(page.locator("#signup-slug-preview bdi")).toHaveText(`${slug}.localhost:3003`);
        await shot(page, info, "signup-04-shop");

        /** The double click's second press lands on the building screen and blurs, so focus moves are recorded as they happen. */
        await page.evaluate(() => {
            const seen: string[] = [];
            (window as unknown as { focusedHeadings: string[] }).focusedHeadings = seen;
            document.addEventListener("focusin", (event) => {
                if (event.target instanceof HTMLHeadingElement) seen.push(event.target.textContent ?? "");
            });
        });
        const handoff = page.waitForURL(ADMIN);
        await page.getByRole("button", { name: "ساخت فروشگاه" }).click({ clickCount: 2 });
        await expect(heading(page)).toHaveText(COPY.buildingTitle);
        expect(await page.evaluate(() => (window as unknown as { focusedHeadings: string[] }).focusedHeadings)).toContain(
            COPY.buildingTitle,
        );
        await page.waitForTimeout(250);
        await shot(page, info, "signup-05-building");
        await handoff;

        const url = new URL(page.url());
        expect(url.hostname).toBe("admin.localhost");
        expect(url.pathname).toBe("/api/signup-handoff");
        expect(url.searchParams.get("code")).toMatch(/^sgh_/);
        const creates = await (await fetch(`${STUB}/__stub/creates`)).json();
        expect(creates[slug]).toEqual({ keys: 1, calls: 1 });

        /** Back from the admin: the flow is gone (cookie deleted), nothing is posted again. */
        await page.goBack();
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        expect((await (await fetch(`${STUB}/__stub/creates`)).json())[slug]).toEqual({ keys: 1, calls: 1 });
    });

    test("number refusals: mistyped, terms unticked, rate limited, SMS down, API down", async ({ page }, info) => {
        await openReady(page, "/signup");
        await sendCode(page, "12345");
        const phone = page.locator("#signup-phone");
        await expect(page.locator("#signup-phone-error")).toHaveText(/این شماره درست به نظر نمی‌رسد/);
        await expect(page.locator("#signup-phone-error")).toHaveAttribute("aria-live", "polite");
        await expect(phone).toHaveAttribute("aria-invalid", "true");
        await expect(phone).toBeFocused();
        await shot(page, info, "signup-err-phone-invalid");

        await page.locator("#signup-terms").uncheck();
        await phone.fill("09120000001");
        await page.getByRole("button", { name: "دریافت کد" }).click();
        await expect(page.locator("#signup-terms-error")).toHaveText(/شرایط استفاده و حریم خصوصی را بپذیرید/);
        await expect(page.locator("#signup-terms")).toBeFocused();
        await shot(page, info, "signup-err-terms");

        const status = page.locator("#signup-status");
        for (const [number, text, name] of [
            ["09120000002", "۱۵ دقیقهٔ دیگر دوباره امتحان کنید", "signup-err-otp-rate-limited"],
            ["09120000004", "الان نتوانستیم کد را بفرستیم", "signup-err-sms-unavailable"],
            ["09120000005", "بعداً دوباره امتحان کنید", "signup-err-down"],
        ] as const) {
            await phone.fill(number);
            await page.locator("#signup-terms").check();
            await page.getByRole("button", { name: "دریافت کد" }).click();
            await expect(status).toContainText(text);
            await expect(status).toHaveAttribute("aria-live", "polite");
            /** The SMS outage's next action: leave the number on the lead form. */
            if (number === "09120000004") await expect(status.getByRole("link")).toHaveAttribute("href", "/start");
            await shot(page, info, name);
        }
    });

    test("signup closed by the API: the paused screen sends the visitor to the lead form", async ({ page }, info) => {
        await openReady(page, "/signup");
        await sendCode(page, "09120000003");
        await expect(heading(page)).toHaveText(COPY.pausedTitle);
        await expect(page.getByRole("link", { name: "ثبت شماره" })).toHaveAttribute("href", "/start");
        await shot(page, info, "signup-err-paused");
    });

    test("code refusals: wrong code, locked; the resend countdown speaks only at zero", async ({ page }, info) => {
        await page.clock.install();
        await openReady(page, "/signup");
        await sendCode(page, "09120000001");
        await expect(heading(page)).toHaveText(COPY.codeTitle);
        const resend = page.getByRole("button", { name: "ارسال دوبارهٔ کد" });
        await expect(resend).toHaveAttribute("aria-disabled", "true");
        const live = page.locator("form [aria-live=polite].sr-only");
        await expect(live).toHaveText("");

        await page.locator("#signup-code").fill("22222");
        await page.getByRole("button", { name: "تأیید و ادامه" }).click();
        await expect(page.locator("#signup-code-error")).toHaveText(/کد درست نیست/);
        await expect(page.locator("#signup-code")).toBeFocused();
        await shot(page, info, "signup-err-invalid-otp");

        await page.locator("#signup-code").fill("33333");
        await page.getByRole("button", { name: "تأیید و ادامه" }).click();
        await expect(page.locator("#signup-status")).toContainText("چند بار کد اشتباه وارد شد. ۱۵ دقیقهٔ دیگر");
        await shot(page, info, "signup-err-otp-locked");

        await page.clock.fastForward(61_000);
        await expect(live).toHaveText("حالا می‌توانید کد تازه بگیرید.");
        await expect(resend).not.toHaveAttribute("aria-disabled", "true");
        await page.clock.fastForward(60_000);
        await expect(page.locator("#signup-code-hint")).toHaveText("زمان این کد گذشته است؛ کد تازه بگیرید.");

        await page.getByRole("button", { name: "ویرایش شماره" }).click();
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page.locator("#signup-phone")).toHaveValue("09120000001");
    });

    test("a phone that owns a shop chooses between signing in and a new shop", async ({ page }, info) => {
        await openReady(page, "/signup");
        await sendCode(page, "09120000006");
        await verify(page);
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await expect(page.getByRole("link", { name: "ورود به حساب کاربری" })).toHaveAttribute(
            "href",
            "http://admin.localhost:3435/",
        );
        await expect(page.getByRole("link", { name: "ورود به فروشگاه «گل‌فروشی گل»" })).toHaveAttribute(
            "href",
            "http://admin.localhost:3435/login?next=%2Fgol",
        );
        await shot(page, info, "signup-03-existing");
        await page.getByRole("button", { name: "ساخت فروشگاه تازه" }).click();
        await expect(heading(page)).toHaveText(COPY.shopTitle);
    });

    test("shop cap: the shops screen, with no new-shop button", async ({ page }, info) => {
        await toShopStep(page, "09120000007");
        await create(page, fresh("cap"));
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await expect(page.locator("#signup-status")).toContainText("به سقف ۲ فروشگاه رسیده‌اید");
        await expect(page.getByRole("button", { name: "ساخت فروشگاه تازه" })).toHaveCount(0);
        await expect(page.locator("#signup-status + form button[value=restart]")).toHaveCount(1);
        await shot(page, info, "signup-err-shop-cap");
    });

    test("address refusals: live reasons and suggestion chips, taken on submit with fields kept, in progress", async ({
        page,
    }, info) => {
        await toShopStep(page);
        const slug = page.locator("#signup-slug");
        const status = page.locator("#signup-slug-status");

        await slug.fill("shop");
        await expect(status).toHaveText("این نشانی برای خود رایتی کنار گذاشته شده است.");
        await slug.fill("ab");
        await expect(status).toHaveText("نشانی دست‌کم ۳ نویسه است.");
        await shot(page, info, "signup-err-slug-live");

        await create(page, "taken");
        await expect(status).toHaveText(/این نشانی قبلاً گرفته شده است/);
        await expect(slug).toBeFocused();
        await expect(slug).toHaveAttribute("aria-invalid", "true");
        await expect(page.locator("#signup-shopName")).toHaveValue("گل‌فروشی بهار");
        await shot(page, info, "signup-err-slug-taken");
        await page.getByRole("button", { name: "استفاده از نشانی taken-shop" }).click();
        await expect(slug).toHaveValue("taken-shop");
        await expect(status).toHaveText("این نشانی آزاد است.");

        await create(page, "busy");
        await expect(page.locator("#signup-status")).toContainText("فروشگاهتان در حال ساخت است");
        await shot(page, info, "signup-err-in-progress");
    });

    test("verification expired restarts at the number; verification used shows the shop it made", async ({ page }, info) => {
        await toShopStep(page);
        await create(page, "used");
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await expect(page.locator("#signup-status")).toContainText("با این تأیید قبلاً فروشگاهی ساخته شده است");
        await shot(page, info, "signup-err-verification-used");

        await page.context().clearCookies();
        await toShopStep(page);
        await create(page, "expired");
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page.locator("#signup-status")).toContainText("زمان تأیید شماره گذشت");
        await shot(page, info, "signup-err-verification-expired");
    });

    test("a handoff URL off the admin origin is never followed: the sign-in link instead", async ({ page }, info) => {
        await toShopStep(page);
        await create(page, "badhandoff");
        await expect(heading(page)).toHaveText(COPY.readyTitle);
        await expect(page.getByRole("link", { name: "ورود به پنل فروشگاه" })).toHaveAttribute(
            "href",
            "http://admin.localhost:3435/login?from=signup&next=%2Fbadhandoff",
        );
        expect(page.url()).not.toContain("evil.example");
        await shot(page, info, "signup-err-handoff");
    });

    test("a11y: every step and an error state pass axe; targets are at least 44px", async ({ page }, info) => {
        await openReady(page, "/signup");
        await expectNoViolations(page, info);
        for (const control of await page
            .locator("main button, main input:not([type=hidden]):not([type=checkbox]):not([tabindex='-1'])")
            .all()) {
            if (!(await control.isVisible())) continue;
            expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
        }
        await sendCode(page, "12345");
        await expectNoViolations(page, info);
        await page.locator("#signup-phone").fill("09120000001");
        await page.getByRole("button", { name: "دریافت کد" }).click();
        await expect(heading(page)).toHaveText(COPY.codeTitle);
        await expectNoViolations(page, info);
        await verify(page);
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await page.locator("#signup-slug").fill("taken");
        await expect(page.locator("#signup-slug-status")).toHaveText("این نشانی قبلاً گرفته شده است.");
        await expectNoViolations(page, info);
    });
});

test.describe("signup without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("number, code and shop as plain form posts, then a redirect to the admin handoff", async ({ page }, info) => {
        await page.goto("/signup?ref=final");
        await sendCode(page, "12345");
        await expect(page).toHaveURL(/\/signup\?e=E_PHONE_INVALID$/);
        await expect(page.locator("#signup-phone")).toHaveValue("12345");
        await expect(page.locator("#signup-phone-error")).toHaveText(/این شماره درست به نظر نمی‌رسد/);
        await shot(page, info, "signup-nojs-err-phone");

        await page.locator("#signup-phone").fill("09120000001");
        await page.locator("#signup-terms").check();
        await page.getByRole("button", { name: "دریافت کد" }).click();
        await expect(page).toHaveURL(/\/signup$/);
        await expect(heading(page)).toHaveText(COPY.codeTitle);

        await page.locator("#signup-code").fill("22222");
        await page.getByRole("button", { name: "تأیید و ادامه" }).click();
        await expect(page).toHaveURL(/e=E_INVALID_OTP/);
        await expect(page.locator("#signup-code-error")).toHaveText(/کد درست نیست/);

        await page.locator("#signup-code").fill("11111");
        await page.getByRole("button", { name: "تأیید و ادامه" }).click();
        await expect(heading(page)).toHaveText(COPY.shopTitle);

        await page.locator("#signup-shopName").fill("گل‌فروشی بهار");
        await page.locator("#signup-slug").fill("taken");
        await page.getByRole("button", { name: "ساخت فروشگاه" }).click();
        await expect(page).toHaveURL(/e=E_SLUG_TAKEN/);
        await expect(page.locator("#signup-shopName")).toHaveValue("گل‌فروشی بهار");
        await expect(page.locator("#signup-slug-status")).toHaveText(/این نشانی قبلاً گرفته شده است/);
        await shot(page, info, "signup-nojs-err-slug-taken");

        const slug = fresh("nojs");
        await page.locator("#signup-slug").fill(slug);
        await page.getByRole("button", { name: "ساخت فروشگاه" }).click();
        await page.waitForURL(ADMIN);
        expect(new URL(page.url()).hostname).toBe("admin.localhost");
        expect((await (await fetch(`${STUB}/__stub/creates`)).json())[slug]).toEqual({ keys: 1, calls: 1 });
    });
});

test.describe("the landing with signup open", () => {
    test("every start CTA goes to /signup with its ref; no lead dialog; the trial copy shows", async ({ page }, info) => {
        test.skip(info.project.name !== "1440", "one width is enough for the markup");
        await openReady(page, "/");
        const ctas = page.locator("a[data-ref]");
        expect(await ctas.count()).toBeGreaterThanOrEqual(3);
        for (const cta of await ctas.all()) {
            const ref = await cta.getAttribute("data-ref");
            expect(await cta.getAttribute("href")).toBe(`/signup?ref=${ref}`);
        }
        await expect(page.locator("dialog")).toHaveCount(0);
        await expect(page.locator("#start")).toHaveCount(0);
        await expect(page.getByText("۱۴ روز رایگان · بدون پرداخت برای شروع")).toBeVisible();
        await expect(page.getByText("اگر اشتراک را ادامه ندهید؟")).toBeAttached();
        await expect(page.getByText("بعد از ۱۴ روز چه می‌شود؟")).toBeAttached();
        await page.locator("main a[data-ref=hero]").click();
        await expect(page).toHaveURL(/\/signup\?ref=hero$/);
        await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    });
});
