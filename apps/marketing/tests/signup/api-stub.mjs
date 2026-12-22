#!/usr/bin/env node
/**
 * A scripted stand-in for the API's signup endpoints (E2–E5, `apps/api/start/routes/signup.ts`),
 * for the signup e2e run (`playwright.signup.config.ts`). The marketing server's actions call it as
 * their `API_BASE_URL`; the browser never does. Each case is picked by what the visitor types, so a
 * test needs no setup call:
 *
 *   number 0912000000…  1 happy · 2 code rate-limited (15 min) · 3 signup paused · 4 SMS down
 *                       5 a 500 without a code · 6 owns a shop · 7 at the shop cap on create
 *                       8 owns three: «گل» enters, «کهنه» has a spent token, «دیر» an expired one
 *   code               11111 right · 33333 locked (15 min) · anything else wrong
 *   address            taken · shop (reserved) · busy (in progress) · used (verification used)
 *                      expired (verification expired) · badhandoff (a handoff on a foreign origin)
 *
 * `GET /__stub/creates` answers, per created address, how many `Idempotency-Key`s (shops) and E5
 * calls it took, so a test can prove a double submit made one shop, and what E5 was told (`body`:
 * the kind, the samples choice, the ref). `GET /__stub/sms` counts the codes sent and tried per
 * number. Node built-ins only.
 *
 *   node tests/signup/api-stub.mjs [port]       # default 3434; ADMIN_URL_TEMPLATE shapes handoff URLs
 */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.argv[2] ?? process.env.STUB_PORT ?? 3434);
const ADMIN = process.env.ADMIN_URL_TEMPLATE ?? "http://admin.localhost:3435/{slug}";
/** A shop's admin page (`<admin origin>/<slug>`), as the API's `adminShopUrl` builds it. */
const adminUrl = (slug) => ADMIN.replace("{slug}", slug);
/** The one admin origin: the signup handoff is root-level on it, the code binds the shop. */
const adminOrigin = new URL(adminUrl("x")).origin;

/** Idempotency-Key → { calls, slug }: a replay returns the same shop with a fresh handoff. */
const creates = new Map();
/** svt_ token → phone. */
const tokens = new Map();
/** phone → { sent, tried }: the codes texted and the codes checked. */
const codes = new Map();
const count = (phone, what) => {
    const entry = codes.get(phone) ?? { sent: 0, tried: 0 };
    entry[what] += 1;
    codes.set(phone, entry);
};
/** The shops a number owns before it signs up. */
const OWNED = {
    "09120000006": [{ slug: "gol", name: "گل‌فروشی گل" }],
    "09120000008": [
        { slug: "gol", name: "گل" },
        { slug: "kohne", name: "کهنه" },
        { slug: "dir", name: "دیر" },
    ],
};

const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
};
const refuse = (res, status, code, meta = {}) => {
    const headers = meta.retry_after ? { "retry-after": String(meta.retry_after) } : {};
    json(res, status, { errors: [{ code, message: code, ...meta }] }, headers);
};
const digits = (value) => String(value ?? "").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
const handoff = () => `${adminOrigin}/api/signup-handoff?code=sgh_${randomBytes(18).toString("base64url")}`;

async function body(req) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    try {
        return JSON.parse(raw || "{}");
    } catch {
        return {};
    }
}

function slugVerdict(slug) {
    const value = String(slug).trim().toLowerCase();
    if (value.length < 3) return { slug: value, available: false, reason: "too_short", suggestions: [] };
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)) return { slug: value, available: false, reason: "invalid", suggestions: [] };
    if (value === "shop") return { slug: value, available: false, reason: "reserved", suggestions: ["shop-1405", "my-shop"] };
    if (value === "taken")
        return { slug: value, available: false, reason: "taken", suggestions: ["taken-shop", "taken-store", "taken-2"] };
    return { slug: value, available: true, reason: null, suggestions: [] };
}

