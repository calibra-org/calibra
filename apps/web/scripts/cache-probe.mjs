#!/usr/bin/env node
/**
 * Integration probe for the storefront's shared data cache and its revalidation webhook
 * (docs/performance.md §3.4, §8.5, §8.9). Run it against a production build (`next build` +
 * `next start`) whose API writes an access log, with the same `STOREFRONT_REVALIDATE_SECRET`:
 *
 *   node apps/web/scripts/cache-probe.mjs --base http://localhost:3000 --root shops.localhost \
 *     --shops electro,aurora --secret <secret> --api-log <api log file> \
 *     [--next-dir apps/web/.next] [--api http://localhost:3333 --admin-email … --admin-password … --admin-origin …] \
 *     [--out <dir>]
 *
 * It checks, counting the API calls each request causes from the API's log:
 * 1. a warm shop page costs no public API call, and two shops never see each other's entries;
 * 2. the webhook refuses unsigned, mis-signed, stale, oversized, malformed and cross-shop deliveries;
 * 3. a valid delivery for `t:{shop}:catalog` re-reads only that shop's catalog (categories stay
 *    cached, the other shop stays fully cached), and a replayed delivery is not re-applied;
 * 4. a stray Draft Mode cookie is ignored (cached render) and cleared, alone or next to a made-up
 *    editor cookie: only the signed editor scope of a real session switches the cache off;
 * 5. with admin credentials, a real editor handoff turns Draft Mode on, and the editor's renders
 *    bypass the cache without writing to it (shoppers stay on their cached entry).
 *
 * Exit code 1 on any failed check. A dev script, not CI.
 */
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import path from "node:path";

const args = Object.fromEntries(
    process.argv.slice(2).reduce((pairs, arg, index, all) => {
        if (arg.startsWith("--")) pairs.push([arg.slice(2), all[index + 1]?.startsWith("--") ? "1" : (all[index + 1] ?? "1")]);
        return pairs;
    }, []),
);
const BASE = args.base ?? "http://localhost:3000";
const ROOT = args.root ?? "shops.localhost";
const SHOPS = (args.shops ?? "electro,aurora").split(",");
const SECRET = args.secret ?? process.env.STOREFRONT_REVALIDATE_SECRET ?? "";
const API_LOG = args["api-log"];
const OUT = args.out;
if (!SECRET || !API_LOG) {
    console.error("--secret and --api-log are required");
    process.exit(2);
}

const results = [];
function check(name, ok, detail = "") {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** The API calls written to the log since `offset` (the proxy's own tenant lookup excluded). */
function apiCallsSince(offset) {
    /** `offset` is a byte size (`statSync`): slice the bytes, not the decoded string (Persian URLs are multi-byte). */
    const text = readFileSync(API_LOG).subarray(offset).toString("utf8");
    return [...text.matchAll(/"url":\s*"([^"]+)"/g)]
        .map((m) => m[1])
        .filter((url) => !url.startsWith("/api/v1/storefront/tenant"));
}
const logSize = () => statSync(API_LOG).size;
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

/**
 * An HTTP request that keeps the `Host` header (`fetch` drops it, and the shop is chosen by Host).
 * Resolves `{ status, body, setCookie }`.
 */
function send(url, { method = "GET", headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
        const req = httpRequest(url, { method, headers }, (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () => {
                const raw = res.headers["set-cookie"] ?? [];
                resolve({
                    status: res.statusCode,
                    body: Buffer.concat(chunks).toString("utf8"),
                    setCookie: raw,
                    headers: res.headers,
                });
            });
        });
        req.on("error", reject);
        if (body !== undefined) req.write(body);
        req.end();
    });
}

/** GET a shop page; returns status, body, set-cookie and the public API calls it caused. */
async function page(shop, pathname = "/", cookie = "") {
    const offset = logSize();
    const started = performance.now();
    const res = await send(`${BASE}${pathname}`, { headers: { host: `${shop}.${ROOT}`, ...(cookie ? { cookie } : {}) } });
    const ms = Math.round(performance.now() - started);
    await settle();
    return {
        status: res.status,
        body: res.body,
        ms,
        setCookie: res.setCookie,
        headers: res.headers,
        calls: apiCallsSince(offset),
    };
}

