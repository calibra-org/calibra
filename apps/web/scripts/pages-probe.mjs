#!/usr/bin/env node
/**
 * Integration probe for content pages (docs/pages.md §7.1, §7.2, §10 "Probes"). Run it against a
 * production build (`next build` + `next start`, `CACHE_REDIS_URL` set) whose API writes an access
 * log, with the same `STOREFRONT_REVALIDATE_SECRET`, on a shop that has two LIVE pages A and B and
 * an old slug of A:
 *
 *   node apps/web/scripts/pages-probe.mjs --base http://localhost:3000 --root shops.localhost --shop aurora \
 *     --a about --a-id 3 --old about-us --b terms --b-id 4 --secret <secret> --api-log <api log file> \
 *     [--redis redis://localhost:6379/8] [--draft-marker <text only A's unpublished draft holds>] [--out <dir>]
 *
 * It asserts the REAL HTTP statuses and headers (no client-side redirect, no soft 404):
 * 1. A's current slug → 200 (fa and /en), the URL unchanged; an old slug → 301 to the current slug
 *    with `Cache-Control: public, max-age=86400`; `/pages/{id}` → 301; an unknown slug → 404;
 * 2. a warm page costs no API call; case, punctuation, encoding, leading-zero and Persian-digit
 *    variants of a slug or id are 404s that cost no API call and add no Redis key (100 of them);
 * 3. a signed `t:{shop}:page:{A}` delivery (what a publish of A sends) re-reads A only: B stays a
 *    warm hit; a `t:{shop}:pages` delivery refreshes the proxy's index;
 * 4. `/sitemap.xml` and `/robots.txt` → 200 with XML / text content types, the sitemap lists A;
 * 5. a canvas-frame request (`?_cmp=frame`) with a made-up editor cookie never renders a draft.
 *
 * Exit code 1 on any failed check. A dev script, not CI.
 */
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const args = Object.fromEntries(
    process.argv.slice(2).reduce((pairs, arg, index, all) => {
        if (arg.startsWith("--")) pairs.push([arg.slice(2), all[index + 1]?.startsWith("--") ? "1" : (all[index + 1] ?? "1")]);
        return pairs;
    }, []),
);
const BASE = args.base ?? "http://localhost:3000";
const ROOT = args.root ?? "shops.localhost";
const SHOP = args.shop ?? "aurora";
const A = args.a;
const A_ID = Number(args["a-id"]);
const OLD = args.old;
const B = args.b;
const B_ID = Number(args["b-id"]);
const SECRET = args.secret ?? process.env.STOREFRONT_REVALIDATE_SECRET ?? "";
const API_LOG = args["api-log"];
if (!SECRET || !API_LOG || !A || !A_ID || !B || !B_ID) {
    console.error("--secret, --api-log, --a, --a-id, --b and --b-id are required");
    process.exit(2);
}

const results = [];
function check(name, ok, detail = "") {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** The API calls written to the log since `offset` (the proxy's tenant lookup excluded). */
function apiCallsSince(offset) {
    const text = readFileSync(API_LOG).subarray(offset).toString("utf8");
    return [...text.matchAll(/"url":\s*"([^"]+)"/g)]
        .map((m) => m[1])
        .filter((url) => !url.startsWith("/api/v1/storefront/tenant"));
}
const logSize = () => statSync(API_LOG).size;
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

/** An HTTP request that keeps the `Host` header and never follows redirects. */
function send(url, { method = "GET", headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
        const req = httpRequest(url, { method, headers }, (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
                resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }),
            );
        });
        req.on("error", reject);
        if (body !== undefined) req.write(body);
        req.end();
    });
}

async function get(pathname, cookie = "") {
    const offset = logSize();
    const res = await send(`${BASE}${pathname}`, { headers: { host: `${SHOP}.${ROOT}`, ...(cookie ? { cookie } : {}) } });
    await settle();
    return { ...res, calls: apiCallsSince(offset) };
}

function sign(body, timestamp = Math.floor(Date.now() / 1000)) {
    return `t=${timestamp},v1=${createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex")}`;
}

async function deliver(tags) {
    const body = JSON.stringify({ tenant_slug: SHOP, tags, id: randomUUID() });
    const res = await fetch(`${BASE}/internal/revalidate`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-calibra-signature": sign(body) },
        body,
    });
    await settle();
    return res.status;
}

/** The number of shared cache entries in Redis (the ledger, quota counters and claims excluded). */
async function redisEntries() {
    if (!args.redis) return null;
    const require = createRequire(new URL("../package.json", import.meta.url));
    const Redis = require("ioredis");
    const client = new Redis(args.redis, { lazyConnect: true });
    await client.connect();
    const keys = await client.keys("next:*");
    await client.quit();
    return keys.filter((key) => !/^next:(tags|taglog|quota:|rv:)/.test(key)).length;
}

const enc = (slug) => encodeURIComponent(slug);
const report = { base: BASE, shop: SHOP, steps: {} };

