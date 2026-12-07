#!/usr/bin/env node
/**
 * Proves the Composer editor is lazy: a shopper downloads ZERO editor bytes. Against a production
 * build (`pnpm --filter @raayti/web build && start`), Playwright opens the home, a product and a
 * category as a shopper, collects every JavaScript response and fails if any contains the editor
 * sentinel (`__raayti_composer_editor__`, exported by the shell and the frame agent) or dnd-kit's
 * `DndContext`. With admin credentials it then runs the real handoff and asserts the editor DOES load
 * the sentinel (so the check is alive). It also lists which built chunks carry the sentinel.
 *
 * ```sh
 * node apps/web/scripts/composer-bundle-check.mjs --shop http://electro.shops.localhost:3000 \
 *     [--admin http://admin.localhost:3001/electro --email admin@electro.raayti.dev --password 'Passw0rd1!']
 * ```
 */
import { chromium } from "@playwright/test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const SENTINEL = "__raayti_composer_editor__";
const DND_MARKER = "DndContext";
/** ProseMirror's own view class: present in any bundle that carries tiptap (the in-place rich-text writer). */
const TIPTAP_MARKER = "ProseMirror-focused";

const { values: args } = parseArgs({
    options: {
        shop: { type: "string" },
        admin: { type: "string" },
        email: { type: "string" },
        password: { type: "string" },
        chunks: { type: "string", default: path.resolve(import.meta.dirname, "../.next/static/chunks") },
    },
});
if (!args.shop) {
    console.error("usage: composer-bundle-check.mjs --shop <shop url> [--admin <admin url> --email … --password …]");
    process.exit(2);
}
const shop = args.shop.replace(/\/$/, "");
let failed = false;
const check = (ok, label) => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
    if (!ok) failed = true;
};

/** Built chunks that contain the sentinel (they must exist: the editor is a real, separate chunk). */
function walk(dir) {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : full.endsWith(".js") ? [full] : [];
    });
}
try {
    const marked = walk(args.chunks).filter((file) => readFileSync(file, "utf8").includes(SENTINEL));
    console.log(
        `info  ${marked.length} built chunk(s) carry the editor sentinel: ${marked.map((f) => path.basename(f)).join(", ")}`,
    );
} catch {
    console.log("info  no .next build found next to the script (skipping the chunk listing)");
}

/** Every JS body a page loads (scripts + dynamic chunks). */
async function scriptsOf(page, url, wait) {
    const bodies = [];
    page.on("response", async (response) => {
        const type = response.headers()["content-type"] ?? "";
        if (!type.includes("javascript")) return;
        try {
            bodies.push({ url: response.url(), body: await response.text() });
        } catch {
            /** A redirect or an aborted request has no body. */
        }
    });
    await page.goto(url, { waitUntil: "networkidle" });
    if (wait) await wait(page);
    await page.waitForTimeout(1500);
    return bodies;
}

const browser = await chromium.launch();
try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const home = await context.newPage();
    const homeScripts = await scriptsOf(home, `${shop}/`);
    const productHref = await home.$eval("a[href*='/product/']", (a) => a.getAttribute("href")).catch(() => null);
    const categoryHref = await home.$eval("a[href*='/category/']", (a) => a.getAttribute("href")).catch(() => null);
    const pages = [["home", homeScripts]];
    for (const [name, href] of [
        ["product", productHref],
        ["category", categoryHref],
    ]) {
        if (!href) continue;
        const page = await context.newPage();
        pages.push([name, await scriptsOf(page, new URL(href, shop).toString())]);
    }
    for (const [name, scripts] of pages) {
        const leaks = scripts.filter(
            (s) => s.body.includes(SENTINEL) || s.body.includes(DND_MARKER) || s.body.includes(TIPTAP_MARKER),
        );
        check(
            leaks.length === 0,
            `shopper ${name}: ${scripts.length} scripts, no editor code${leaks.length ? ` (leaked: ${leaks.map((l) => l.url).join(", ")})` : ""}`,
        );
    }
    await context.close();

    if (args.admin && args.email && args.password) {
        const editorContext = await browser.newContext({ ignoreHTTPSErrors: true });
        const page = await editorContext.newPage();
        /** `--admin` is the shop's page on the one admin host (`<origin>/<shop>`). */
        const adminUrl = new URL(args.admin);
        await page.goto(`${adminUrl.origin}/login?next=${encodeURIComponent(adminUrl.pathname.replace(/\/$/, ""))}`, {
            waitUntil: "networkidle",
        });
        await page.fill("#login-email", args.email);
        await page.fill("#login-password", args.password);
        await Promise.all([page.waitForURL(/dashboard/, { timeout: 60_000 }), page.click("button[type=submit]")]);
        const csrf = (await editorContext.cookies()).find((c) => c.name === "admin_csrf")?.value ?? "";
        const editorBodies = [];
        editorContext.on("response", async (response) => {
            if (!(response.headers()["content-type"] ?? "").includes("javascript")) return;
            editorBodies.push(await response.text().catch(() => ""));
        });
        const opened = editorContext.waitForEvent("page");
        await page.evaluate((value) => {
            const form = document.createElement("form");
            form.method = "POST";
            /** The launch route is per shop (`/api/composer/<shop>/launch`); the page is on `/<shop>/…`. */
            form.action = location.pathname.replace(/^\/(?:en\/)?([^/]+).*$/, "/api/composer/$1/launch");
            form.target = "_blank";
            const input = document.createElement("input");
            input.type = "hidden";
            input.name = "csrf";
            input.value = value;
            form.appendChild(input);
            document.body.appendChild(form);
            form.submit();
        }, csrf);
        const editor = await opened;
        await editor.waitForSelector("[data-testid=composer-outline-row]", { timeout: 120_000 });
        await editor.waitForTimeout(3000);
        check(
            editorBodies.some((body) => body.includes(SENTINEL)),
            "the editor (shell + canvas agent) does load the sentinel chunk",
        );
        /** Exit: ends the session server-side and frees the lock for the next run. */
        await editor
            .evaluate(() => fetch("/api/editor/session", { method: "DELETE", headers: { "x-composer": "1" } }))
            .catch(() => undefined);
        await editorContext.close();
    }
} finally {
    await browser.close();
}
process.exit(failed ? 1 : 0);
