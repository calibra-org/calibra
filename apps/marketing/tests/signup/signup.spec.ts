import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test, type TestInfo } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { openReady } from "../ready";

/**
 * Signup e2e, run by `playwright.signup.config.ts` against a finished build and the scripted API
 * stand-in (`api-stub.mjs`, which picks each case from the typed number, code or address). A sign-up
 * ends on the dashboard's handoff URL, answered by the stub's admin stand-in on :3435 (the admin app
 * is not part of this run). `MK_AUDIT_DIR` set: every step and refusal is also saved as a full-page
 * PNG under `$MK_AUDIT_DIR/<project>/`.
 */

const STUB = `http://127.0.0.1:${process.env.STUB_PORT ?? "3434"}`;

test.skip(Boolean(process.env.SIGNUP_LIVE_API), "the scripted cases need the stand-in API, not a live one");
const ADMIN = /^http:\/\/admin\.localhost:3435\/api\/signup-handoff\?/;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

const COPY = {
    phoneTitle: "فروشگاهتان را بسازید",
    codeTitle: "کد تأیید را وارد کنید",
    existingTitle: "به کدام فروشگاه می‌روید؟",
    kindTitle: "چه چیزی می‌فروشید؟",
    shopTitle: "نام فروشگاهتان چیست؟",
    buildingTitle: "فروشگاهتان را می‌سازیم",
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
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const code = (page: Page) => page.locator("#signup-code");
const preview = (page: Page) => page.getByTestId("shop-preview");
const stub = async (path: string) => (await fetch(`${STUB}/__stub/${path}`)).json();

async function sendCode(page: Page, phone: string) {
    await page.locator("#signup-phone").fill(phone);
    await button(page, "ادامه").click();
}

/** The fifth digit submits by itself. */
async function verify(page: Page, digits = "۱۱۱۱۱") {
    await expect(heading(page)).toHaveText(COPY.codeTitle);
    await code(page).fill(digits);
}

async function toKindStep(page: Page, phone = "09120000001", query = "?ref=hero") {
    await openReady(page, `/signup${query}`);
    await sendCode(page, phone);
    await verify(page);
    await expect(heading(page)).toHaveText(COPY.kindTitle);
}

/** Beside the preview a tile is chosen and «ادامه» moves on; on a narrower screen the tap itself does. */
async function choose(page: Page, kind: string) {
    await button(page, kind).click();
    if (page.viewportSize()!.width >= 1024) await button(page, "ادامه").click();
}

async function toShopStep(page: Page, phone?: string) {
    await toKindStep(page, phone);
    await choose(page, "خوراکی");
    await expect(heading(page)).toHaveText(COPY.shopTitle);
}

async function create(page: Page, slug: string, name = "گل‌فروشی بهار") {
    await page.locator("#signup-shopName").fill(name);
    await page.locator("#signup-slug").fill(slug);
    await button(page, "ساخت فروشگاه").click();
}

async function expectNoViolations(page: Page, info: TestInfo) {
    /** A step fades in over 320 ms; half-faded text is not what the contrast rule is about. */
    await page.waitForTimeout(400);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const summary = violations.map((v) => ({ rule: v.id, targets: v.nodes.slice(0, 4).map((n) => n.target.join(" ")) }));
    if (summary.length)
        await info.attach("axe.json", { body: JSON.stringify(summary, null, 2), contentType: "application/json" });
    expect(summary).toEqual([]);
}

async function expectTallTargets(page: Page) {
    for (const control of await page
        .locator("main button, main input:not([type=hidden]):not([type=checkbox]):not([tabindex='-1'])")
        .all()) {
        if (!(await control.isVisible())) continue;
        expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
}

/** A unique address per run, so the stub's per-address counts belong to this test. */
const fresh = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

test.describe("signup with JavaScript", () => {
    test("happy path: number, code, kind, shop, then the dashboard, one shop for a double click", async ({ page }, info) => {
        await openReady(page, "/signup?ref=hero&utm_source=instagram");
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page.getByRole("link", { name: "وارد شوید" })).toHaveAttribute("href", "http://admin.localhost:3435/");
        await expect(page.locator("header, footer, nav")).toHaveCount(0);
        await shot(page, info, "signup-01-phone");

        const phone = page.locator("#signup-phone");
        expect(await phone.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
        await phone.fill("۰۹۱۲۰۰۰۰۰۰۱");
        await phone.blur();
        await expect(phone).toHaveValue("۰۹۱۲ ۰۰۰ ۰۰۰۱");
        await button(page, "ادامه").click();

        await expect(heading(page)).toHaveText(COPY.codeTitle);
        await expect(code(page)).toBeFocused();
        await expect(page.getByText("۰۹۱۲****۰۰۱")).toBeVisible();
        await expect(code(page)).toHaveAttribute("autocomplete", "one-time-code");
        await expect(code(page)).toHaveAttribute("inputmode", "numeric");
        await page.keyboard.type("111");
        await shot(page, info, "signup-02-code");
        await page.keyboard.type("11");

        await expect(heading(page)).toHaveText(COPY.kindTitle);
        await expect(page.locator(".su-kinds button")).toHaveCount(8);
        await shot(page, info, "signup-03-kind");
        await choose(page, "زیبایی و بهداشت");

        await expect(heading(page)).toHaveText(COPY.shopTitle);
        const name = page.locator("#signup-shopName");
        await expect(name).toBeFocused();
        await expect(preview(page)).toHaveAttribute("data-kind", "beauty");
        await name.fill("گل‌فروشی بهار");
        await expect(page.locator("#signup-slug")).toHaveValue(/^[a-z-]+bahar$/);
        await expect(page.locator("#signup-slug-status")).toHaveText("این نشانی آزاد است.");
        await expect(preview(page).locator(".sp-head > .sp-shop")).toHaveText("گل‌فروشی بهار");

        const slug = fresh("bahar");
        await page.locator("#signup-slug").fill(slug.toUpperCase());
        await expect(page.locator("#signup-slug")).toHaveValue(slug);
        await expect(page.locator("#signup-slug-status")).toHaveText("این نشانی آزاد است.");
        await expect(preview(page).locator(".sp-url")).toHaveText(`${slug}.localhost:3003`);
        await name.fill("گل‌فروشی بهاره");
        await expect(page.locator("#signup-slug")).toHaveValue(slug);
        await expect(page.getByRole("switch")).toBeChecked();
        await shot(page, info, "signup-04-shop");

        const handoff = page.waitForURL(ADMIN);
        await button(page, "ساخت فروشگاه").click({ clickCount: 2 });
        await expect(heading(page)).toHaveText(COPY.buildingTitle);
        await shot(page, info, "signup-05-building");
        await handoff;

        expect(new URL(page.url()).searchParams.get("code")).toMatch(/^sgh_/);
        expect((await stub("creates"))[slug]).toEqual({
            keys: 1,
            calls: 1,
            body: { shop_kind: "beauty", with_samples: true, ref: "hero" },
        });

        /** Back from the dashboard: the flow is gone (cookie deleted), nothing is posted again. */
        await page.goBack();
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        expect((await stub("creates"))[slug]).toMatchObject({ keys: 1, calls: 1 });
    });

    test("skipping the kind and turning the samples off reach the API as such", async ({ page }, info) => {
        await toKindStep(page, "09120000001", "?ref=login");
        await button(page, "فعلاً رد می‌شوم").click();
        await expect(page.getByText("دستهٔ فروشگاه را انتخاب نکرده‌اید.")).toBeVisible();
        await page.getByText("شروع با چند محصول نمونه").click();
        await expect(page.getByRole("switch")).not.toBeChecked();
        await expect(preview(page)).toHaveAttribute("data-kind", "empty");
        await expect(preview(page).locator("img")).toHaveCount(0);
        await shot(page, info, "signup-04-shop-no-samples");
        const slug = fresh("khali");
        await create(page, slug);
        await expect(page.getByText("محصولات نمونه را هم می‌چینیم")).toHaveCount(0);
        await page.waitForURL(ADMIN);
        expect((await stub("creates"))[slug].body).toEqual({ with_samples: false, ref: "login" });
    });

    test("changing the kind, the browser's back and forward, and a refresh keep what was typed", async ({ page }) => {
        await toShopStep(page);
        await page.locator("#signup-shopName").fill("نان و قهوه");
        await button(page, "تغییر دسته").click();
        await expect(heading(page)).toHaveText(COPY.kindTitle);
        await expect(button(page, "خوراکی")).toHaveAttribute("aria-pressed", "true");
        await choose(page, "طلا و زیورآلات");
        await expect(page.locator("#signup-shopName")).toHaveValue("نان و قهوه");
        await expect(preview(page)).toHaveAttribute("data-kind", "jewellery");

        await page.goBack();
        await expect(heading(page)).toHaveText(COPY.kindTitle);
        await page.goForward();
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await expect(page.locator("#signup-shopName")).toHaveValue("نان و قهوه");

        await page.waitForLoadState("networkidle");
        await page.reload();
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await expect(preview(page)).toHaveAttribute("data-kind", "jewellery");
    });

    test("the own-domain dialog opens beside the address, fits, and closes back to it", async ({ page }, info) => {
        await toShopStep(page);
        const open = button(page, "دامنهٔ خودم را دارم");
        await open.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog.getByRole("listitem")).toHaveCount(3);
        expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
        await expectNoViolations(page, info);
        await shot(page, info, "shop-domain");
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(open).toBeFocused();
    });

    test("back from the code is the number again, still filled in", async ({ page }) => {
        await openReady(page, "/signup");
        await sendCode(page, "09120000001");
        await expect(heading(page)).toHaveText(COPY.codeTitle);
        await page.goBack();
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page.locator("#signup-phone")).toHaveValue("۰۹۱۲ ۰۰۰ ۰۰۰۱");
    });

    test("a dropped connection keeps the step and everything typed, and pressing again works", async ({ page }) => {
        await toShopStep(page);
        const slug = fresh("drop");
        await page.route("**/signup*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
        await create(page, slug, "آجیل مهر");
        await expect(page.locator("#signup-status")).toContainText("ارتباط با سرور برقرار نشد");
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await expect(page.locator("#signup-shopName")).toHaveValue("آجیل مهر");
        await expect(page.locator("#signup-slug")).toHaveValue(slug);
        await page.unroute("**/signup*");
        await page.route(ADMIN, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "admin" }));
        await button(page, "ساخت فروشگاه").click();
        await page.waitForURL(ADMIN);
    });

    test("beside the preview a tile is chosen, looked at and only then taken", async ({ page }) => {
        test.skip(page.viewportSize()!.width < 1024, "the preview stands beside the tiles from 1024 up");
        await toKindStep(page);
        const next = button(page, "ادامه");
        await expect(preview(page)).toHaveAttribute("data-kind", "other");
        await button(page, "مد و پوشاک").hover();
        await expect(next).toHaveAttribute("aria-disabled", "true");
        await next.hover();
        await expect(page.getByRole("tooltip")).toBeVisible();
        await next.click({ force: true });
        await expect(heading(page)).toHaveText(COPY.kindTitle);

        await button(page, "مد و پوشاک").click();
        await expect(button(page, "مد و پوشاک")).toHaveAttribute("aria-pressed", "true");
        await expect(preview(page)).toHaveAttribute("data-kind", "fashion");
        await button(page, "خوراکی").press("Enter");
        await expect(button(page, "مد و پوشاک")).toHaveAttribute("aria-pressed", "false");
        await expect(preview(page)).toHaveAttribute("data-kind", "food");
        await expect(heading(page)).toHaveText(COPY.kindTitle);
        await next.click();
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await expect(preview(page)).toHaveAttribute("data-kind", "food");
    });

    test("number refusals: mistyped, rate limited, SMS down, API down", async ({ page }, info) => {
        await openReady(page, "/signup");
        await sendCode(page, "12345");
        const phone = page.locator("#signup-phone");
        await expect(page.locator("#signup-phone-error")).toHaveText(/این شماره درست به نظر نمی‌رسد/);
        await expect(page.locator("#signup-phone-error")).toHaveAttribute("aria-live", "polite");
        await expect(phone).toHaveAttribute("aria-invalid", "true");
        await expect(phone).toBeFocused();
        await shot(page, info, "signup-err-phone-invalid");

        const status = page.locator("#signup-status");
        for (const [number, text, name] of [
            ["09120000002", "۱۵ دقیقهٔ دیگر می‌توانید کد تازه بگیرید", "signup-err-otp-rate-limited"],
            ["09120000004", "الان نتوانستیم کد را بفرستیم", "signup-err-sms-unavailable"],
            ["09120000005", "ارتباط با سرور برقرار نشد", "signup-err-down"],
        ] as const) {
            await sendCode(page, number);
            await expect(status).toContainText(text);
            await expect(status).toHaveAttribute("aria-live", "polite");
            await shot(page, info, name);
        }
    });

    test("signup closed by the API: the paused screen offers signing in", async ({ page }, info) => {
        await openReady(page, "/signup");
        await sendCode(page, "09120000003");
        await expect(heading(page)).toHaveText(COPY.pausedTitle);
        await expect(page.getByRole("link", { name: "ورود به فروشگاه" })).toHaveAttribute("href", "http://admin.localhost:3435/");
        await shot(page, info, "signup-err-paused");
    });

    test("a wrong code is tried once, a new one is typed straight over it, and a lock says for how long", async ({
        page,
    }, info) => {
        await openReady(page, "/signup");
        const phone = `0935${String(Date.now()).slice(-7)}`;
        await sendCode(page, phone);
        await verify(page, "22222");
        await expect(page.locator("#signup-code-error")).toHaveText(/کد درست نیست/);
        await expect(code(page)).toBeFocused();
        await page.waitForTimeout(500);
        expect((await stub("sms"))[phone]).toEqual({ sent: 1, tried: 1 });
        await shot(page, info, "signup-err-invalid-otp");

        await page.keyboard.type("33333");
        await expect(page.locator("#signup-status")).toContainText("چند بار کد اشتباه وارد شد. ۱۵ دقیقهٔ دیگر");
        expect((await stub("sms"))[phone]).toEqual({ sent: 1, tried: 2 });
        await shot(page, info, "signup-err-otp-locked");
    });

    test("resend waits a minute, is announced once, and the code's end is said", async ({ page }) => {
        await page.clock.install();
        await openReady(page, "/signup");
        await sendCode(page, "09120000001");
        await expect(heading(page)).toHaveText(COPY.codeTitle);
        const resend = page.locator("button[value=resend]");
        await expect(resend).toHaveAttribute("aria-disabled", "true");
        await expect(resend).toHaveText(/ارسال دوباره تا .+ ثانیهٔ دیگر/);
        const live = page.locator("form [aria-live=polite].sr-only");
        await expect(live).toHaveText("");
        await page.clock.fastForward(61_000);
        await expect(live).toHaveText("حالا می‌توانید کد تازه بگیرید.");
        await expect(resend).not.toHaveAttribute("aria-disabled", "true");
        await page.clock.fastForward(60_000);
        await expect(page.getByText("زمان این کد گذشته است؛ کد تازه بگیرید.")).toBeVisible();
        await resend.click();
        await expect(live).toHaveText("کد تازه فرستاده شد.");
        await button(page, "تغییر شماره").click();
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page.locator("#signup-phone")).toHaveValue("۰۹۱۲ ۰۰۰ ۰۰۰۱");
    });

    test("the browser reading the text message fills the code in and goes on (WebOTP)", async ({ page }) => {
        await page.addInitScript(() => {
            Object.defineProperty(window, "OTPCredential", { value: class {} });
            navigator.credentials.get = async () => ({ code: "11111" }) as unknown as Credential;
        });
        await openReady(page, "/signup");
        await sendCode(page, "09120000001");
        await expect(heading(page)).toHaveText(COPY.kindTitle);
    });

    test("a phone with shops enters one directly, with no second code", async ({ page }, info) => {
        await openReady(page, "/signup");
        await sendCode(page, "09120000006");
        await verify(page);
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await shot(page, info, "signup-03-existing");
        await page.getByRole("button", { name: "ورود به فروشگاه گل‌فروشی گل " }).click();
        await page.waitForURL(ADMIN);
    });

    test("a step posted from an older deploy's page reloads once, then shows the error page", async ({ page }, info) => {
        test.skip(info.project.name !== "1440", "one project is enough");
        /** What a new container answers for an action id it does not have (Next 16's unrecognized action). */
        await page.route("**/signup*", (route) =>
            route.request().method() === "POST"
                ? route.fulfill({
                      status: 404,
                      headers: { "x-nextjs-action-not-found": "1", "content-type": "text/plain" },
                      body: "",
                  })
                : route.fallback(),
        );
        await openReady(page, "/signup?ref=hero");
        const reloaded = page.waitForEvent("load");
        await sendCode(page, "09120000001");
        await reloaded;
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page).toHaveURL(/ref=hero/);
        /** A second one within the minute leaves the error page instead of looping. */
        await openReady(page, "/signup?ref=hero");
        await sendCode(page, "09120000001");
        await expect(heading(page)).toHaveText("مشکلی پیش آمد.");
    });

    test("a phone with shops can make another", async ({ page }) => {
        await openReady(page, "/signup");
        await sendCode(page, "09120000006");
        await verify(page);
        await button(page, "ساخت فروشگاه تازه").click();
        await expect(heading(page)).toHaveText(COPY.kindTitle);
    });

    test("entering with a spent verification leaves sign-in links; an expired one asks for a code again", async ({
        page,
    }, info) => {
        await openReady(page, "/signup");
        await sendCode(page, "09120000008");
        await verify(page);
        await page.getByRole("button", { name: "ورود به فروشگاه کهنه " }).click();
        await expect(page.locator("#signup-status")).toContainText("ورود مستقیم انجام نشد");
        await expect(page.getByRole("link", { name: "ورود به فروشگاه گل " })).toHaveAttribute(
            "href",
            "http://admin.localhost:3435/login?next=%2Fgol",
        );
        await shot(page, info, "signup-err-enter");

        await page.context().clearCookies();
        await openReady(page, "/signup");
        await sendCode(page, "09120000008");
        await verify(page);
        await page.getByRole("button", { name: "ورود به فروشگاه دیر " }).click();
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page.locator("#signup-phone")).toHaveValue("۰۹۱۲ ۰۰۰ ۰۰۰۸");
    });

    test("shop cap: the shops screen, with no new-shop button", async ({ page }, info) => {
        await toShopStep(page, "09120000007");
        await create(page, fresh("cap"));
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await expect(page.locator("#signup-status")).toContainText("به سقف ۲ فروشگاه رسیده‌اید");
        await expect(button(page, "ساخت فروشگاه تازه")).toHaveCount(0);
        await expect(page.getByRole("link", { name: "ورود به حساب کاربری" })).toBeVisible();
        await shot(page, info, "signup-err-shop-cap");
    });

    test("an address from the name that is taken becomes the first free one, without an error", async ({ page }) => {
        await toShopStep(page);
        await page.locator("#signup-shopName").fill("Taken");
        await expect(page.locator("#signup-slug")).toHaveValue("taken-shop");
        await expect(page.locator("#signup-slug-status")).toHaveText("نشانی ساده‌تر آزاد نبود؛ این یکی آزاد است.");
        await expect(page.locator("#signup-slug")).not.toHaveAttribute("aria-invalid", "true");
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
        await expect(status).toHaveText("نشانی دست‌کم ۳ کاراکتر است.");
        await shot(page, info, "signup-err-slug-live");

        await create(page, "taken");
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await expect(status).toHaveText(/این نشانی قبلاً گرفته شده است/);
        await expect(slug).toBeFocused();
        await expect(slug).toHaveAttribute("aria-invalid", "true");
        await expect(page.locator("#signup-shopName")).toHaveValue("گل‌فروشی بهار");
        await shot(page, info, "signup-err-slug-taken");
        await button(page, "استفاده از نشانی taken-shop").click();
        await expect(slug).toHaveValue("taken-shop");
        await expect(status).toHaveText("این نشانی آزاد است.");

        await create(page, "busy");
        await expect(page.locator("#signup-status")).toContainText("فروشگاهتان در حال ساخت است");
        await shot(page, info, "signup-err-in-progress");
    });

    test("an expired verification asks for a code again and returns to the shop as it was filled in", async ({ page }, info) => {
        await toShopStep(page);
        await create(page, "expired", "نان و قهوه");
        await expect(heading(page)).toHaveText(COPY.phoneTitle);
        await expect(page.locator("#signup-status")).toContainText("زمان تأیید شماره گذشت");
        await expect(page.locator("#signup-phone")).toHaveValue("۰۹۱۲ ۰۰۰ ۰۰۰۱");
        await shot(page, info, "signup-err-verification-expired");
        await button(page, "ادامه").click();
        await verify(page);
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await expect(page.locator("#signup-shopName")).toHaveValue("نان و قهوه");
        await expect(preview(page)).toHaveAttribute("data-kind", "food");
    });

    test("a verification already used shows the shop it made", async ({ page }, info) => {
        await toShopStep(page);
        await create(page, "used");
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await expect(page.locator("#signup-status")).toContainText("با این تأیید قبلاً فروشگاهی ساخته شده است");
        await expect(page.getByRole("link", { name: "ورود به فروشگاه گل " })).toBeVisible();
        await shot(page, info, "signup-err-verification-used");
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

    test("on a slow line the kind moves on at once, a press says it was heard, and a second one is held", async ({ page }) => {
        await openReady(page, "/signup");
        const phone = `0936${String(Date.now()).slice(-7)}`;
        await page.route("**/signup*", async (route) => {
            if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1_500));
            await route.continue();
        });
        await page.locator("#signup-phone").fill(phone);
        const go = page.locator("button[value=phone]");
        await go.click();
        await expect(go).toHaveAttribute("aria-disabled", "true");
        await expect(go).not.toHaveText("ادامه");
        await go.click({ force: true });
        await verify(page);
        await expect(heading(page)).toHaveText(COPY.kindTitle);
        expect((await stub("sms"))[phone]).toEqual({ sent: 1, tried: 1 });

        await choose(page, "خوراکی");
        await expect(heading(page)).toHaveText(COPY.shopTitle, { timeout: 500 });
        const slug = fresh("kond");
        await create(page, slug);
        await expect(heading(page)).toHaveText(COPY.buildingTitle, { timeout: 500 });
        await page.waitForURL(ADMIN);
        expect((await stub("creates"))[slug].body).toMatchObject({ shop_kind: "food" });
    });

    test("nothing moves under reduced motion", async ({ page }, info) => {
        test.skip(!info.project.name.endsWith("reduced-motion"), "the reduced-motion projects");
        await toShopStep(page);
        await page.evaluate(() => {
            const seen: number[] = [];
            (window as unknown as { transitions: number[] }).transitions = seen;
            const start = document.startViewTransition?.bind(document);
            if (start) {
                document.startViewTransition = (...args) => {
                    seen.push(1);
                    return start(...args);
                };
            }
        });
        await page.route("**/signup*", async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 1_000));
            await route.continue();
        });
        await create(page, fresh("aram"));
        await expect(heading(page)).toHaveText(COPY.buildingTitle);
        expect(await page.evaluate(() => (window as unknown as { transitions: number[] }).transitions)).toEqual([]);
        expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    });

    test("the kinds fit a phone's screen, and no step scrolls sideways", async ({ page }) => {
        const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await openReady(page, "/signup");
        expect(await sideways()).toBe(0);
        await sendCode(page, "09120000001");
        await verify(page);
        await expect(heading(page)).toHaveText(COPY.kindTitle);
        const skip = (await button(page, "فعلاً رد می‌شوم").boundingBox())!;
        expect(skip.y + skip.height).toBeLessThan(page.viewportSize()!.height);
        expect(await sideways()).toBe(0);
        await choose(page, "خوراکی");
        await page.locator("#signup-shopName").fill("فروشگاه بزرگ صنایع دستی و هدیه‌های اصیل ایرانی خانوادهٔ");
        expect(await sideways()).toBe(0);
    });

    test("a11y: every step and an error state pass axe; targets are at least 44px", async ({ page }, info) => {
        await openReady(page, "/signup");
        await expectNoViolations(page, info);
        await expectTallTargets(page);
        await sendCode(page, "12345");
        await expectNoViolations(page, info);
        await sendCode(page, "09120000006");
        await expect(heading(page)).toHaveText(COPY.codeTitle);
        await expectNoViolations(page, info);
        await expectTallTargets(page);
        await verify(page);
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await expectNoViolations(page, info);
        await expectTallTargets(page);
        await button(page, "ساخت فروشگاه تازه").click();
        await expect(heading(page)).toHaveText(COPY.kindTitle);
        await expectNoViolations(page, info);
        await expectTallTargets(page);
        await choose(page, "خوراکی");
        await page.locator("#signup-slug").fill("taken");
        await expect(page.locator("#signup-slug-status")).toHaveText("این نشانی قبلاً گرفته شده است.");
        await expectNoViolations(page, info);
        await expectTallTargets(page);
    });
});