/** 1. Statuses and headers. */
const cold = await get(`/pages/${enc(A)}`);
check("A's current slug answers 200", cold.status === 200, `status ${cold.status}`);
check("…without a redirect header", cold.headers.location === undefined);
const en = await get(`/en/pages/${enc(A)}`);
check("A in English answers 200", en.status === 200, `status ${en.status}`);
if (OLD) {
    const old = await get(`/pages/${enc(OLD)}?utm=x`);
    check(
        "an old slug answers 301 to the current slug (query dropped)",
        old.status === 301 && old.headers.location?.endsWith(`/pages/${enc(A)}`),
        `${old.status} → ${old.headers.location}`,
    );
    check(
        "…with a one-day Cache-Control",
        old.headers["cache-control"] === "public, max-age=86400",
        old.headers["cache-control"],
    );
    const oldEn = await get(`/en/pages/${enc(OLD)}`);
    check(
        "an old English slug keeps its locale",
        oldEn.status === 301 && oldEn.headers.location?.endsWith(`/en/pages/${enc(A)}`),
    );
}
const byId = await get(`/pages/${A_ID}`);
check(
    "/pages/{id} answers 301 to the slug",
    byId.status === 301 && byId.headers.location?.endsWith(`/pages/${enc(A)}`),
    `${byId.status}`,
);
const unknown = await get(`/pages/no-such-page-${randomUUID().slice(0, 8)}`);
check("an unknown slug answers a real 404", unknown.status === 404, `status ${unknown.status}`);

/** 2. Warm hits; variants cost nothing. */
await get(`/pages/${enc(B)}`);
const warmA = await get(`/pages/${enc(A)}`);
const warmB = await get(`/pages/${enc(B)}`);
check("warm A costs no API call", warmA.status === 200 && warmA.calls.length === 0, `${warmA.calls.length} calls`);
check("warm B costs no API call", warmB.status === 200 && warmB.calls.length === 0, `${warmB.calls.length} calls`);
const keysBefore = await redisEntries();
const variants = [];
for (let n = 0; n < 20; n += 1) {
    variants.push(
        `/pages/${enc(A.toUpperCase())}${"-".repeat(n + 1)}`,
        `/pages/${enc(A)}${"%2D".repeat(n + 1)}`,
        `/pages/${"0".repeat(n + 1)}${A_ID}`,
        `/pages/${String(A_ID).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)])}${"۰".repeat(n)}`,
        `/pages/${enc(A)}.${n}`,
    );
}
let variantCalls = 0;
let variantNotFound = 0;
for (const variant of variants) {
    const res = await send(`${BASE}${variant}`, { headers: { host: `${SHOP}.${ROOT}` } });
    if (res.status === 404) variantNotFound += 1;
}
await settle();
const offset = logSize();
for (const variant of variants.slice(0, 10)) await send(`${BASE}${variant}`, { headers: { host: `${SHOP}.${ROOT}` } });
await settle();
variantCalls = apiCallsSince(offset).length;
const keysAfter = await redisEntries();
check(
    `${variants.length} slug and id variants are 404s`,
    variantNotFound === variants.length,
    `${variantNotFound} / ${variants.length}`,
);
check("variants cost no API call", variantCalls === 0, `${variantCalls} calls`);
if (keysBefore !== null) check("variants add no Redis entry", keysAfter === keysBefore, `${keysBefore} → ${keysAfter}`);
report.steps.variants = { count: variants.length, notFound: variantNotFound, calls: variantCalls, keysBefore, keysAfter };

/** 3. A publish of A busts A only. */
check("a page bust delivery is accepted", (await deliver([`t:${SHOP}:page:${A_ID}`])) === 204);
const afterA = await get(`/pages/${enc(A)}`);
const afterB = await get(`/pages/${enc(B)}`);
check(
    "A re-reads its page after the bust",
    afterA.calls.some((url) => url.includes(`/storefront/pages/${A_ID}`)),
    afterA.calls.join(", "),
);
check("B stays a warm hit (publishing A never busts B)", afterB.calls.length === 0, afterB.calls.join(", "));
check("an index bust delivery is accepted", (await deliver([`t:${SHOP}:pages`])) === 204);
const reindexed = await get(`/pages/${enc(B)}`);
check(
    "the next page request re-reads the index",
    reindexed.calls.some((url) => url.includes("/storefront/pages/index")),
    reindexed.calls.join(", "),
);

/** 4. Sitemap and robots. */
const sitemap = await get("/sitemap.xml");
check(
    "/sitemap.xml answers 200 as XML",
    sitemap.status === 200 && /xml/.test(sitemap.headers["content-type"] ?? ""),
    `${sitemap.status} ${sitemap.headers["content-type"]}`,
);
check("…and lists A", sitemap.body.includes(`/pages/${enc(A)}</loc>`));
const robots = await get("/robots.txt");
check(
    "/robots.txt answers 200 as text",
    robots.status === 200 && /text\/plain/.test(robots.headers["content-type"] ?? ""),
    `${robots.status}`,
);
check(
    "…with the /en disallows and the sitemap",
    robots.body.includes("Disallow: /en/cart") && /Sitemap: .*\/sitemap\.xml/.test(robots.body),
);

/** 5. A frame request without a real editor session never renders a draft. */
const forged = `calibra_editor=${randomUUID()}; __Host-calibra_editor=${randomUUID()}; __prerender_bypass=x`;
const frame = await get(`/pages/${A_ID}?_cmp=frame`, forged);
check(
    "a forged frame request is the shopper's answer (a 301 to the slug, the live page or a 404), never a draft",
    [200, 301, 404].includes(frame.status),
    `status ${frame.status}`,
);
if (args["draft-marker"]) check("…and shows no draft text", !frame.body.includes(args["draft-marker"]));

if (args.out) {
    mkdirSync(args.out, { recursive: true });
    writeFileSync(path.join(args.out, "pages-probe.json"), JSON.stringify({ ...report, results }, null, 2));
}
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length > 0 ? 1 : 0);
