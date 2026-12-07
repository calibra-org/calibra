#!/usr/bin/env node
/**
 * The Composer editor's frame rate, main-thread cost, React commits and network chatter per
 * interaction, on a running stack (a dev script, not CI). For each interaction it records, in the
 * editor document AND the canvas frame: requestAnimationFrame fps (frames, p95 / worst frame, frames
 * over 33 ms), long tasks, CDP `Performance.getMetrics` deltas (script / layout / style), paint +
 * composite time from a CDP trace, React commits (a stand-in devtools hook) and the requests it
 * caused (`/api/editor/*`, RSC fetches `?_rsc=` / `RSC: 1`, server actions `Next-Action`).
 *
 * ```sh
 * node apps/web/scripts/composer-perf.mjs --admin https://admin.local.raayti.localhost:13143/electro \
 *     --shop https://electro.web.local.raayti.localhost:13143 --email admin@electro.raayti.dev --password 'Passw0rd1!' \
 *     --label dev --out /tmp/composer-perf
 * # a production build of this checkout on another port (`next build && next start -p 13190`):
 *     … --shop http://electro.web.local.raayti.localhost:13190 --via https://electro.web.local.raayti.localhost:13143
 * ```
 *
 * `--via` is the shop URL the admin's launch form posts to: its handoff token is exchanged at `--shop`
 * instead (same admin `Origin`), so a build on another port opens the editor too. Every edit is undone
 * again; nothing is published. `--components` also counts renders per component (slower; use a dev
 * server, production names are minified).
 */
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
    allowNegative: true,
    options: {
        admin: { type: "string" },
        shop: { type: "string" },
        via: { type: "string" },
        email: { type: "string" },
        password: { type: "string" },
        label: { type: "string", default: "run" },
        out: { type: "string", default: "composer-perf" },
        only: { type: "string" },
        trace: { type: "boolean", default: true },
        components: { type: "boolean", default: false },
        headed: { type: "boolean", default: false },
    },
});
if (!args.admin || !args.shop || !args.email || !args.password) {
    console.error(
        "usage: composer-perf.mjs --admin <url> --shop <url> [--via <url>] --email <e> --password <p> [--label x] [--out dir]",
    );
    process.exit(2);
}
const OUT = path.resolve(args.out);
mkdirSync(OUT, { recursive: true });
const shop = args.shop.replace(/\/$/, "");
/** `--admin` is the shop's page on the one admin host (`<origin>/<shop>`); sign-in is at the origin's root. */
const adminUrl = new URL(args.admin);
const admin = adminUrl.origin;
const adminLogin = `${admin}/login?next=${encodeURIComponent(adminUrl.pathname.replace(/\/$/, ""))}`;
const via = (args.via ?? args.shop).replace(/\/$/, "");
const only = args.only ? new Set(args.only.split(",")) : null;

/** Installed in every document (the editor and the canvas frame) before any script runs. */
function instrument(countComponents) {
    const perf = {
        recording: false,
        frames: [],
        longtasks: [],
        commits: 0,
        renders: {},
        reset() {
            this.frames = [];
            this.longtasks = [];
            this.commits = 0;
            this.renders = {};
            this.recording = true;
        },
    };
    window.__perf = perf;
    const loop = (now) => {
        if (perf.recording) perf.frames.push(now);
        requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    try {
        new PerformanceObserver((list) => {
            if (!perf.recording) return;
            for (const entry of list.getEntries()) perf.longtasks.push(entry.duration);
        }).observe({ type: "longtask", buffered: false });
    } catch {
        /** no long task API */
    }
    const nameOf = (fiber) => {
        const type = fiber.type;
        if (!type || typeof type === "string") return null;
        return type.displayName || type.name || (type.render && (type.render.displayName || type.render.name)) || null;
    };
    /**
     * React DevTools' rule: a fiber rendered in this commit when it is new or carries `PerformedWork`;
     * a subtree whose child pointer did not change bailed out entirely and is skipped.
     */
    const walk = (fiber) => {
        const stack = [fiber];
        while (stack.length) {
            const node = stack.pop();
            if (!node) continue;
            const fresh = node.alternate === null;
            const rendered = fresh || (node.flags & 1) === 1;
            const name = rendered ? nameOf(node) : null;
            if (name) perf.renders[name] = (perf.renders[name] ?? 0) + 1;
            if (node.sibling) stack.push(node.sibling);
            if (node.child && (fresh || node.child !== node.alternate.child)) stack.push(node.child);
        }
    };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        supportsFiber: true,
        renderers: new Map(),
        inject(renderer) {
            const id = this.renderers.size + 1;
            this.renderers.set(id, renderer);
            return id;
        },
        onScheduleFiberRoot() {},
        onCommitFiberRoot(_id, root) {
            if (!perf.recording) return;
            perf.commits += 1;
            if (countComponents && root.current) walk(root.current.child);
        },
        onCommitFiberUnmount() {},
        onPostCommitFiberRoot() {},
        checkDCE() {},
    };
}

