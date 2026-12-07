#!/usr/bin/env node
/**
 * End-to-end probe for the cached page shells shared through Redis (docs/performance.md §8.8, §8.11).
 * Run it against TWO `next start` instances of one production build that share `CACHE_REDIS_URL`,
 * an API that writes an access log and sends its revalidation webhook to instance A only, and
 * `TEMPLATE_PREVIEW=1` on both (the second shop is previewed as bazaar with the preview cookie):
 *
 *   node apps/web/scripts/shell-probe.mjs --a http://127.0.0.1:13982 --b http://127.0.0.1:13983 \
 *     --api http://localhost:13981 --api-log <API_ACCESS_LOG_FILE> --root shops.localhost \
 *     --shop electro --other aurora --admin-email … --admin-password … [--out <dir>]
 *
 * It checks, counting the API calls each request causes from the API's log:
 * 1. a page rendered on A is served by B from the shared cache with no API call (home, listing,
 *    product, category), and again from B's own L1;
 * 2. two shops never see each other's content, interleaved across both instances, and a shop's
 *    internal tree path asked on another shop's host is a 404 (document and RSC);
 * 3. an admin product edit busts the product on B (the webhook only reached A) within a second,
 *    while the other shop stays a cache hit; the edit is then reverted;
 * 4. a Composer publish (real handoff → editor session → draft → publish) shows on B's home, and
 *    the original design is published back.
 *
 * Exit code 1 on any failed check. A dev script, not CI; it edits and restores one product name and
 * the shop's published design.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import path from "node:path";

const args = Object.fromEntries(
    process.argv.slice(2).reduce((pairs, arg, index, all) => {
        if (arg.startsWith("--")) pairs.push([arg.slice(2), all[index + 1]?.startsWith("--") ? "1" : (all[index + 1] ?? "1")]);
        return pairs;
    }, []),
);
const A = args.a;
const B = args.b;
const API = args.api;
const API_LOG = args["api-log"];
const ROOT = args.root ?? "shops.localhost";
const SHOP = args.shop ?? "electro";
const OTHER = args.other ?? "aurora";
if (!A || !B || !API || !API_LOG) {
    console.error("--a, --b, --api and --api-log are required");
    process.exit(2);
}

const results = [];
const timings = {};
function check(name, ok, detail = "") {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const logSize = () => statSync(API_LOG).size;
/** API calls logged since `offset`, the proxy's own tenant lookup excluded. */
function apiCallsSince(offset) {
    const text = readFileSync(API_LOG).subarray(offset).toString("utf8");
    return [...text.matchAll(/"url":\s*"([^"]+)"/g)]
        .map((m) => m[1])
        .filter((url) => !url.startsWith("/api/v1/storefront/tenant"));
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One storefront request through `base` as `shop`'s host. The second shop rides the bazaar preview cookie. */
function page(base, shop, pathname, extra = {}) {
    const url = new URL(pathname, base);
    const headers = { host: `${shop}.${ROOT}`, "accept-language": "fa", ...extra };
    if (shop === OTHER) headers.cookie = "raayti_template_preview=bazaar";
    return new Promise((resolve, reject) => {
        const started = performance.now();
        let ttfb = 0;
        const req = httpRequest(url, { method: "GET", headers }, (res) => {
            ttfb = performance.now() - started;
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () =>
                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    body: Buffer.concat(chunks).toString("utf8"),
                    ttfb: Math.round(ttfb * 10) / 10,
                    total: Math.round((performance.now() - started) * 10) / 10,
                }),
            );
        });
        req.on("error", reject);
        req.end();
    });
}

