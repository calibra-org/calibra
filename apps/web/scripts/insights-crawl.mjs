#!/usr/bin/env node
/**
 * Instant-navigation insights crawler for the storefront under `next dev`.
 *
 * With Cache Components on, `next dev` validates every page for instant navigation and reports a
 * blocking route ("Route "/bazaar/[tenant]/[locale]/account/alerts": Next.js encountered uncached
 * data during prerendering or a navigation …") in three places: the dev overlay's Issues, the
 * browser console (`console.error`, replayed from the server render) and the dev server's terminal
 * (with the source-mapped frame). This script walks every `page.tsx` of every template tree, as a
 * guest and as a signed-in shopper, both as a hard load and as a client navigation, and collects
 * every such insight from the browser console. With `--server-log` (the file `next dev`'s output is
 * written to) it also reads the source location of each insight from the terminal output.
 *
 * A dev script, not CI: it needs the storefront under `next dev` (insights are dev-only), its API,
 * and, for the signed-in pass, the API's mock SMS inbox (OTP). `@playwright/test` resolves from the
 * repo root's devDependencies.
 *
 * ```sh
 * pnpm --filter @raayti/web dev > /tmp/web.log 2>&1 &
 * node apps/web/scripts/insights-crawl.mjs --base http://electro.shops.localhost:3000 \
 *     --api http://localhost:13134 --phone 09358155162 --seed --server-log /tmp/web.log
 * ```
 *
 * Flags:
 * - `--base <shop url>` (required): the shop's origin on the dev server.
 * - `--api <api origin>`: the API (route ids, OTP, seeding); default http://localhost:13134.
 * - `--phone <09…>`: the shopper to sign in as (an existing customer keeps their orders and
 *   addresses). Without it, only the guest pass runs.
 * - `--seed`: before crawling, give that shopper a cart, favourites, a list, alerts, an address and
 *   a return request through the API (idempotent; writes to the API's database, so point it at a
 *   copy or a spin you own).
 * - `--template bazaar|default` (repeatable; default both): which template trees to crawl. Every
 *   tree is previewed on the one shop through the dev-only `raayti_template_preview` cookie.
 * - `--identity guest|shopper` (repeatable; default both).
 * - `--mode load|nav` (repeatable; default both): a hard load, and a client navigation
 *   (`router.push`) from the template's home page and from a sibling page of the same layout.
 * - `--only <substring>` (repeatable): crawl only the routes whose public path contains it;
 *   `--only-exact <path>` (repeatable) adds routes whose path is exactly that (`/`, `/account`).
 *   Crawl in batches on a small machine: `next dev` keeps every compiled route in memory.
 * - `--admin-email`, `--admin-password`, `--admin-origin`: also crawl `/__editor` with a real
 *   editor session (the admin's Composer handoff; the origin is the one admin origin the API
 *   accepts the handoff from, e.g. http://admin.localhost:3001).
 * - `--server-log <file>`: the dev server's output, for source locations.
 * - `--json <file>`: write every finding as JSON.
 * - `--settle <ms>`: wait after each visit for late console replays (default 2000).
 * - `--ignore-https-errors`: accept the shop's TLS certificate unchecked (the spin's Caddy edge
 *   serves `https://<shop>.web.<spin>.raayti.localhost` with a local CA the browser does not trust).
 *
 * Exit code: 0 when no insight was found, 1 when at least one was, 2 on a usage or setup error.
 */
import { chromium } from "@playwright/test";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
    options: {
        base: { type: "string" },
        api: { type: "string", default: "http://localhost:13134" },
        phone: { type: "string" },
        seed: { type: "boolean", default: false },
        template: { type: "string", multiple: true },
        identity: { type: "string", multiple: true },
        mode: { type: "string", multiple: true },
        only: { type: "string", multiple: true },
        "only-exact": { type: "string", multiple: true },
        "admin-email": { type: "string" },
        "admin-password": { type: "string" },
        "admin-origin": { type: "string" },
        "server-log": { type: "string" },
        json: { type: "string" },
        settle: { type: "string", default: "2000" },
        headed: { type: "boolean", default: false },
        "ignore-https-errors": { type: "boolean", default: false },
    },
});
if (!args.base) {
    console.error("usage: insights-crawl.mjs --base <shop url> [--api <origin>] [--phone 09…] [--seed] [--server-log <file>]");
    process.exit(2);
}