const summarizeFrames = (frames) => {
    if (frames.length < 2) return { fps: 0, p95: 0, worst: 0, janky: 0 };
    const gaps = frames.slice(1).map((t, i) => t - frames[i]);
    const sorted = [...gaps].sort((a, b) => a - b);
    const seconds = (frames.at(-1) - frames[0]) / 1000;
    return {
        fps: Math.round((gaps.length / seconds) * 10) / 10,
        p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
        worst: Math.round(sorted.at(-1) ?? 0),
        janky: gaps.filter((gap) => gap > 33.4).length,
    };
};

async function openEditor(browser) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
    await context.addInitScript(instrument, args.components);
    await context.addInitScript(() => {
        try {
            window.localStorage.setItem("raayti.composer.tour.v1", "done");
        } catch {
            /** ignore */
        }
    });
    if (via !== shop) {
        /** The launch form posts the handoff to `--via`: exchange the same token at `--shop` instead. */
        await context.route(`${via}/__editor/start`, async (route) => {
            const form = new URLSearchParams(route.request().postData() ?? "");
            /** Node does not resolve `*.localhost`: call loopback with the shop's Host, then hand the cookies to the browser. */
            const target = new URL(shop);
            const res = await context.request.post(`${target.protocol}//127.0.0.1:${target.port}/__editor/start`, {
                form: Object.fromEntries(form),
                headers: { origin: new URL(admin).origin, host: target.host },
                maxRedirects: 0,
            });
            if (res.status() !== 200) console.error("handoff failed", res.status());
            const cookies = res
                .headersArray()
                .filter((h) => h.name.toLowerCase() === "set-cookie")
                .map((h) => {
                    const [pair, ...attrs] = h.value.split(";");
                    const [name, ...rest] = pair.split("=");
                    const pathAttr = attrs.find((a) => a.trim().toLowerCase().startsWith("path="));
                    return {
                        name: name.trim(),
                        value: rest.join("=").trim(),
                        domain: target.hostname,
                        path: pathAttr ? pathAttr.split("=")[1].trim() : "/",
                        httpOnly: true,
                        secure: target.protocol === "https:",
                        sameSite: "Lax",
                    };
                });
            await context.addCookies(cookies);
            await route.fulfill({ status: 200, contentType: "text/html", body: "<p>handoff</p>" });
        });
    }
    const page = await context.newPage();
    await page.goto(adminLogin, { waitUntil: "load", timeout: 180_000 });
    await page.waitForSelector("#login-email", { timeout: 180_000 });
    await page.fill("#login-email", args.email);
    await page.fill("#login-password", args.password);
    await Promise.all([page.waitForURL(/dashboard/, { timeout: 60_000 }), page.click("button[type=submit]")]);
    const csrf = (await context.cookies()).find((c) => c.name === "admin_csrf")?.value ?? "";
    const editorPromise = context.waitForEvent("page");
    await page.evaluate((value) => {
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
    }, csrf);
    const editor = await editorPromise;
    if (via !== shop) {
        await editor.waitForLoadState();
        await editor.goto(`${shop}/__editor?page=home`);
    }
    await editor.waitForURL(/\/__editor\?page=home/, { timeout: 60_000 });
    await page.close();
    await editor.waitForSelector("[data-testid=composer-outline-row]", { state: "attached", timeout: 180_000 });
    await editor.frameLocator("[data-testid=composer-canvas]").locator("[data-cmp-id]").first().waitFor({ timeout: 180_000 });
    await editor.waitForTimeout(1500);
    if (await editor.locator("[data-testid=composer-take-over]").isVisible()) {
        await editor.click("[data-testid=composer-take-over]");
        await editor.click("[data-testid=composer-take-over-confirm]");
        await editor.waitForSelector("[data-testid=composer-take-over]", { state: "detached", timeout: 20_000 });
        await editor.waitForTimeout(1500);
    }
    return { context, editor };
}