const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://stub");
    const path = url.pathname.replace(/\/+$/, "");

    if (path === "/__stub/creates") {
        const bySlug = {};
        for (const { slug, calls, body: told } of creates.values()) {
            bySlug[slug] ??= { keys: 0, calls: 0 };
            bySlug[slug].keys += 1;
            bySlug[slug].calls += calls;
            bySlug[slug].body = { shop_kind: told.shop_kind, with_samples: told.with_samples, ref: told.ref };
        }
        return json(res, 200, bySlug);
    }
    if (path === "/__stub/sms") return json(res, 200, Object.fromEntries(codes));
    if (path === "/__stub/reset") {
        creates.clear();
        tokens.clear();
        codes.clear();
        return json(res, 200, {});
    }

    if (req.method === "GET" && path === "/api/v1/signup/slug-check") {
        return json(res, 200, { data: slugVerdict(url.searchParams.get("slug") ?? "") });
    }

    if (req.method === "POST" && path === "/api/v1/signup/otp") {
        const { phone } = await body(req);
        const local = digits(phone).replace(/\D/g, "").replace(/^98/, "0");
        if (!/^09\d{9}$/.test(local)) return refuse(res, 422, "E_PHONE_INVALID", { field: "phone" });
        if (local === "09120000002") return refuse(res, 429, "E_SIGNUP_OTP_RATE_LIMITED", { retry_after: 900 });
        if (local === "09120000003") return refuse(res, 503, "E_SIGNUP_PAUSED");
        if (local === "09120000004") return refuse(res, 503, "E_SIGNUP_SMS_UNAVAILABLE");
        if (local === "09120000005") return json(res, 500, { message: "boom" });
        count(local, "sent");
        return json(res, 200, { data: { expires_in: 120, resend_in: 60 } });
    }

    if (req.method === "POST" && path === "/api/v1/signup/otp/verify") {
        const { phone, code } = await body(req);
        count(phone, "tried");
        if (code === "33333") return refuse(res, 429, "E_OTP_LOCKED", { retry_after: 900 });
        if (code !== "11111") return refuse(res, 422, "E_INVALID_OTP");
        const token = `svt_${randomBytes(24).toString("base64url")}`;
        tokens.set(token, phone);
        const shops = (OWNED[phone] ?? []).map((shop) => ({ ...shop, admin_url: adminUrl(shop.slug) }));
        return json(res, 200, {
            data: {
                verification_token: token,
                expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
                phone,
                existing_shops: shops,
            },
        });
    }

    if (req.method === "POST" && path === "/api/v1/signup/enter") {
        const { verification_token: token, shop } = await body(req);
        const phone = tokens.get(token);
        if (!phone || shop === "dir") return refuse(res, 410, "E_VERIFICATION_EXPIRED");
        if (shop === "kohne") return refuse(res, 409, "E_VERIFICATION_USED");
        await new Promise((resolve) => setTimeout(resolve, 400));
        tokens.delete(token);
        return json(res, 200, { data: { handoff_url: handoff() } });
    }

    if (req.method === "POST" && path === "/api/v1/signup") {
        const key = String(req.headers["idempotency-key"] ?? "");
        const payload = await body(req);
        const phone = tokens.get(payload.verification_token);
        if (!phone) return refuse(res, 410, "E_VERIFICATION_EXPIRED");
        const slug = String(payload.slug ?? "").toLowerCase();
        /** A slow create, so a double click lands while the first is still running. */
        await new Promise((resolve) => setTimeout(resolve, 600));

        const done = creates.get(key);
        if (done) {
            done.calls += 1;
            return json(res, 201, { data: { tenant: { slug: done.slug }, handoff_url: handoff(done.slug), replayed: true } });
        }
        if (phone === "09120000007") {
            return refuse(res, 403, "E_SIGNUP_SHOP_CAP", {
                limit: 2,
                existing_shops: [
                    { slug: "gol", name: "گل" },
                    { slug: "sabz", name: "سبز" },
                ],
            });
        }
        if (slug === "taken")
            return refuse(res, 409, "E_SLUG_TAKEN", { field: "slug", suggestions: ["taken-shop", "taken-store"] });
        if (slug === "shop") return refuse(res, 422, "E_SLUG_RESERVED", { field: "slug", suggestions: ["shop-1405"] });
        if (slug === "busy") return refuse(res, 409, "E_SIGNUP_IN_PROGRESS");
        if (slug === "expired") return refuse(res, 410, "E_VERIFICATION_EXPIRED");
        if (slug === "used") return refuse(res, 409, "E_VERIFICATION_USED", { existing_shops: [{ slug: "gol", name: "گل" }] });
        if (slug === "badhandoff") {
            return json(res, 201, {
                data: { tenant: { slug }, handoff_url: `https://evil.example/api/signup-handoff?code=sgh_${"x".repeat(24)}` },
            });
        }
        creates.set(key, { calls: 1, slug, body: payload });
        return json(res, 201, {
            data: {
                tenant: { id: 1, slug, name: payload.shop_name },
                handoff_url: handoff(slug),
                samples: payload.with_samples ? "ready" : "none",
                status: "pending_review",
                replayed: false,
            },
        });
    }

    json(res, 404, { errors: [{ code: "E_NOT_FOUND" }] });
});

server.listen(PORT, "127.0.0.1", () => console.log(`signup api stub on http://127.0.0.1:${PORT}`));

/**
 * The admin's stand-in on the template's port (`admin.localhost`, which Chromium resolves to
 * loopback): the handoff route and the login page answer a plain page, as the real admin would after
 * it signs the owner in. A redirect is followed by the browser's network stack, which
 * Playwright's `page.route` does not see, so a real listener is needed for the no-JS path.
 */
const adminPort = Number(new URL(adminOrigin).port || 80);
createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="fa" dir="rtl"><title>پنل</title><h1>پنل مدیریت</h1><p>${req.headers.host}</p></html>`);
}).listen(adminPort, "127.0.0.1");
