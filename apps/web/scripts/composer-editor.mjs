#!/usr/bin/env node
/**
 * The Composer editor's UX on a running stack, at 1440px and 390px: the first-run tour, hover and
 * selection chrome on the canvas, the floating toolbar (move, hide per device, settings), the "+"
 * gallery (insert → undo), keyboard moves in the outline with their live-region announcement,
 * undo / redo shortcuts, the phone preview with the striped "hidden on phone" veil, publish with
 * its change summary, the versions list with a one-click rollback, and the soft lock (a second
 * editor opens read-only, takes over, the first is told). Screenshots of every step.
 *
 * ```sh
 * node apps/web/scripts/composer-editor.mjs --admin http://admin.localhost:3001/electro \
 *     --shop http://electro.shops.localhost:3000 --email admin@electro.raayti.dev --password 'Passw0rd1!'
 * ```
 *
 * It publishes one change and then restores the previous version, so the shop ends where it began
 * (two new versions in its history). A dev script, not CI. Exit code 1 on any failed check.
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
    options: {
        admin: { type: "string" },
        shop: { type: "string" },
        email: { type: "string" },
        password: { type: "string" },
        out: { type: "string", default: "composer-editor-shots" },
        headed: { type: "boolean", default: false },
        "skip-publish": { type: "boolean", default: false },
    },
});
if (!args.admin || !args.shop || !args.email || !args.password) {
    console.error("usage: composer-editor.mjs --admin <admin url> --shop <shop url> --email <admin email> --password <password>");
    process.exit(2);
}
const OUT = path.resolve(args.out);
mkdirSync(OUT, { recursive: true });
const shop = args.shop.replace(/\/$/, "");
/** `--admin` is the shop's page on the one admin host (`<origin>/<shop>`); sign-in is at the origin's root. */
const adminUrl = new URL(args.admin);
const admin = adminUrl.origin;
const adminLogin = `${admin}/login?next=${encodeURIComponent(adminUrl.pathname.replace(/\/$/, ""))}`;
let failed = false;
const check = (ok, label) => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
    if (!ok) failed = true;
};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

/** Signs in to the admin and opens the editor through "Customize shop" (the launch route's form POST). */
async function openEditor(browser, viewport, { tour = false, takeOver = true } = {}) {
    const context = await browser.newContext({ viewport, ignoreHTTPSErrors: true });
    if (!tour) {
        await context.addInitScript(() => {
            try {
                window.localStorage.setItem("raayti.composer.tour.v1", "done");
            } catch {
                /** ignore */
            }
        });
    }
    const page = await context.newPage();
    await page.goto(adminLogin, { waitUntil: "networkidle" });
    await page.fill("#login-email", args.email);
    await page.fill("#login-password", args.password);
    await Promise.all([page.waitForURL(/dashboard/, { timeout: 60_000 }), page.click("button[type=submit]")]);
    const csrf = (await context.cookies()).find((c) => c.name === "admin_csrf")?.value ?? "";
    const editorPromise = context.waitForEvent("page");
    await page.evaluate(
        ({ csrf: value }) => {
            const form = document.createElement("form");
            form.method = "POST";
            /** The launch route is per shop (`/api/composer/<shop>/launch`); the page is on `/<shop>/…`. */
            form.action = location.pathname.replace(/^\/(?:en\/)?([^/]+).*$/, "/api/composer/$1/launch");
            form.target = "_blank";
            for (const [name, v] of [
                ["csrf", value],
                ["page", "home"],
            ]) {
                const input = document.createElement("input");
                input.type = "hidden";
                input.name = name;
                input.value = v;
                form.appendChild(input);
            }
            document.body.appendChild(form);
            form.submit();
        },
        { csrf },
    );
    const editor = await editorPromise;
    await editor.waitForURL(/\/__editor\?page=home/, { timeout: 60_000 });
    await page.close();
    await editor.waitForSelector("[data-testid=composer-outline-row]", { state: "attached", timeout: 120_000 });
    const frame = editor.frameLocator("[data-testid=composer-canvas]");
    await frame.locator("[data-cmp-id]").first().waitFor({ state: "attached", timeout: 120_000 });
    await editor.waitForTimeout(1200);
    /** A shared stack: someone else may be editing this shop. Take over (they are told) unless asked not to. */
    if (takeOver && (await editor.locator("[data-testid=composer-take-over]").isVisible())) {
        console.log("note  the shop was being edited elsewhere; taking over");
        await editor.click("[data-testid=composer-take-over]");
        await editor.click("[data-testid=composer-take-over-confirm]");
        await editor.waitForSelector("[data-testid=composer-take-over]", { state: "detached", timeout: 20_000 });
        await editor.waitForTimeout(1500);
    }
    return { context, editor, frame };
}