function sign(body, timestamp = Math.floor(Date.now() / 1000), secret = SECRET) {
    return `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

async function deliver(body, signature) {
    const res = await fetch(`${BASE}/internal/revalidate`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(signature === null ? {} : { "x-calibra-signature": signature }) },
        body,
    });
    return res.status;
}

const [A, B] = SHOPS;
const report = { base: BASE, shops: SHOPS, steps: {} };

/** 1. Warm pages and isolation. */
for (const shop of SHOPS) await page(shop);
const warmA = await page(A);
const warmB = await page(B);
report.steps.warm = { [A]: { ms: warmA.ms, calls: warmA.calls }, [B]: { ms: warmB.ms, calls: warmB.calls } };
check(
    `warm ${A} home costs no public API call`,
    warmA.status === 200 && warmA.calls.length === 0,
    `${warmA.calls.length} calls, ${warmA.ms} ms`,
);
check(
    `warm ${B} home costs no public API call`,
    warmB.status === 200 && warmB.calls.length === 0,
    `${warmB.calls.length} calls, ${warmB.ms} ms`,
);

const tenantName = async (shop) => {
    const api = args.api ?? null;
    if (!api) return null;
    const res = await fetch(`${api}/api/v1/storefront/tenant`, { headers: { "x-calibra-tenant": shop } });
    if (!res.ok) return null;
    const { data } = await res.json();
    return data.branding?.name ?? data.name;
};
const [nameA, nameB] = [await tenantName(A), await tenantName(B)];
if (nameA && nameB && nameA !== nameB) {
    check(`${A} page shows its own name, never ${B}'s`, warmA.body.includes(nameA) && !warmA.body.includes(nameB));
    check(`${B} page shows its own name, never ${A}'s`, warmB.body.includes(nameB) && !warmB.body.includes(nameA));
}

/** 2. Refused deliveries. */
const good = (tags, id = randomUUID()) => JSON.stringify({ tenant_slug: A, tags, id });
const body0 = good([`t:${A}:catalog`]);
check("unsigned delivery → 401", (await deliver(body0, null)) === 401);
check("wrong secret → 401", (await deliver(body0, sign(body0, undefined, "x".repeat(48)))) === 401);
check("stale timestamp → 401", (await deliver(body0, sign(body0, Math.floor(Date.now() / 1000) - 301))) === 401);
check("body changed after signing → 401", (await deliver(body0.replace(A, B), sign(body0))) === 401);
const foreign = JSON.stringify({ tenant_slug: A, tags: [`t:${A}:catalog`, `t:${B}:catalog`], id: randomUUID() });
check("a tag of another shop → 403", (await deliver(foreign, sign(foreign))) === 403);
const malformed = JSON.stringify({ tenant_slug: A, tags: [], id: randomUUID() });
check("malformed delivery → 400", (await deliver(malformed, sign(malformed))) === 400);
const huge = JSON.stringify({ tenant_slug: A, tags: [`t:${A}`], id: randomUUID(), pad: "x".repeat(70 * 1024) });
check("oversized delivery → 413", (await deliver(huge, sign(huge))) === 413);
const afterRefused = await page(B);
const afterRefusedA = await page(A);
check("refused deliveries busted nothing", afterRefused.calls.length === 0 && afterRefusedA.calls.length === 0);

/** 3. A valid catalog bust: only that shop's catalog is re-read; a replay is not re-applied. */
const bustBody = good([`t:${A}:catalog`]);
const bustSig = sign(bustBody);
check(`valid delivery for t:${A}:catalog → 204`, (await deliver(bustBody, bustSig)) === 204);
const bustedA = await page(A);
const bustedB = await page(B);
report.steps.bust = { [A]: { ms: bustedA.ms, calls: bustedA.calls }, [B]: { ms: bustedB.ms, calls: bustedB.calls } };
const productCalls = bustedA.calls.filter((url) => url.startsWith("/api/v1/products"));
const untouched = bustedA.calls.filter((url) => /\/api\/v1\/(categories|currency|brands|storefront\/design)/.test(url));
check(`${A} re-reads its catalog after the bust`, productCalls.length > 0, bustedA.calls.join(" "));
check(`${A}'s categories, currency, brands and design stay cached`, untouched.length === 0, untouched.join(" "));
check(`${B} is untouched by ${A}'s bust`, bustedB.calls.length === 0, bustedB.calls.join(" "));
const again = await page(A);
check(`${A} is warm again right after`, again.calls.length === 0);
const replay = await fetch(`${BASE}/internal/revalidate`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-calibra-signature": bustSig },
    body: bustBody,
});
const replayed = await page(A);
check("a replayed delivery is answered 200 and not re-applied", replay.status === 200 && replayed.calls.length === 0);

const rootBody = good([`t:${A}`]);
check(`t:${A} (the whole shop) → 204`, (await deliver(rootBody, sign(rootBody))) === 204);
const purged = await page(A);
check(
    `purging t:${A} re-reads every public read of ${A}`,
    purged.calls.some((u) => u.startsWith("/api/v1/categories")),
);