test.describe("signup without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("number, code, kind and shop as plain form posts, then a redirect to the dashboard", async ({ page }, info) => {
        await page.goto("/signup?ref=final");
        await sendCode(page, "12345");
        await expect(page).toHaveURL(/\/signup\?e=E_PHONE_INVALID&ref=final$/);
        await expect(page.locator("#signup-phone")).toHaveValue("12345");
        await expect(page.locator("#signup-phone-error")).toHaveText(/این شماره درست به نظر نمی‌رسد/);
        await shot(page, info, "signup-nojs-err-phone");

        await sendCode(page, "09120000001");
        await expect(page).toHaveURL(/\/signup$/);
        await expect(heading(page)).toHaveText(COPY.codeTitle);
        await code(page).fill("22222");
        await button(page, "تأیید و ادامه").click();
        await expect(page).toHaveURL(/e=E_INVALID_OTP/);
        await expect(page.locator("#signup-code-error")).toHaveText(/کد درست نیست/);
        await shot(page, info, "signup-nojs-code");
        await code(page).fill("11111");
        await button(page, "تأیید و ادامه").click();

        await expect(heading(page)).toHaveText(COPY.kindTitle);
        await button(page, "خوراکی").click();
        await expect(heading(page)).toHaveText(COPY.shopTitle);
        await button(page, "تغییر دسته").click();
        await expect(heading(page)).toHaveText(COPY.kindTitle);
        await button(page, "طلا و زیورآلات").click();
        await expect(preview(page)).toHaveAttribute("data-kind", "jewellery");

        await page.locator("#signup-shopName").fill("گل‌فروشی بهار");
        await page.getByRole("switch").uncheck();
        await button(page, "ساخت فروشگاه").click();
        await expect(page).toHaveURL(/e=E_SLUG_CONFIRM/);
        await expect(page.locator("#signup-slug")).toHaveValue(/^[a-z-]+bahar$/);
        await expect(page.locator("#signup-slug-status")).toContainText("این نشانی را از روی نام فروشگاه ساختیم");
        await expect(page.getByRole("switch")).not.toBeChecked();
        await shot(page, info, "signup-nojs-slug-confirm");

        await page.locator("#signup-slug").fill("taken");
        await button(page, "ساخت فروشگاه").click();
        await expect(page).toHaveURL(/e=E_SLUG_TAKEN/);
        await expect(page.locator("#signup-shopName")).toHaveValue("گل‌فروشی بهار");
        await expect(page.locator("#signup-slug-status")).toHaveText(/این نشانی قبلاً گرفته شده است/);

        const slug = fresh("nojs");
        await page.locator("#signup-slug").fill(slug);
        await button(page, "ساخت فروشگاه").click();
        await page.waitForURL(ADMIN);
        expect((await stub("creates"))[slug]).toEqual({
            keys: 1,
            calls: 1,
            body: { shop_kind: "jewellery", with_samples: false, ref: "final" },
        });
    });

    test("a phone with shops enters one with a plain post", async ({ page }) => {
        await page.goto("/signup");
        await sendCode(page, "09120000006");
        await code(page).fill("11111");
        await button(page, "تأیید و ادامه").click();
        await expect(heading(page)).toHaveText(COPY.existingTitle);
        await page.getByRole("button", { name: "ورود به فروشگاه گل‌فروشی گل " }).click();
        await page.waitForURL(ADMIN);
    });
});