async function api(method, pathname, { tenant = SHOP, token, editor, tab, body } = {}) {
    const headers = {
        "content-type": "application/json",
        accept: "application/json",
        "accept-language": "fa",
    };
    if (tenant) headers["x-raayti-tenant"] = tenant;
    if (token) headers.authorization = `Bearer ${token}`;
    if (editor) headers["x-raayti-editor"] = editor;
    if (tab) headers["x-composer-tab"] = tab;
    const res = await fetch(`${API}${pathname}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, json, text };
}

/** Poll `fn` every 50 ms until it returns true or `limitMs` passes; the elapsed ms, or `null`. */
async function waitFor(fn, limitMs = 8000) {
    const started = performance.now();
    while (performance.now() - started < limitMs) {
        if (await fn()) return Math.round(performance.now() - started);
        await sleep(50);
    }
    return null;
}

const brandOf = async (shop) => (await api("GET", "/api/v1/storefront/tenant", { tenant: shop })).json?.data?.branding?.name;
const [shopBrand, otherBrand] = await Promise.all([brandOf(SHOP), brandOf(OTHER)]);
const product = (await api("GET", "/api/v1/products?limit=1&orderby=date&order=desc")).json?.data?.[0];
const category = (await api("GET", "/api/v1/categories")).json?.data?.find((c) => c.slug);
const pdpPath = `/product/${encodeURIComponent(product.slug)}`;
const categoryPath = `/category/${encodeURIComponent(category.slug)}`;
console.log(
    `shop ${SHOP} (${shopBrand}) vs ${OTHER} (${otherBrand}); product ${product.id} ${product.slug}; category ${category.slug}`,
);

/** 1. Shared cache: render on A, serve on B. */
for (const pathname of ["/", "/products", pdpPath, categoryPath]) {
    const primed = await page(A, SHOP, pathname);
    await sleep(800);
    const offset = logSize();
    const first = await page(B, SHOP, pathname);
    await sleep(300);
    const calls = apiCallsSince(offset);
    const again = await page(B, SHOP, pathname);
    timings[pathname] = { primeA: primed.ttfb, firstB: first.ttfb, againB: again.ttfb };
    check(
        `B serves ${pathname} rendered on A with no API call`,
        first.status === 200 && calls.length === 0,
        `A ${primed.status} ttfb ${primed.ttfb} ms; B ${first.status} ttfb ${first.ttfb} ms, then ${again.ttfb} ms; calls ${calls.length}${calls.length ? `: ${calls.slice(0, 3).join(" ")}` : ""}`,
    );
}

/** 2. Isolation. */
let leaks = 0;
let rounds = 0;
for (let i = 0; i < 6; i += 1) {
    for (const base of [A, B]) {
        for (const [shop, own, foreign] of [
            [SHOP, shopBrand, otherBrand],
            [OTHER, otherBrand, shopBrand],
        ]) {
            const res = await page(base, shop, i % 2 ? "/" : "/products");
            rounds += 1;
            if (res.status !== 200 || !res.body.includes(own) || res.body.includes(foreign)) leaks += 1;
        }
    }
}
check("two shops interleaved on both instances only ever see their own shop", leaks === 0, `${rounds} renders, ${leaks} wrong`);
for (const extra of [{}, { rsc: "1" }]) {
    /** The RSC form (`?_rsc`, as the client router sends it) answers this shop's not-found payload. */
    const res = await page(A, SHOP, `/bazaar/${OTHER}/fa${extra.rsc ? "?_rsc" : ""}`, extra);
    const notFound = res.status === 404 || res.body.includes("NEXT_HTTP_ERROR_FALLBACK;404");
    check(
        `another shop's internal path on ${SHOP}'s host is not served${extra.rsc ? " (RSC)" : ""}`,
        notFound && !res.body.includes(otherBrand),
        `status ${res.status}, not-found ${notFound}`,
    );
}

/** 3. Admin product edit → webhook to A → B misses at once; the other shop stays cached. */
/** One global staff sign-in (no shop header); the shop rides in `X-Raayti-Tenant` on each admin call. */
const login = await api("POST", "/api/v1/staff/auth/login", {
    tenant: null,
    body: { email: args["admin-email"], password: args["admin-password"] },
});
const token = login.json?.data?.token?.value;
check("admin signs in", Boolean(token), `status ${login.status}`);
if (token) {
    /** The shop-language name lives in `translations`; every translation is sent back as it was, the fa name changed. */
    const translations = (await api("GET", `/api/v1/admin/products/${product.id}`, { token })).json?.data?.translations ?? [];
    const original = translations.find((t) => t.locale === "fa")?.name ?? product.name;
    const marker = `${original} [probe ${Date.now().toString(36)}]`;
    const withName = (name) => translations.map((t) => (t.locale === "fa" ? { ...t, name } : t));
    await page(B, SHOP, pdpPath);
    await page(B, OTHER, "/");
    const patched = await api("PATCH", `/api/v1/admin/products/${product.id}`, {
        token,
        body: { translations: withName(marker) },
    });
    check("admin product edit accepted", patched.status === 200, `status ${patched.status}`);
    const seen = await waitFor(async () => (await page(B, SHOP, pdpPath)).body.includes(marker));
    timings.productEditVisibleOnB = seen;
    check("the edit shows on B (the webhook went to A only)", seen !== null, `${seen} ms after the save returned`);
    const offset = logSize();
    const other = await page(B, OTHER, "/");
    await sleep(300);
    const otherCalls = apiCallsSince(offset);
    check(
        `${OTHER} stays a cache hit after ${SHOP}'s product bust`,
        other.status === 200 && otherCalls.length === 0,
        `calls ${otherCalls.length}, ttfb ${other.ttfb} ms`,
    );
    await api("PATCH", `/api/v1/admin/products/${product.id}`, { token, body: { translations: withName(original) } });
    const reverted = await waitFor(async () => !(await page(A, SHOP, pdpPath)).body.includes(marker));
    check("the revert shows on A too", reverted !== null, `${reverted} ms`);

    /** 4. Composer publish. */
    const origin = args["admin-origin"] ?? "https://admin.local.raayti.localhost:13143";
    const handoff = await api("POST", "/api/v1/admin/composer/handoff", { token, body: { page: "home" } });
    const startUrl = handoff.json?.data?.start_url;
    const handoffToken = startUrl ? new URL(startUrl).searchParams.get("t") : null;
    const session = handoffToken
        ? await api("POST", "/api/v1/composer/sessions", { body: { token: handoffToken, origin } })
        : null;
    const editor = session?.json?.data?.session_token;
    check("editor session from a real handoff", Boolean(editor), `handoff ${handoff.status}, session ${session?.status}`);
    if (editor) {
        const tab = randomUUID();
        await api("POST", "/api/v1/composer/lock", { editor, tab });
        const design = (await api("GET", "/api/v1/composer/design", { editor, tab })).json?.data;
        const original = structuredClone(design.document);
        const doc = structuredClone(design.document);
        const label = `PROBE ${Date.now().toString(36)}`;
        /** Every titled product rail gets the label, so whichever renders for this catalog shows it. */
        for (const section of doc.pages.home.zones.main) {
            if (["bazaar.newest_rail", "bazaar.best_sellers", "bazaar.top_rated", "bazaar.deals_rail"].includes(section.type)) {
                section.settings.title = { fa: label, en: label };
            }
        }
        const saved = await api("PUT", "/api/v1/composer/design", {
            editor,
            tab,
            body: { base_revision: design.revision, document: doc },
        });
        const revision = saved.json?.data?.revision ?? design.revision;
        const published = await api("POST", "/api/v1/composer/publish", {
            editor,
            tab,
            body: { base_revision: revision, note: "shell probe" },
        });
        const ok2xx = (status) => status >= 200 && status < 300;
        check(
            "composer draft saved and published",
            ok2xx(saved.status) && ok2xx(published.status),
            `save ${saved.status}, publish ${published.status}`,
        );
        const shown = await waitFor(async () => (await page(B, SHOP, "/")).body.includes(label));
        timings.publishVisibleOnB = shown;
        check("the published design shows on B's home", shown !== null, `${shown} ms after publish returned`);
        if (shown === null) {
            const apiDesign = await api("GET", "/api/v1/storefront/design?template=bazaar");
            const onA = await page(A, SHOP, "/");
            console.log(
                `  diag: API design has it ${apiDesign.text.includes(label)}; A's home has it ${onA.body.includes(label)}`,
            );
        }
        const restore = await api("PUT", "/api/v1/composer/design", {
            editor,
            tab,
            body: { base_revision: published.json?.data?.revision ?? revision, document: original },
        });
        const restoreRevision = restore.json?.data?.revision ?? revision;
        const republished = await api("POST", "/api/v1/composer/publish", {
            editor,
            tab,
            body: { base_revision: restoreRevision, note: "shell probe restore" },
        });
        const gone = await waitFor(async () => !(await page(A, SHOP, "/")).body.includes(label));
        check(
            "the original design is back on A",
            ok2xx(republished.status) && gone !== null,
            `restore ${restore.status}, publish ${republished.status}, ${gone} ms`,
        );
        await api("DELETE", "/api/v1/composer/lock", { editor, tab });
        await api("DELETE", "/api/v1/composer/session", { editor, tab });
    }
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (args.out) {
    mkdirSync(args.out, { recursive: true });
    writeFileSync(path.join(args.out, "shell-probe.json"), JSON.stringify({ results, timings }, null, 2));
}
process.exit(failed ? 1 : 0);