const frameOf = (editor) => editor.frames().find((f) => f.url().includes("_cmp=frame")) ?? null;

const saved = (editor, timeout = 30_000) =>
    editor
        .waitForFunction(
            () => document.querySelector("[data-testid=composer-save-status]")?.getAttribute("data-state") === "saved",
            null,
            { timeout },
        )
        .catch(() => undefined);

const PAINT = new Set([
    "Paint",
    "PaintImage",
    "RasterTask",
    "UpdateLayerTree",
    "Layerize",
    "PrePaint",
    "Commit",
    "CompositeLayers",
]);

async function measure(editor, cdp, name, run, { settle = 1500 } = {}) {
    if (only && !only.has(name)) return null;
    const requests = [];
    const onRequest = (request) => {
        const url = request.url();
        const headers = request.headers();
        if (
            url.includes("/_next/static") ||
            url.includes("/_next/image") ||
            url.includes("webpack-hmr") ||
            url.includes("__nextjs")
        )
            return;
        requests.push({
            url,
            method: request.method(),
            rsc: headers.rsc === "1" || url.includes("_rsc="),
            prefetch: headers["next-router-prefetch"] !== undefined,
            inFrame: request.frame() !== editor.mainFrame(),
            action: Boolean(headers["next-action"]),
            bff: url.includes("/api/editor/"),
            request,
        });
    };
    editor.on("request", onRequest);
    const docs = () => [editor.mainFrame(), frameOf(editor)].filter(Boolean);
    for (const doc of docs()) await doc.evaluate(() => window.__perf?.reset()).catch(() => undefined);
    const before = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
    const traceEvents = [];
    let traced = false;
    if (args.trace) {
        cdp.on("Tracing.dataCollected", (event) => traceEvents.push(...event.value));
        await cdp.send("Tracing.start", {
            categories: "devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing",
            transferMode: "ReportEvents",
        });
        traced = true;
    }
    const started = Date.now();
    await run();
    const activeMs = Date.now() - started;
    const active = await Promise.all(
        docs().map((doc) => doc.evaluate(() => window.__perf?.frames.slice() ?? []).catch(() => [])),
    );
    await editor.waitForTimeout(settle);
    if (traced) {
        const done = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
        await cdp.send("Tracing.end");
        await done;
        cdp.removeAllListeners("Tracing.dataCollected");
    }
    const after = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
    const perDoc = await Promise.all(
        docs().map((doc) =>
            doc
                .evaluate(() => {
                    const p = window.__perf;
                    if (!p) return null;
                    p.recording = false;
                    return { longtasks: p.longtasks, commits: p.commits, renders: p.renders };
                })
                .catch(() => null),
        ),
    );
    editor.off("request", onRequest);
    const ms = (key) => Math.round((after[key] - before[key]) * 1000);
    let paintMs = 0;
    for (const event of traceEvents) if (PAINT.has(event.name) && event.dur) paintMs += event.dur / 1000;
    if (traced) writeFileSync(path.join(OUT, `${args.label}-${name}.trace.json`), JSON.stringify({ traceEvents }));
    const [shell, frame] = perDoc;
    const lt = (doc) =>
        doc
            ? {
                  count: doc.longtasks.length,
                  total: Math.round(doc.longtasks.reduce((a, b) => a + b, 0)),
                  max: Math.round(Math.max(0, ...doc.longtasks)),
              }
            : null;
    const result = {
        name,
        activeMs,
        shellFrames: summarizeFrames(active[0] ?? []),
        frameFrames: summarizeFrames(active[1] ?? []),
        longTasks: { shell: lt(shell), frame: lt(frame) },
        scriptMs: ms("ScriptDuration"),
        layoutMs: ms("LayoutDuration"),
        styleMs: ms("RecalcStyleDuration"),
        taskMs: ms("TaskDuration"),
        layouts: after.LayoutCount - before.LayoutCount,
        paintMs: Math.round(paintMs),
        commits: { shell: shell?.commits ?? 0, frame: frame?.commits ?? 0 },
        requests: {
            total: requests.length,
            bff: requests.filter((r) => r.bff).length,
            bffWrites: requests.filter((r) => r.bff && r.method !== "GET").length,
            rsc: requests.filter((r) => r.rsc && !r.prefetch).length,
            prefetch: requests.filter((r) => r.rsc && r.prefetch).length,
            actions: requests.filter((r) => r.action).length,
            /** Wall time of the server renders (RSC refreshes) this interaction waited for. */
            rscMs: Math.round(
                requests
                    .filter((r) => r.rsc && !r.prefetch)
                    .reduce((sum, r) => {
                        const timing = r.request.timing();
                        return sum + Math.max(0, timing.responseEnd);
                    }, 0),
            ),
            other: requests.filter((r) => !r.bff && !r.rsc && !r.action).map((r) => `${r.method} ${r.url.slice(0, 120)}`),
        },
        topRenders: args.components
            ? {
                  shell: Object.entries(shell?.renders ?? {})
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 15),
                  frame: Object.entries(frame?.renders ?? {})
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 10),
              }
            : undefined,
    };
    console.log(
        `${name.padEnd(18)} fps shell ${String(result.shellFrames.fps).padStart(5)} (p95 ${result.shellFrames.p95}ms, worst ${result.shellFrames.worst}ms, janky ${result.shellFrames.janky}) | long tasks ${result.longTasks.shell?.count ?? 0}/${result.longTasks.shell?.total ?? 0}ms | script ${result.scriptMs} layout ${result.layoutMs} style ${result.styleMs} paint ${result.paintMs} | commits ${result.commits.shell}+${result.commits.frame} | req bff ${result.requests.bff} (w ${result.requests.bffWrites}) rsc ${result.requests.rsc} (${result.requests.rscMs}ms) prefetch ${result.requests.prefetch} actions ${result.requests.actions}`,
    );
    return result;
}

