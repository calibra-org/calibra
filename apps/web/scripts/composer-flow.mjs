#!/usr/bin/env node
/**
 * End-to-end Composer loop on a running stack: admin sign-in → "Customize shop" (the admin launch
 * route: form POST with the CSRF value) → the shop's `/__editor/start` handoff → the editor shell →
 * move a section in the outline → autosave to the draft → the shopper still sees the published
 * order → Publish → a fresh shopper context sees the new order. Screenshots of every step.
 *
 * ```sh
 * node apps/web/scripts/composer-flow.mjs --admin http://admin.localhost:3001/electro \
 *     --shop http://electro.shops.localhost:3000 --email admin@electro.raayti.dev --password 'Passw0rd1!'
 * ```
 *
 * Moves the section second in the home outline one step up, so run it again to move it back. A dev
 * script, not CI: it changes the shop's published design. Exit code 1 on any failed check.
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
        out: { type: "string", default: "composer-flow-shots" },
        headed: { type: "boolean", default: false },
    },
});
if (!args.admin || !args.shop || !args.email || !args.password) {
    console.error("usage: composer-flow.mjs --admin <admin url> --shop <shop url> --email <admin email> --password <password>");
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

/** The order of the home sections a shopper sees (the section wrappers' `data-section`). */
async function shopperOrder(browser) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.goto(`${shop}/`, { waitUntil: "networkidle" });
    const order = await page.$$eval("[data-section]", (nodes) => nodes.map((n) => n.getAttribute("data-section")));
    await shot(page, `shopper-${Date.now()}`);
    await context.close();
    return order;
}

const browser = await chromium.launch({ headless: !args.headed });
try {
    const before = await shopperOrder(browser);
    check(before.length >= 10, `shopper home renders ${before.length} composed sections`);

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
    /** Skip the editor's first-run tour (it would sit over the canvas). */
    await context.addInitScript(() => {
        try {
            window.localStorage.setItem("raayti.composer.tour.v1", "done");
        } catch {
            /** storage unavailable: the tour shows, the flow still works by keyboard */
        }
    });
    const page = await context.newPage();
    await page.goto(adminLogin, { waitUntil: "networkidle" });
    await page.fill("#login-email", args.email);
    await page.fill("#login-password", args.password);
    await Promise.all([page.waitForURL(/dashboard/, { timeout: 60_000 }), page.click("button[type=submit]")]);
    await shot(page, "01-admin-dashboard");

    /** "Customize shop": the admin's form POST to its launch route (target=_blank in the UI). */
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
    check(!editor.url().includes("t=cht_"), "the handoff token is gone from the address bar");
    const cookie = (await context.cookies(shop)).find((c) => c.name.endsWith("raayti_editor"));
    check(
        Boolean(cookie?.httpOnly) && cookie?.sameSite === "Strict",
        `editor cookie ${cookie?.name} is httpOnly + SameSite=Strict`,
    );

    await editor.waitForSelector("[data-testid=composer-outline-row]", { timeout: 120_000 });
    const frame = editor.frameLocator("[data-testid=composer-canvas]");
    await frame.locator("[data-cmp-id]").first().waitFor({ state: "attached", timeout: 120_000 });
    await editor.waitForTimeout(1500);
    await shot(editor, "02-editor-loaded");

    const rows = editor.locator("[data-testid=composer-outline-row]");
    const second = rows.nth(1);
    const movedId = await second.getAttribute("data-section-id");
    /** Select the row, then the canvas toolbar's "move up" (the editor UX's floating toolbar). */
    await second.locator("[data-testid=composer-outline-select]").click();
    await editor.click("[data-testid=composer-toolbar-up]");
    await editor.waitForFunction(
        () => document.querySelector("[data-testid=composer-save-status]")?.getAttribute("data-state") === "saved",
        null,
        { timeout: 30_000 },
    );
    const outline = await rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-section-id")));
    check(outline[0] === movedId, `outline shows ${movedId} first after the move`);
    await editor.waitForTimeout(2500);
    const frameFirst = await frame.locator("[data-cmp-id]").first().getAttribute("data-cmp-id");
    check(frameFirst === movedId, `canvas re-rendered from the draft with ${movedId} first`);
    await shot(editor, "03-editor-moved-autosaved");

    const draftOnly = await shopperOrder(browser);
    check(JSON.stringify(draftOnly) === JSON.stringify(before), "shoppers still see the published order (draft is private)");

    await editor.click("[data-testid=composer-publish]");
    await editor.click("[data-testid=composer-publish-confirm]");
    await editor.waitForFunction(() => document.querySelector("[data-testid=composer-publish]")?.hasAttribute("disabled"), null, {
        timeout: 30_000,
    });
    await editor.waitForTimeout(1000);
    await shot(editor, "04-editor-published");

    const after = await shopperOrder(browser);
    const expected = [before[1], before[0], ...before.slice(2)];
    check(
        JSON.stringify(after) === JSON.stringify(expected),
        `shoppers see the new order after publish (${after.slice(0, 3).join(", ")}…)`,
    );
    /** Exit: ends the session server-side and frees the lock for the next run. */
    await editor.evaluate(() => fetch("/api/editor/session", { method: "DELETE", headers: { "x-composer": "1" } }));
    await context.close();
} finally {
    await browser.close();
}
process.exit(failed ? 1 : 0);