test.describe("the landing's ways in", () => {
    test("every start CTA goes to /signup with its ref; «ورود» goes to the dashboard", async ({ page }, info) => {
        test.skip(info.project.name !== "1440", "one width is enough for the markup");
        await openReady(page, "/");
        const ctas = page.locator("a[data-ref]");
        expect(await ctas.count()).toBeGreaterThanOrEqual(3);
        for (const cta of await ctas.all()) {
            const ref = await cta.getAttribute("data-ref");
            expect(await cta.getAttribute("href")).toBe(`/signup?ref=${ref}`);
        }
        const signIn = page.getByRole("link", { name: "ورود", exact: true });
        await expect(signIn).toHaveCount(2);
        for (const link of await signIn.all()) expect(await link.getAttribute("href")).toBe("http://admin.localhost:3435/");
        await expect(page.locator("#mk-menu a", { hasText: "ورود" })).toHaveAttribute("href", "http://admin.localhost:3435/");
        await expect(page.getByText("۱۴ روز رایگان · بدون پرداخت برای شروع")).toBeVisible();
        await expect(page.getByText("اگر اشتراک را ادامه ندهید؟")).toBeAttached();
        await expect(page.getByText("بعد از ۱۴ روز چه می‌شود؟")).toBeAttached();
        await page.locator("main a[data-ref=hero]").click();
        await expect(page).toHaveURL(/\/signup\?ref=hero$/);
        await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    });
});