const browser = await chromium.launch({ headless: !args.headed, args: ["--disable-gpu-vsync=false"] });
const results = [];
try {
    const t0 = Date.now();
    const { editor } = await openEditor(browser);
    console.log(`editor ready in ${Date.now() - t0}ms`);
    const cdp = await editor.context().newCDPSession(editor);
    await cdp.send("Performance.enable", { timeDomain: "timeTicks" });
    const canvas = editor.locator("[data-testid=composer-canvas]");
    const box = await canvas.boundingBox();
    const rows = editor.locator("[data-testid=composer-outline-row]");
    const ids = await rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-section-id")));
    const push = (r) => r && results.push(r);

    push(
        await measure(editor, cdp, "idle", async () => {
            await editor.waitForTimeout(2000);
        }),
    );

    push(
        await measure(editor, cdp, "hover", async () => {
            const x = box.x + box.width / 2;
            for (let i = 0; i <= 90; i += 1) {
                await editor.mouse.move(x + Math.sin(i / 6) * 120, box.y + 80 + ((i * 9) % (box.height - 160)));
                await editor.waitForTimeout(16);
            }
        }),
    );

    /** Select the 3rd section from the canvas (click its first child). */
    const target = ids[2];
    push(
        await measure(editor, cdp, "select", async () => {
            const frame = editor.frameLocator("[data-testid=composer-canvas]");
            await frame
                .locator(`[data-cmp-id="${target}"] > *`)
                .first()
                .click({ position: { x: 200, y: 20 } });
            await editor.waitForSelector("[data-testid=composer-toolbar]");
        }),
    );

    push(
        await measure(
            editor,
            cdp,
            "scroll",
            async () => {
                await editor.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
                for (let i = 0; i < 60; i += 1) {
                    await editor.mouse.wheel(0, i < 30 ? 60 : -60);
                    await editor.waitForTimeout(16);
                }
            },
            { settle: 800 },
        ),
    );

    push(
        await measure(
            editor,
            cdp,
            "toolbar-move",
            async () => {
                await editor.click("[data-testid=composer-toolbar-down]");
                await editor.waitForTimeout(400);
                await editor.click("[data-testid=composer-toolbar-up]");
                await saved(editor);
            },
            { settle: 2500 },
        ),
    );

    push(
        await measure(
            editor,
            cdp,
            "outline-drag",
            async () => {
                const handle = rows.nth(1).locator("button").first();
                const hb = await handle.boundingBox();
                await editor.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
                await editor.mouse.down();
                for (let i = 1; i <= 40; i += 1) {
                    await editor.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + i * 2.2);
                    await editor.waitForTimeout(16);
                }
                await editor.mouse.up();
                await editor.waitForTimeout(300);
                await editor.keyboard.press("Control+z");
                await saved(editor);
            },
            { settle: 2500 },
        ),
    );

    push(
        await measure(
            editor,
            cdp,
            "canvas-drag",
            async () => {
                const handle = editor.locator("[data-testid=composer-drag-handle]");
                if (!(await handle.count())) return;
                const hb = await handle.boundingBox();
                await editor.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
                await editor.mouse.down();
                for (let i = 1; i <= 50; i += 1) {
                    await editor.mouse.move(hb.x + hb.width / 2 + i, hb.y + hb.height / 2 + i * 6);
                    await editor.waitForTimeout(16);
                }
                await editor.mouse.up();
                await editor.waitForTimeout(300);
                await editor.keyboard.press("Control+z");
                await saved(editor);
            },
            { settle: 2500 },
        ),
    );

    /** Undo / redo burst on a move. */
    push(
        await measure(
            editor,
            cdp,
            "undo-redo",
            async () => {
                await rows.nth(2).locator("[data-testid=composer-outline-select]").click();
                await editor.keyboard.press("Alt+ArrowDown");
                await editor.keyboard.press("Alt+ArrowDown");
                await editor
                    .locator("body")
                    .click({ position: { x: 5, y: 300 } })
                    .catch(() => undefined);
                for (let i = 0; i < 4; i += 1) {
                    await editor.keyboard.press("Control+z");
                    await editor.waitForTimeout(60);
                }
                for (let i = 0; i < 4; i += 1) {
                    await editor.keyboard.press("Control+Shift+z");
                    await editor.waitForTimeout(60);
                }
                for (let i = 0; i < 4; i += 1) {
                    await editor.keyboard.press("Control+z");
                    await editor.waitForTimeout(60);
                }
                await saved(editor);
            },
            { settle: 2500 },
        ),
    );

    /** Inline text: the first section with an inline-editable text. */
    const frame = frameOf(editor);
    const textKey = await frame.evaluate(() => document.querySelector("[data-cmp-text]")?.getAttribute("data-cmp-text") ?? null);
    if (textKey) {
        const [textSection] = textKey.split(":");
        push(
            await measure(
                editor,
                cdp,
                "inline-text",
                async () => {
                    const fl = editor.frameLocator("[data-testid=composer-canvas]");
                    const el = fl.locator(`[data-cmp-text="${textKey}"]`).first();
                    await el.scrollIntoViewIfNeeded();
                    await el.click();
                    await editor.waitForTimeout(400);
                    await el.click();
                    await editor.waitForTimeout(200);
                    await editor.keyboard.press("End");
                    await editor.keyboard.type(" perf", { delay: 50 });
                    await editor.keyboard.press("Enter");
                    await saved(editor);
                    await editor.waitForTimeout(1500);
                    await editor.keyboard.press("Control+z");
                    await saved(editor);
                },
                { settle: 3000 },
            ),
        );

        /** Settings: type into the same text field in the settings panel (autosave while typing). */
        await rows.filter({ has: editor.locator(`[data-section-id="${textSection}"]`) }).count();
        await editor
            .locator(`[data-testid=composer-outline-row][data-section-id="${textSection}"] button[aria-label]`)
            .last()
            .click();
        await editor.waitForSelector("[data-testid=composer-settings]");
        const field = textKey.split(":")[1];
        const input = editor
            .locator(
                `[data-testid=composer-settings] [data-field="${field}"] input, [data-testid=composer-settings] [data-field="${field}"] textarea`,
            )
            .first();
        const originalValue = await input.inputValue();
        push(
            await measure(
                editor,
                cdp,
                "settings-typing",
                async () => {
                    await input.click();
                    await editor.keyboard.press("End");
                    await editor.keyboard.type(" typing in settings", { delay: 70 });
                    await editor.waitForTimeout(400);
                    await editor.keyboard.type(" more", { delay: 70 });
                    await saved(editor);
                },
                { settle: 3000 },
            ),
        );
        /** Put the text back exactly (an empty field saves no text: the template's own copy shows again). */
        await input.fill(process.env.COMPOSER_PERF_RESET_TEXT ?? originalValue);
        await editor.waitForTimeout(1200);
        await saved(editor);
        await editor.click("[data-testid=composer-settings-close]").catch(() => undefined);
    }

    push(
        await measure(
            editor,
            cdp,
            "device-switch",
            async () => {
                await editor.click("button[aria-label='گوشی']");
                await editor.waitForTimeout(1200);
                await editor.click("button[aria-label='دسکتاپ']");
                await editor.waitForTimeout(1200);
            },
            { settle: 1000 },
        ),
    );

    push(
        await measure(
            editor,
            cdp,
            "theme-color",
            async () => {
                await editor.click("[data-testid=composer-panel-theme]");
                await editor.waitForSelector("[data-testid=composer-theme-panel]");
                await editor.waitForTimeout(300);
                const colour = editor.locator("[data-testid=composer-theme-custom-color]");
                await colour.evaluate(async (input) => {
                    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
                    for (let i = 0; i < 60; i += 1) {
                        const hue = Math.round((i / 60) * 255);
                        setter.call(input, `#${hue.toString(16).padStart(2, "0")}40c0`);
                        input.dispatchEvent(new Event("input", { bubbles: true }));
                        await new Promise((r) => requestAnimationFrame(r));
                    }
                });
                await saved(editor);
            },
            { settle: 2500 },
        ),
    );
    /** Put the theme back: undo the colour burst (coalesced) until the history is where it was. */
    if (!only || only.has("theme-color")) {
        await editor.keyboard.press("Escape");
        await editor
            .locator("[data-testid=composer-undo]")
            .click()
            .catch(() => undefined);
        await saved(editor);
        await editor.click("[data-testid=composer-panel-theme]").catch(() => undefined);
    }

    push(
        await measure(
            editor,
            cdp,
            "gallery-open",
            async () => {
                await editor.locator("[data-testid^=composer-outline-add-]").first().click();
                await editor.waitForSelector("[data-testid=composer-gallery-item]");
                await editor.waitForTimeout(600);
                await editor.keyboard.press("Escape");
            },
            { settle: 800 },
        ),
    );

    /** Insert from the gallery (outline "add" → first addable type), then undo it again. */
    push(
        await measure(
            editor,
            cdp,
            "gallery-insert",
            async () => {
                await editor.locator("[data-testid^=composer-outline-add-]").first().click();
                await editor.waitForSelector("[data-testid=composer-gallery-item]");
                await editor.waitForTimeout(300);
                await editor.locator("[data-testid=composer-gallery-item]:not([disabled])").first().click();
                await saved(editor);
                await editor.waitForTimeout(1500);
            },
            { settle: 1500 },
        ),
    );
    if (!only || only.has("gallery-insert")) {
        await editor.locator("[data-testid=composer-undo]").click();
        await saved(editor);
        await editor.waitForTimeout(1500);
        await editor.click("[data-testid=composer-settings-close]", { timeout: 2000 }).catch(() => undefined);
    }

    await editor.screenshot({ path: path.join(OUT, `${args.label}-end.png`) });

    /** The delete confirmation (when the build has one): screenshot, then cancel with Escape. */
    await rows.nth(2).locator("[data-testid=composer-outline-select]").click();
    await editor.waitForSelector("[data-testid=composer-toolbar]");
    await editor.click("[data-testid=composer-toolbar-remove]");
    if (
        await editor
            .locator("[data-testid=composer-delete-dialog]")
            .isVisible({ timeout: 2000 })
            .catch(() => false)
    ) {
        await editor.waitForTimeout(400);
        await editor.screenshot({ path: path.join(OUT, `${args.label}-delete-dialog.png`) });
        const frameY = await frameOf(editor).evaluate(() => window.scrollY);
        const layer = await editor.evaluate(() => document.querySelector("[data-testid=composer-layer]")?.style.transform ?? "");
        const selectedAt = await editor.evaluate(
            () => document.querySelector("[data-testid=composer-selection]")?.style.transform ?? "",
        );
        const sectionAt = await frameOf(editor).evaluate((id) => {
            const el = document.querySelector(`[data-cmp-id="${id}"]`);
            const tops = [...(el?.children ?? [])]
                .map((c) => c.getBoundingClientRect())
                .filter((r) => r.height > 2)
                .map((r) => r.top + window.scrollY);
            return Math.round(Math.min(...tops));
        }, ids[2]);
        console.log(`selection outline ${selectedAt} vs section top ${sectionAt}`);
        console.log(
            `overlay follows the frame's scroll: ${layer.includes(`${-frameY}px`) || (frameY === 0 && layer.includes("0px, 0px"))} (${frameY}, ${layer})`,
        );
        await editor.keyboard.press("Escape");
        await editor.waitForTimeout(400);
    } else {
        await editor.keyboard.press("Control+z");
        await saved(editor);
    }
    const after = await rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-section-id")));
    console.log(`outline unchanged at the end: ${JSON.stringify(after) === JSON.stringify(ids)}`);

    /** Correctness of the canvas after the patches: the frame shows what the outline says, texts included. */
    const frameState = () =>
        frameOf(editor).evaluate(() => {
            const visible = [...document.querySelectorAll("[data-cmp-id]")].filter((el) =>
                [...el.children].some((child) => child.getClientRects().length > 0),
            );
            const order = visible
                .map((el) => ({
                    id: el.getAttribute("data-cmp-id"),
                    top: Math.min(
                        ...[...el.children]
                            .map((c) => c.getBoundingClientRect())
                            .filter((r) => r.width > 2 && r.height > 2)
                            .map((r) => r.top),
                    ),
                }))
                .sort((a, b) => a.top - b.top)
                .map((entry) => entry.id);
            const texts = [...document.querySelectorAll("[data-cmp-text]")].map(
                (el) => `${el.getAttribute("data-cmp-text")}=${el.textContent}`,
            );
            return { order, texts };
        });
    const before = await frameState();
    const outlineNow = await rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-section-id")));
    const matches = JSON.stringify(before.order) === JSON.stringify(outlineNow.filter((id) => before.order.includes(id)));
    console.log(`canvas order matches the outline: ${matches}`);
    if (!matches) console.log(JSON.stringify({ frame: before.order, outline: outlineNow }));
    const rsc = [];
    const onRsc = (request) => {
        if (request.headers().rsc === "1" && !request.headers()["next-router-prefetch"]) rsc.push(request.url());
    };
    editor.on("request", onRsc);
    await rows.nth(3).locator("[data-testid=composer-outline-select]").click();
    await editor.locator("[data-testid=composer-insert-slot]").last().click();
    await editor.waitForSelector("[data-testid=composer-gallery-item]");
    await editor.locator("[data-testid=composer-gallery-item]:not([disabled])").first().click();
    await saved(editor);
    await editor.waitForTimeout(4000);
    /** An insert opens the new section's settings in the sidebar (when the build does): back to the outline to read it. */
    await editor.click("[data-testid=composer-settings-close]", { timeout: 2000 }).catch(() => undefined);
    const inserted = await rows.evaluateAll((nodes) => nodes.map((n) => n.getAttribute("data-section-id")));
    const added = inserted.find((id) => !ids.includes(id));
    const shown = await frameOf(editor)
        .evaluate((id) => Boolean(document.querySelector(`[data-cmp-id="${id}"]`)), added)
        .catch(() => false);
    console.log(`insert: the frame renders the new section after its save (one render): ${shown} (rsc ${rsc.length})`);
    await editor.keyboard.press("Control+z");
    await saved(editor);
    await editor.waitForTimeout(2500);
    const afterUndo = await frameState();
    console.log(
        `undo of the insert: canvas back to the same order and texts: ${JSON.stringify(afterUndo) === JSON.stringify(before)} (rsc ${rsc.length})`,
    );
    editor.off("request", onRsc);
    await editor.screenshot({ path: path.join(OUT, `${args.label}-after-checks.png`) });
    await editor
        .evaluate(() => fetch("/api/editor/session", { method: "DELETE", headers: { "x-composer": "1" } }))
        .catch(() => undefined);
} finally {
    writeFileSync(path.join(OUT, `${args.label}.json`), JSON.stringify(results, null, 2));
    await browser.close();
}