const saved = (editor) =>
    editor.waitForFunction(
        () => document.querySelector("[data-testid=composer-save-status]")?.getAttribute("data-state") === "saved",
        null,
        { timeout: 30_000 },
    );
const outlineIds = (editor) =>
    editor
        .locator("[data-testid=composer-outline-row]")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-section-id")));
const liveText = (editor) => editor.locator("[data-testid=composer-live]").textContent();

async function endSession(editor) {
    await editor
        .evaluate(() => fetch("/api/editor/session", { method: "DELETE", headers: { "x-composer": "1" } }))
        .catch(() => undefined);
}

async function shopperShots(browser, label) {
    for (const [name, viewport] of [
        ["desktop", { width: 1440, height: 900 }],
        ["phone", { width: 390, height: 844 }],
    ]) {
        const context = await browser.newContext({
            viewport,
            ignoreHTTPSErrors: true,
            isMobile: name === "phone",
            hasTouch: name === "phone",
        });
        const page = await context.newPage();
        const scripts = [];
        page.on("response", (res) => {
            if (res.url().endsWith(".js") || res.request().resourceType() === "script") scripts.push(res);
        });
        await page.goto(`${shop}/`, { waitUntil: "networkidle" });
        await page.waitForTimeout(800);
        await shot(page, `${label}-shopper-${name}`);
        let editorBytes = false;
        for (const res of scripts) {
            const body = await res.text().catch(() => "");
            if (body.includes("__raayti_composer_editor__") || body.includes("DndContext")) editorBytes = true;
        }
        check(!editorBytes, `shopper (${name}) downloads no editor code (${scripts.length} scripts)`);
        check((await page.locator("[data-cmp-id]").count()) === 0, `shopper (${name}) page carries no editor markers`);
        await context.close();
    }
}

