#!/usr/bin/env node
/**
 * Integration probe for the blog (blog spec §7, §10 "Probes"). Run it against a production build
 * (`next build` + `next start`) on a shop with at least one LIVE post:
 *
 *   node apps/web/scripts/posts-probe.mjs --base http://localhost:3000 --root shops.localhost --shop aurora \
 *     --slug <live post slug> --id <its id> [--old <an old slug of it>] [--en] [--preview-url <a minted preview link>] \
 *     [--draft-marker <text only its draft holds>]
 *
 * It asserts the REAL HTTP statuses and headers (no client-side redirect, no soft 404):
 * 1. `/blog` → 200 HTML with the `CollectionPage` JSON-LD and the post's link; `/blog/page/1` → 301
 *    to `/blog`; a page past the end → 404;
 * 2. the post's slug → 200 (and `/en/…` with `--en`), the URL unchanged, `BlogPosting` JSON-LD, a
 *    self canonical and the RSS alternate; an old slug and `/blog/{id}` → 301 to the slug; an
 *    unknown slug, a reserved segment and a Persian-digit id → 404;
 * 3. `/blog/feed.xml` → 200 `application/rss+xml` listing the post; `/sitemap.xml` lists `/blog`
 *    and the post;
 * 4. `/blog/_preview/{id}` without a token → `private, no-store`, `X-Robots-Tag: noindex` and no
 *    draft; with `--preview-url` the draft (its marker) renders under the same headers;
 * 5. no response carries a `<script>` that was not escaped inside JSON-LD (`</script` in a title).
 *
 * Exit code 1 on any failed check. A dev script, not CI.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const args = Object.fromEntries(
    process.argv.slice(2).reduce((pairs, arg, index, all) => {
        if (arg.startsWith("--")) pairs.push([arg.slice(2), all[index + 1]?.startsWith("--") ? "1" : (all[index + 1] ?? "1")]);
        return pairs;
    }, []),
);
const BASE = args.base ?? "http://localhost:3000";
const ROOT = args.root ?? "shops.localhost";
const SHOP = args.shop ?? "aurora";
const SLUG = args.slug;
const ID = Number(args.id);
if (!SLUG || !ID) {
    console.error("--slug and --id are required");
    process.exit(2);
}
const HOST = args.host ?? `${SHOP}.${ROOT}`;

const results = [];
function check(name, ok, detail = "") {
    results.push({ name, ok });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** An HTTP request that keeps the `Host` header and never follows redirects. */
function send(url, headers = {}) {
    const target = new URL(url);
    const request = target.protocol === "https:" ? httpsRequest : httpRequest;
    return new Promise((resolve, reject) => {
        const req = request(target, { method: "GET", headers, rejectUnauthorized: false }, (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
                resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }),
            );
        });
        req.on("error", reject);
        req.end();
    });
}

const get = (pathname) => send(`${BASE}${pathname}`, { host: HOST });
const enc = (slug) => encodeURIComponent(slug);
const postPath = `/blog/${enc(SLUG)}`;
const jsonLdTypes = (html) =>
    [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => {
        try {
            return [JSON.parse(m[1])["@type"]];
        } catch {
            return ["<invalid>"];
        }
    });

/** 1. The index. */
const index = await get("/blog");
check("/blog answers 200", index.status === 200, `status ${index.status}`);
check(
    "…with CollectionPage + BreadcrumbList JSON-LD",
    ["CollectionPage", "BreadcrumbList"].every((t) => jsonLdTypes(index.body).includes(t)),
);
check("…linking the post", index.body.includes(`href="${postPath}"`) || index.body.includes(`/blog/${SLUG}"`));
const pageOne = await get("/blog/page/1");
check(
    "/blog/page/1 answers 301 to /blog",
    pageOne.status === 301 && (pageOne.headers.location ?? "").endsWith("/blog"),
    `${pageOne.status} → ${pageOne.headers.location}`,
);
const pastEnd = await get("/blog/page/9999");
check("a page past the end answers 404", pastEnd.status === 404, `status ${pastEnd.status}`);

/** 2. The post. */
const post = await get(postPath);
check("the post's slug answers 200", post.status === 200, `status ${post.status}`);
check("…without a redirect header", post.headers.location === undefined);
check("…with BlogPosting JSON-LD", jsonLdTypes(post.body).includes("BlogPosting"));
check("…with a self canonical", /<link rel="canonical" href="[^"]*\/blog\/[^"]+"/.test(post.body));
check("…and the RSS alternate", post.body.includes('type="application/rss+xml"'));
check("…and no raw </script inside JSON-LD", !/ld\+json">[^<]*<\/script[^>]*>[^<]*"/.test(post.body));
if (args.en) {
    const en = await get(`/en${postPath}`);
    check("the post in English answers 200", en.status === 200, `status ${en.status}`);
}
if (args.old) {
    const old = await get(`/blog/${enc(args.old)}?utm=x`);
    check(
        "an old slug answers 301 to the current slug",
        old.status === 301 && (old.headers.location ?? "").endsWith(postPath),
        `${old.status} → ${old.headers.location}`,
    );
}
const byId = await get(`/blog/${ID}`);
check(
    "/blog/{id} answers 301 to the slug",
    byId.status === 301 && (byId.headers.location ?? "").endsWith(postPath),
    `${byId.status} → ${byId.headers.location}`,
);
for (const bad of [
    `/blog/no-such-post-${Date.now()}`,
    "/blog/category",
    "/blog/tag",
    `/blog/${String(ID).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)])}`,
    `/blog/${enc(SLUG)}/x`,
]) {
    const res = await get(bad);
    check(`${decodeURIComponent(bad)} answers 404`, res.status === 404, `status ${res.status}`);
}

/** 3. Feed and sitemap. */
const feed = await get("/blog/feed.xml");
check("/blog/feed.xml answers 200", feed.status === 200, `status ${feed.status}`);
check(
    "…as application/rss+xml",
    (feed.headers["content-type"] ?? "").startsWith("application/rss+xml"),
    feed.headers["content-type"],
);
check("…listing the post", feed.body.includes(`/blog/${enc(SLUG)}</link>`) || feed.body.includes(`/blog/${SLUG}</link>`));
const sitemap = await get("/sitemap.xml");
check("/sitemap.xml answers 200", sitemap.status === 200, `status ${sitemap.status}`);
check("…listing /blog and the post", sitemap.body.includes("/blog</loc>") && sitemap.body.includes(`/blog/${enc(SLUG)}</loc>`));

/** 4. The draft preview. */
const noToken = await get(`/blog/_preview/${ID}`);
check(
    "a preview without a token is private, no-store",
    /no-store/.test(noToken.headers["cache-control"] ?? ""),
    noToken.headers["cache-control"],
);
check("…and noindex", /noindex/.test(noToken.headers["x-robots-tag"] ?? ""), noToken.headers["x-robots-tag"]);
if (args["draft-marker"]) check("…and shows no draft", !noToken.body.includes(args["draft-marker"]));
if (args["preview-url"]) {
    const url = new URL(args["preview-url"]);
    const preview = await get(`${url.pathname}${url.search}`);
    check("a minted preview link answers 200", preview.status === 200, `status ${preview.status}`);
    check("…private, no-store", /no-store/.test(preview.headers["cache-control"] ?? ""));
    if (args["draft-marker"]) check("…showing the draft", preview.body.includes(args["draft-marker"]));
}

const failed = results.filter((result) => !result.ok).length;
console.log(`\n${results.length - failed} / ${results.length} passed`);
process.exit(failed > 0 ? 1 : 0);