const BASE = args.base.replace(/\/$/, "");
const API = args.api.replace(/\/$/, "");
const HOST = new URL(BASE).hostname;
const TENANT = HOST.split(".")[0];
const SETTLE = Number(args.settle);
const TEMPLATES = args.template?.length ? args.template : ["bazaar", "default"];
const IDENTITIES = args.identity?.length ? args.identity : args.phone ? ["guest", "shopper"] : ["guest"];
const MODES = args.mode?.length ? args.mode : ["load", "nav"];
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/app");

/** The root of each template's route tree, relative to `src/app`. */
const TREES = { bazaar: "bazaar/[tenant]/[locale]", default: "[locale]" };

/** Whether `--only` / `--only-exact` select a route (everything when neither is given). */
function selected(url) {
    const only = args.only ?? [];
    const exact = args["only-exact"] ?? [];
    if (only.length === 0 && exact.length === 0) return true;
    return only.some((o) => url.includes(o)) || exact.includes(url.split("?")[0]);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every `page.tsx` under `dir`, as paths relative to it. */
function pagesUnder(dir) {
    const out = [];
    const walk = (rel) => {
        for (const name of readdirSync(path.join(dir, rel))) {
            const next = path.join(rel, name);
            if (statSync(path.join(dir, next)).isDirectory()) walk(next);
            else if (name === "page.tsx") out.push(rel);
        }
    };
    walk("");
    return out;
}

/** A route file's public path pattern: route groups dropped, `/` for the root. */
function publicPattern(rel) {
    const segments = rel.split(path.sep).filter((s) => s && !/^\(.*\)$/.test(s));
    return `/${segments.join("/")}`;
}

/** An API GET through the shop's tenant, `null` on any failure. */
async function apiGet(pathname, token) {
    const headers = { "X-Raayti-Tenant": TENANT, "Accept-Language": "fa", Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API}${pathname}`, { headers }).catch(() => null);
    if (!res || !res.ok) return null;
    return res.json().catch(() => null);
}

/** An API write through the shop's tenant; answers `{ status, body }`. */
async function apiSend(method, pathname, body, token, { tenant = TENANT } = {}) {
    const headers = { "Content-Type": "application/json", Accept: "application/json" };
    if (tenant) headers["X-Raayti-Tenant"] = tenant;
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API}${pathname}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
}

/** Signs the shopper in through the OTP flow and the mock SMS inbox; answers the bearer token. */
async function shopperToken(phone) {
    const cacheFile = path.join(tmpdir(), `insights-crawl-${TENANT}-${phone}.token`);
    if (existsSync(cacheFile)) {
        const cached = readFileSync(cacheFile, "utf8").trim();
        if (cached && (await apiGet("/api/v1/auth/me", cached))) return cached;
    }
    const token = await signInWithOtp(phone);
    writeFileSync(cacheFile, token, { mode: 0o600 });
    return token;
}

/** The OTP round trip (rate-limited by the API, so `shopperToken` reuses a still-valid token). */
async function signInWithOtp(phone) {
    const latest = () =>
        fetch(`${API}/__mock/sms/api/messages/latest?to=${phone}`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
    const before = (await latest())?.data?.id ?? null;
    const requested = await apiSend("POST", "/api/v1/auth/otp/request", { identifier: phone, channel: "sms" });
    if (requested.status >= 300) throw new Error(`OTP request failed (${requested.status})`);
    let code = null;
    for (let i = 0; i < 40 && !code; i += 1) {
        await sleep(500);
        const body = await latest();
        if (body?.data?.receptor === phone && body.data.otp && body.data.id !== before) code = body.data.otp;
    }
    if (!code) throw new Error("no OTP arrived in the mock SMS inbox (is the API's messages queue worker running?)");
    const verified = await apiSend("POST", "/api/v1/auth/otp/verify", { identifier: phone, code });
    const token = verified.body?.data?.token?.value ?? verified.body?.token?.value;
    if (!token) throw new Error(`OTP verify failed (${verified.status})`);
    return token;
}

/** Signs a staff account in (one global sign-in, no shop header); answers its `act_` bearer token. */
async function adminToken(email, password) {
    const res = await apiSend("POST", "/api/v1/staff/auth/login", { email, password }, undefined, { tenant: null });
    const token = res.body?.data?.token?.value;
    if (!token) throw new Error(`admin sign-in failed (${res.status})`);
    return token;
}

/** Gives the shopper something on every personal page. Idempotent: duplicates are refused or no-ops. */
async function seedShopper(token) {
    const products = (await apiGet("/api/v1/products?per_page=12&stock_status=instock"))?.data ?? [];
    const simple = products.filter((p) => p.type === "simple");
    const picks = (simple.length >= 3 ? simple : products).slice(0, 4);
    const log = [];
    const note = (what, res) => log.push(`${what}: ${res.status}`);
    for (const product of picks.slice(0, 2))
        note(`cart + ${product.id}`, await apiSend("POST", "/api/v1/cart/items", { product_id: product.id, quantity: 1 }, token));
    for (const product of picks.slice(0, 3))
        note(`favourite ${product.id}`, await apiSend("PUT", `/api/v1/account/favorites/${product.id}`, {}, token));
    const lists = (await apiGet("/api/v1/account/wishlists", token))?.data ?? [];
    let list = lists.find((l) => l.name === "Insights");
    if (!list) {
        const created = await apiSend("POST", "/api/v1/account/wishlists", { name: "Insights" }, token);
        note("list", created);
        list = created.body?.data;
    }
    if (list)
        for (const product of picks.slice(1, 3))
            note(
                `list + ${product.id}`,
                await apiSend("PUT", `/api/v1/account/wishlists/${list.id}/items/${product.id}`, {}, token),
            );
    note(
        "alert back_in_stock",
        await apiSend(
            "POST",
            "/api/v1/product-alerts",
            { product_id: picks[0].id, type: "back_in_stock", channels: ["sms"] },
            token,
        ),
    );
    note(
        "alert price_drop",
        await apiSend(
            "POST",
            "/api/v1/product-alerts",
            { product_id: picks[1].id, type: "price_drop", channels: ["sms"] },
            token,
        ),
    );
    const addresses = (await apiGet("/api/v1/account/addresses", token))?.data ?? [];
    if (addresses.length === 0) log.push("addresses: none (add one through the address book)");
    const returns = (await apiGet("/api/v1/account/returns", token))?.data ?? [];
    if (returns.length === 0) {
        const orders = (await apiGet("/api/v1/account/orders?per_page=20", token))?.data ?? [];
        for (const order of orders.filter((o) => o.status === "completed")) {
            const detail = (await apiGet(`/api/v1/account/orders/${order.id}`, token))?.data;
            const line = detail?.line_items?.[0];
            if (!line) continue;
            const res = await apiSend(
                "POST",
                `/api/v1/account/orders/${order.id}/returns`,
                { items: [{ order_line_item_id: Number(line.id), quantity: 1 }], reason: "changed_mind" },
                token,
            );
            note(`return on order ${order.id}`, res);
            if (res.status < 300) break;
        }
    }
    console.log(`seed: ${log.join(", ")}`);
}

/** The ids the dynamic segments are filled with, read from the API. */
async function routeValues(token) {
    const [products, categories, home, brands] = await Promise.all([
        apiGet("/api/v1/products?per_page=1"),
        apiGet("/api/v1/categories"),
        apiGet("/api/v1/storefront/home-collections"),
        apiGet("/api/v1/brands"),
    ]);
    const values = {
        product: products?.data?.[0]?.slug ?? "x",
        category: categories?.data?.[0]?.slug ?? "x",
        collection: home?.data?.rails?.[0]?.collection?.slug ?? "x",
        brand: brands?.data?.[0]?.slug ?? "x",
        page: "1",
        order: "1",
        completedOrder: "1",
        orderKey: "",
        orderNumber: "",
        return: "1",
        list: "1",
    };
    const sitemap = await apiGet("/api/v1/storefront/pages/sitemap");
    const entry = sitemap?.data?.entries?.[0];
    if (entry?.path) values.pagePath = entry.path;
    if (token) {
        const orders = (await apiGet("/api/v1/account/orders?per_page=20", token))?.data ?? [];
        if (orders[0]) {
            values.order = String(orders[0].id);
            values.orderNumber = orders[0].number ?? "";
            values.orderKey = orders[0].order_key ?? "";
        }
        const completed = orders.find((o) => o.status === "completed");
        if (completed) values.completedOrder = String(completed.id);
        const returns = (await apiGet("/api/v1/account/returns", token))?.data ?? [];
        if (returns[0]) values.return = String(returns[0].id);
        const lists = (await apiGet("/api/v1/account/wishlists", token))?.data ?? [];
        if (lists[0]) values.list = String(lists[0].id);
    }
    return values;
}

/** A pattern's concrete URL (path + query) for this shop, or `null` when it cannot be addressed. */
function concreteUrl(pattern, v) {
    const map = {
        "/[...rest]": "/no-such-page-insights-crawl",
        "/product/[slug]": `/product/${encodeURIComponent(v.product)}`,
        "/product/[slug]/review": `/product/${encodeURIComponent(v.product)}/review`,
        "/category/[slug]": `/category/${encodeURIComponent(v.category)}`,
        "/collections/[slug]": `/collections/${encodeURIComponent(v.collection)}`,
        "/pages/[id]": v.pagePath ?? `/pages/${v.page}`,
        "/account/orders/[id]": `/account/orders/${v.order}`,
        "/account/orders/[id]/invoice": `/account/orders/${v.order}/invoice`,
        "/account/orders/[id]/return": `/account/orders/${v.completedOrder}/return`,
        "/account/returns/[id]": `/account/returns/${v.return}`,
        "/account/lists/[id]": `/account/lists/${v.list}`,
        "/checkout/success": `/checkout/success?order_number=${v.orderNumber}&order_key=${v.orderKey}`,
        "/checkout/failed": `/checkout/failed?order_number=${v.orderNumber}&order_key=${v.orderKey}&reason=cancelled`,
        "/alerts/unsubscribe": "/alerts/unsubscribe?token=0000000000000000000000000000000000000000",
        "/verify-email": "/verify-email?token=insights-crawl",
        "/search": "/search?q=%DA%AF%D9%88%D8%B4%DB%8C",
    };
    if (map[pattern]) return map[pattern];
    if (pattern.includes("[")) return null;
    return pattern;
}

/** A sibling route to navigate from: the same layout's index for nested pages, the home otherwise. */
function navOrigins(url) {
    const pathname = url.split("?")[0];
    const origins = ["/"];
    if (pathname.startsWith("/account/") && pathname !== "/account/orders") origins.push("/account/orders");
    else if (pathname.startsWith("/account")) origins.push("/account/profile");
    if (pathname.startsWith("/checkout/")) origins.push("/cart");
    return origins.filter((o) => o !== pathname);
}

const INSIGHT_RE = /Route "([^"]+)": Next\.js encountered ([^\n]*)/;

/** An insight's kind: the reason line without its trailing period, e.g. `uncached data during prerendering or a navigation`. */
const kindOf = (match) => match[2].trim().replace(/\.$/, "").slice(0, 120);

/** Parses one console message: an insight, another dev error, or `null` for noise. */
function classify(text) {
    const match = INSIGHT_RE.exec(text);
    if (match) {
        const frames = [...text.matchAll(/\n\s+at (\S+) \(([^)]+)\)/g)]
            .map((m) => ({ fn: m[1], at: m[2] }))
            .filter((f) => !/node_modules|<anonymous>|_next\/static|next\/dist/.test(f.at) && !f.fn.startsWith("Promise."));
        const component = frames[0]?.fn ?? "?";
        const functions = frames.map((f) => f.fn);
        return { type: "insight", route: match[1], kind: kindOf(match), component, functions };
    }
    return null;
}

/** New output of the dev server's log since `offset`, and the new offset. */
function readLogSince(offset) {
    if (!args["server-log"] || !existsSync(args["server-log"])) return { text: "", offset };
    const buffer = readFileSync(args["server-log"]);
    return { text: buffer.subarray(offset).toString("utf8"), offset: buffer.length };
}

/** Source locations of the insights in a slice of the dev server's output, keyed by route + kind. */
function serverSources(text) {
    const out = [];
    const blocks = text.split(/(?=Error: Route ")/);
    for (const block of blocks) {
        const match = INSIGHT_RE.exec(block);
        if (!match) continue;
        const frames = [...block.matchAll(/\n\s+at (\S+) \((src\/.+?:\d+:\d+)\)/g)].map((m) => ({ fn: m[1], at: m[2] }));
        out.push({
            route: match[1],
            kind: kindOf(match),
            functions: frames.map((f) => f.fn),
            source:
                frames
                    .slice(0, 3)
                    .map((f) => `${f.fn} (${f.at})`)
                    .join(" ← ") || "?",
        });
    }
    return out;
}

const findings = [];
const otherErrors = [];

/** Visits one URL in one way and records what the console and the server log reported. */
async function visit(context, { template, identity, mode, pattern, url, from }) {
    const page = await context.newPage();
    const messages = [];
    let armed = mode === "load";
    page.on("console", (m) => {
        if (!armed || (m.type() !== "error" && m.type() !== "warning")) return;
        messages.push(m.text());
    });
    page.on(
        "pageerror",
        (e) => armed && otherErrors.push({ template, identity, mode, url, text: `pageerror: ${e.message.split("\n")[0]}` }),
    );
    let log = readLogSince(Number.MAX_SAFE_INTEGER);
    if (args["server-log"] && existsSync(args["server-log"])) log = { text: "", offset: statSync(args["server-log"]).size };
    let finalUrl = url;
    let status = null;
    try {
        if (mode === "load") {
            const res = await page.goto(`${BASE}${url}`, { waitUntil: "load", timeout: 90000 });
            status = res?.status() ?? null;
        } else {
            await page.goto(`${BASE}${from}`, { waitUntil: "load", timeout: 90000 });
            await page.waitForFunction(() => Boolean(window.next?.router), null, { timeout: 30000 });
            await sleep(800);
            log = {
                text: "",
                offset: args["server-log"] && existsSync(args["server-log"]) ? statSync(args["server-log"]).size : 0,
            };
            armed = true;
            const before = page.url();
            await page.evaluate((to) => window.next.router.push(to), url);
            await page.waitForURL((u) => u.href !== before, { timeout: 60000 }).catch(() => undefined);
        }
        await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
        await sleep(SETTLE);
        finalUrl = new URL(page.url()).pathname;
    } catch (error) {
        otherErrors.push({ template, identity, mode, url, text: `visit failed: ${String(error).split("\n")[0]}` });
    }
    const server = serverSources(readLogSince(log.offset).text);
    const seen = new Set();
    for (const text of messages) {
        const found = classify(text);
        if (!found) {
            if (
                /Warning: |Error: /.test(text) &&
                !/Failed to load resource|\[HMR\]|\[Fast Refresh\]|Download the React DevTools/.test(text)
            ) {
                otherErrors.push({ template, identity, mode, url, text: text.split("\n")[0].slice(0, 200) });
            }
            continue;
        }
        const overlap = (s) => s.functions.filter((fn) => found.functions.includes(fn)).length;
        const match = server
            .filter((s) => s.route === found.route && found.kind === s.kind && overlap(s) > 0)
            .sort((a, b) => overlap(b) - overlap(a))[0];
        const source = match?.source ?? null;
        const key = `${found.route}|${found.kind}|${source ?? found.component}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({
            template,
            identity,
            mode,
            pattern,
            url,
            from: from ?? null,
            finalUrl,
            status,
            route: found.route,
            kind: found.kind,
            component: found.component,
            source,
        });
    }
    for (const s of server) {
        const key = `${s.route}|${s.kind}`;
        if ([...seen].some((k) => k.startsWith(key) && k.endsWith(`|${s.source}`))) continue;
        seen.add(`${key} data|${s.source}`);
        findings.push({
            template,
            identity,
            mode,
            pattern,
            url,
            from: from ?? null,
            finalUrl,
            status,
            route: s.route,
            kind: `${s.kind} (server log only)`,
            component: s.functions[0] ?? "?",
            source: s.source,
        });
    }
    const flag = findings.some(
        (f) =>
            f.url === url &&
            f.mode === mode &&
            f.identity === identity &&
            f.template === template &&
            (f.from ?? null) === (from ?? null),
    );
    console.log(
        `${flag ? "INSIGHT" : "ok     "} [${template}/${identity}/${mode}${from ? ` from ${from}` : ""}] ${url}${finalUrl !== url.split("?")[0] ? ` → ${finalUrl}` : ""}`,
    );
    await page.close();
}