const browser = await chromium.launch({ headless: !args.headed });
try {
    await shopperShots(browser, "00");

    /** 1440px: tour, hover, selection, toolbar. */
    const { context, editor, frame } = await openEditor(browser, { width: 1440, height: 900 }, { tour: true });
    await editor.waitForSelector("[data-testid=composer-tour]", { timeout: 10_000 }).catch(() => undefined);
    check(await editor.locator("[data-testid=composer-tour]").isVisible(), "the first-run tour opens on a first visit");
    await shot(editor, "01-tour-step1");
    await editor.click("[data-testid=composer-tour-next]");
    await editor.waitForTimeout(400);
    await shot(editor, "02-tour-step2");
    await editor.keyboard.press("Escape");
    await editor.waitForTimeout(400);

    const ids = await outlineIds(editor);
    const target = ids[2];
    const targetFrame = frame.locator(`[data-cmp-id="${target}"] > *`).first();
    await targetFrame.scrollIntoViewIfNeeded();
    await targetFrame.hover({ position: { x: 200, y: 20 } });
    await editor.waitForTimeout(400);
    check(await editor.locator("[data-testid=composer-hover]").isVisible(), "hovering a section outlines it with its name");
    check((await editor.locator("[data-testid=composer-insert-slot]").count()) >= 1, "hovering shows the + insertion slots");
    await shot(editor, "03-hover");

    await targetFrame.click({ position: { x: 200, y: 20 } });
    await editor.waitForSelector("[data-testid=composer-toolbar]");
    check(await editor.locator("[data-testid=composer-selection]").isVisible(), "clicking selects the section");
    await shot(editor, "04-selected-toolbar");

    await editor.click("[data-testid=composer-toolbar-down]");
    await saved(editor);
    let after = await outlineIds(editor);
    check(after[3] === target, "toolbar ↓ moves the section one step down (outline follows)");
    check(/[4۴]/.test((await liveText(editor)) ?? ""), `the move is announced: "${await liveText(editor)}"`);
    await editor.waitForTimeout(1500);
    await shot(editor, "05-moved-down");

    await editor.keyboard.press("Control+z");
    await saved(editor);
    after = await outlineIds(editor);
    check(after[2] === target, "Ctrl+Z undoes the move");
    await editor.keyboard.press("Control+Shift+z");
    await saved(editor);
    check((await outlineIds(editor))[3] === target, "Ctrl+Shift+Z redoes it");
    await editor.keyboard.press("Control+z");
    await saved(editor);

    /** Settings sheet. */
    await editor.click("[data-testid=composer-toolbar-settings]");
    await editor.waitForSelector("[data-testid=composer-settings]");
    await editor.waitForTimeout(500);
    await shot(editor, "06-settings");
    await editor.click("[data-testid=composer-settings-close]");

    /** Gallery from a + slot, insert, then undo. */
    await editor.locator("[data-testid=composer-outline-row]").nth(2).locator("[data-testid=composer-outline-select]").click();
    await editor.waitForTimeout(800);
    await editor.locator("[data-testid=composer-insert-slot]").last().click();
    await editor.waitForSelector("[data-testid=composer-gallery]");
    await editor.waitForTimeout(500);
    check(await editor.locator("[data-testid=composer-insert-marker]").isVisible(), "the canvas marks where the section will go");
    await editor.locator("[data-testid=composer-gallery-unavailable] button").first().click();
    await editor.waitForTimeout(400);
    const blocked = await editor.locator("[data-testid=composer-gallery-unavailable-item]").count();
    const open = await editor.locator("[data-testid=composer-gallery-item]").count();
    check(blocked > 0 && open > 0, `the gallery lists ${open} addable and ${blocked} unavailable sections (with reasons)`);
    await shot(editor, "07-gallery");
    const before = (await outlineIds(editor)).length;
    await editor.locator("[data-testid=composer-gallery-item]").first().click();
    await saved(editor);
    check((await outlineIds(editor)).length === before + 1, "adding from the gallery inserts a section");
    check(await editor.locator("[data-testid=composer-settings]").isVisible(), "the new section's settings open in its place");
    await editor.waitForTimeout(1500);
    await shot(editor, "08-inserted");
    await editor.keyboard.press("Control+z");
    await saved(editor);
    check((await outlineIds(editor)).length === before, "undo removes the inserted section");

    /** Keyboard: Alt+↓ on an outline row, announced. */
    const row = editor.locator("[data-testid=composer-outline-row]").nth(1);
    const rowId = await row.getAttribute("data-section-id");
    await row.locator("[data-testid=composer-outline-select]").focus();
    await editor.keyboard.press("Alt+ArrowDown");
    await saved(editor);
    check((await outlineIds(editor))[2] === rowId, "Alt+↓ on an outline row moves that section");
    check((await liveText(editor))?.length > 0, `keyboard move announced: "${await liveText(editor)}"`);
    await editor.keyboard.press("Control+z");
    await saved(editor);

    /** Hide on phones, then the phone preview shows it striped. */
    await editor.locator("[data-testid=composer-outline-row]").nth(1).locator("[data-testid=composer-outline-select]").click();
    await editor.waitForSelector("[data-testid=composer-toolbar]");
    await editor.click("[data-testid=composer-visibility]");
    await editor.click("[data-testid=composer-show-mobile]");
    await editor.keyboard.press("Escape");
    await saved(editor);
    await editor.click("button[aria-label='گوشی']");
    await editor.waitForTimeout(2500);
    check((await editor.locator(".cmp-veil").count()) >= 1, "the phone preview stripes the section hidden on phones");
    await shot(editor, "09-phone-preview-hidden");
    await editor.click("button[aria-label='دسکتاپ']");
    await editor.waitForTimeout(800);

    /** Publish (summary), versions, rollback. */
    if (!args["skip-publish"]) {
        await editor.click("[data-testid=composer-publish]");
        await editor.waitForSelector("[data-testid=composer-publish-summary]", { timeout: 20_000 });
        await editor.waitForTimeout(400);
        check(
            (await editor.locator("[data-testid=composer-publish-summary]").textContent())?.length > 0,
            "publish dialog summarizes the change",
        );
        await shot(editor, "10-publish-dialog");
        await editor.click("[data-testid=composer-publish-confirm]");
        await editor.waitForSelector("[data-testid=composer-publish-dialog]", { state: "detached", timeout: 30_000 });
        await editor.waitForTimeout(800);
        await shot(editor, "11-published");

        await editor.click("[data-testid=composer-versions-open]");
        await editor.waitForSelector("[data-testid=composer-version]");
        await editor.waitForTimeout(500);
        await shot(editor, "12-versions");
        const first = await editor.locator("[data-testid=composer-version]").first().textContent();
        const restore = editor.locator("[data-testid=composer-version-restore]").first();
        await restore.click();
        await restore.click();
        await editor.waitForFunction(
            (before) => document.querySelector("[data-testid=composer-version]")?.textContent !== before,
            first,
            { timeout: 30_000 },
        );
        check(true, "restoring the previous version publishes it as a new version");
        await editor.waitForTimeout(1200);
        await shot(editor, "13-restored");
        await editor.keyboard.press("Escape");
    } else {
        await editor.keyboard.press("Control+z");
        await saved(editor);
    }

    /** Shortcuts sheet. */
    await editor.keyboard.press("Escape");
    await editor.locator("body").press("?");
    await editor.waitForTimeout(400);
    check(await editor.locator("[data-testid=composer-shortcuts]").isVisible(), "? opens the shortcut sheet");
    await shot(editor, "14-shortcuts");
    await editor.keyboard.press("Escape");

    /** Soft lock: a second editor opens read-only, takes over; the first is told. */
    const second = await openEditor(browser, { width: 1440, height: 900 }, { takeOver: false });
    await second.editor.waitForSelector("[data-testid=composer-take-over]", { timeout: 20_000 });
    check(true, "a second editor opens read-only with “X is editing”");
    await shot(second.editor, "15-second-read-only");
    await second.editor.click("[data-testid=composer-take-over]");
    await second.editor.click("[data-testid=composer-take-over-confirm]");
    await second.editor.waitForSelector("[data-testid=composer-take-over]", { state: "detached", timeout: 20_000 });
    check(true, "the second editor took over");
    await editor.waitForSelector("[data-testid=composer-lock-lost]", { timeout: 40_000 });
    check(true, "the first editor is told the lock was taken");
    await shot(editor, "16-first-lock-lost");
    await endSession(second.editor);
    await second.context.close();
    await endSession(editor);
    await context.close();

    /** 390px: the editor on a phone. */
    const phone = await openEditor(browser, { width: 390, height: 844 });
    await shot(phone.editor, "17-editor-phone");
    await phone.editor.click(`button[aria-label='بخش‌های صفحه']`);
    await phone.editor.waitForTimeout(700);
    await shot(phone.editor, "18-editor-phone-outline");
    await endSession(phone.editor);
    await phone.context.close();

    await shopperShots(browser, "19");
} finally {
    await browser.close();
}
process.exit(failed ? 1 : 0);