/** 4. A stray Draft Mode cookie without an editor cookie is dropped and cleared. */
const nextDir = args["next-dir"];
if (nextDir) {
    const manifest = JSON.parse(readFileSync(path.join(nextDir, "prerender-manifest.json"), "utf8"));
    const bypass = manifest.preview?.previewModeId;
    const stray = await page(A, "/", `__prerender_bypass=${bypass}`);
    check(
        "a stray Draft Mode cookie is ignored (cached render)",
        stray.status === 200 && stray.calls.length === 0,
        `${stray.calls.length} calls`,
    );
    check(
        "and cleared in the browser",
        stray.setCookie.some(
            (c) =>
                c.startsWith("__prerender_bypass=;") ||
                /__prerender_bypass=[^;]*;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/i.test(c),
        ),
    );
    const withEditor = await page(A, "/", `__prerender_bypass=${bypass}; calibra_editor=ces_probe`);
    const withEditor2 = await page(A, "/", `__prerender_bypass=${bypass}; calibra_editor=ces_probe`);
    check(
        "next to a made-up editor cookie (no signed scope), Draft Mode does NOT bypass the cache",
        withEditor.calls.length === 0 && withEditor2.calls.length === 0,
        `${withEditor.calls.length} / ${withEditor2.calls.length} calls`,
    );
    const shopperAfter = await page(A);
    check("editor renders wrote nothing: the shopper is still served the cache", shopperAfter.calls.length === 0);
}

/** 5. A real editor handoff sets Draft Mode (needs admin credentials). */
if (args.api && args["admin-email"] && args["admin-password"] && args["admin-origin"]) {
    const login = await fetch(`${args.api}/api/v1/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", "x-calibra-tenant": A },
        body: JSON.stringify({ email: args["admin-email"], password: args["admin-password"] }),
    });
    const token = login.ok ? ((await login.json()).token?.value ?? null) : null;
    if (!token) {
        check("admin login for the editor handoff", false, `status ${login.status}`);
    } else {
        const handoff = await fetch(`${args.api}/api/v1/admin/composer/handoff`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                accept: "application/json",
                authorization: `Bearer ${token}`,
                "x-calibra-tenant": A,
            },
            body: JSON.stringify({ page: "home" }),
        });
        const startUrl = handoff.ok ? (await handoff.json()).data.start_url : null;
        const t = startUrl ? new URL(startUrl).searchParams.get("t") : null;
        check("editor handoff minted", Boolean(t), `status ${handoff.status}`);
        if (t) {
            const start = await send(`${BASE}/__editor/start`, {
                method: "POST",
                headers: {
                    host: `${A}.${ROOT}`,
                    origin: args["admin-origin"],
                    "content-type": "application/x-www-form-urlencoded",
                },
                body: new URLSearchParams({ t, locale: "en" }).toString(),
            });
            const cookies = start.setCookie;
            const draft = cookies.find((c) => c.startsWith("__prerender_bypass="));
            const editor = cookies.find((c) => /^(?:__Host-)?calibra_editor=ces_/.test(c));
            const scope = cookies.find((c) => c.startsWith("calibra_editor_scope="));
            check(
                "/__editor/start turns Draft Mode on next to the editor cookie",
                start.status === 200 && Boolean(draft) && Boolean(editor) && Boolean(scope),
                `status ${start.status}`,
            );
            if (draft && editor && scope) {
                const jar = [draft, editor, scope].map((c) => c.split(";")[0]).join("; ");
                const frame1 = await page(A, "/?_cmp=frame", jar);
                const frame2 = await page(A, "/?_cmp=frame", jar);
                check(
                    "the canvas frame bypasses the cache on every render",
                    frame1.calls.length > 0 && frame2.calls.length > 0,
                    `${frame1.calls.length} / ${frame2.calls.length} calls`,
                );
                check(
                    "the frame render is private + no-store",
                    frame1.status === 200 &&
                        /private/.test(frame1.headers["cache-control"] ?? "") &&
                        /no-store/.test(frame1.headers["cache-control"] ?? ""),
                    frame1.headers["cache-control"],
                );
                /** The client message catalog travels in the RSC payload, where its keys are escaped (`\"composer\"`). */
                const hasComposerCopy = (body) => body.includes('\\"composer\\"') || body.includes('"composer":{');
                check(
                    "the frame renders in edit mode (section markers, the Composer copy)",
                    frame1.body.includes("data-cmp-id") && hasComposerCopy(frame1.body),
                );
                const shopper = await page(A);
                check("shoppers keep their cached entry after editor renders", shopper.calls.length === 0);
                check(
                    "the shopper render carries no edit markers and no Composer copy",
                    !shopper.body.includes("data-cmp-id") && !hasComposerCopy(shopper.body),
                );
            }
        }
    }
}

report.results = results;
if (OUT) {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, "cache-probe.json"), JSON.stringify(report, null, 2));
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