/** Opens an editor session in this context through the admin's handoff, as the admin's launch page does. */
async function openEditor(context) {
    const token = await adminToken(args["admin-email"], args["admin-password"]);
    const handoff = await apiSend("POST", "/api/v1/admin/composer/handoff", {}, token);
    const startUrl = handoff.body?.data?.start_url;
    const t = startUrl ? new URL(startUrl).searchParams.get("t") : null;
    if (!t) throw new Error(`composer handoff failed (${handoff.status})`);
    const adminOrigin = args["admin-origin"];
    if (!adminOrigin) throw new Error("--admin-origin (the one admin origin the API accepts) is required for the editor");
    const res = await context.request.post(`${BASE}/__editor/start`, {
        form: { t, locale: "fa" },
        headers: { Origin: adminOrigin },
        maxRedirects: 0,
    });
    if (res.status() >= 400) throw new Error(`/__editor/start answered ${res.status()}`);
}

async function main() {
    let token = null;
    if (IDENTITIES.includes("shopper")) {
        if (!args.phone) throw new Error("--identity shopper needs --phone");
        token = await shopperToken(args.phone);
        if (args.seed) await seedShopper(token);
    }
    const values = await routeValues(token);
    const browser = await chromium.launch({ headless: !args.headed });
    for (const template of TEMPLATES) {
        const tree = path.join(APP_DIR, TREES[template]);
        const patterns = [...new Set(pagesUnder(tree).map(publicPattern))].sort();
        const routes = patterns
            .map((pattern) => ({ pattern, url: concreteUrl(pattern, values) }))
            .filter((r) => r.url && selected(r.url));
        for (const identity of IDENTITIES) {
            const context = await browser.newContext({ locale: "fa-IR", ignoreHTTPSErrors: args["ignore-https-errors"] });
            const cookies = [{ name: "raayti_template_preview", value: template, domain: HOST, path: "/" }];
            if (identity === "shopper")
                cookies.push({ name: "raayti_session", value: token, domain: HOST, path: "/", httpOnly: true });
            await context.addCookies(cookies);
            for (const route of routes) {
                if (MODES.includes("load")) await visit(context, { template, identity, mode: "load", ...route });
                if (MODES.includes("nav")) {
                    for (const from of navOrigins(route.url))
                        await visit(context, { template, identity, mode: "nav", ...route, from });
                }
            }
            await context.close();
        }
    }
    if (args["admin-email"] && args["admin-password"] && selected("/__editor")) {
        const context = await browser.newContext({ locale: "fa-IR", ignoreHTTPSErrors: args["ignore-https-errors"] });
        try {
            await openEditor(context);
            await visit(context, { template: "editor", identity: "admin", mode: "load", pattern: "/__editor", url: "/__editor" });
        } catch (error) {
            otherErrors.push({ template: "editor", identity: "admin", mode: "load", url: "/__editor", text: String(error) });
        }
        await context.close();
    }
    await browser.close();

    const unique = new Map();
    for (const f of findings) {
        const key = `${f.route}|${f.kind.replace(" (server log only)", "")}|${f.source ?? f.component}`;
        const row = unique.get(key) ?? {
            route: f.route,
            kind: f.kind,
            component: f.component,
            source: f.source,
            seenIn: new Set(),
        };
        row.source = row.source ?? f.source;
        row.seenIn.add(`${f.template}/${f.identity}/${f.mode}`);
        unique.set(key, row);
    }
    console.log(`\n## Insights (${unique.size} unique, ${findings.length} sightings)\n`);
    if (unique.size) {
        console.log("| route | insight | component | source | seen in |");
        console.log("|---|---|---|---|---|");
        for (const row of unique.values()) {
            console.log(
                `| \`${row.route}\` | ${row.kind} | \`${row.component}\` | ${row.source ? `\`${row.source}\`` : "?"} | ${[...row.seenIn].join(", ")} |`,
            );
        }
    }
    if (otherErrors.length) {
        console.log(`\n## Other dev errors (${otherErrors.length})\n`);
        const seenOther = new Set();
        for (const e of otherErrors) {
            const key = `${e.url}|${e.text}`;
            if (seenOther.has(key)) continue;
            seenOther.add(key);
            console.log(`- [${e.template}/${e.identity}/${e.mode}] ${e.url}: ${e.text}`);
        }
    }
    if (args.json) writeFileSync(args.json, JSON.stringify({ findings, otherErrors }, null, 2));
    process.exit(unique.size ? 1 : 0);
}

main().catch((error) => {
    console.error(error);
    process.exit(2);
});
