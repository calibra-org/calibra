import limiter from "@adonisjs/limiter/services/main";

import { recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import { maybeTenantId } from "#services/tenant_context";

/**
 * Named limiters applied to routes via `.use(throttle)`. Each one returns an `HttpLimiter`
 * the router can mount; the store comes from `LIMITER_STORE` (redis in dev/prod, memory in
 * tests).
 *
 * Counters are bucketed per logical action so a payment retry doesn't burn the login budget;
 * `key()` decides the *subject* (IP, email, customer id, admin id, …). When more than one
 * dimension matters (login should rate-limit per-IP **and** per-email so a botnet sweeping
 * one email gets blocked), compose with `.allowRequests().every().limit().key()` and route
 * the request through both with a single composite call.
 *
 * Every limiter also calls `.limitExceeded()` so the `calibra_rate_limit_throttled_total`
 * counter ticks before the framework throws — the alerts panel needs the rate to spot
 * brute-force sweeps and runaway scripts.
 */

/** 5/min per IP. Tight because brute-force enumeration is the canonical attack on these. */
export const authLimiter = limiter.define("auth", (ctx) => {
    return limiter
        .allowRequests(5)
        .every("1 minute")
        .usingKey(`ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("auth"));
});

/**
 * Login is the only endpoint where per-email **and** per-IP matter: a single attacker
 * trying lots of emails from one IP is the IP rule's job; a slow distributed sweep against
 * one account is the email rule's job. The route composes both — see `auth_login_routes.ts`.
 */
export const loginEmailLimiter = limiter.define("login_email", (ctx) => {
    const email = String(ctx.request.input("email", "")).toLowerCase();
    return limiter
        .allowRequests(5)
        .every("1 minute")
        .usingKey(`email:${email}`)
        .limitExceeded(() => recordRateLimitThrottled("login_email"));
});

/** 30/min per customer for payment submission + verification. */
export const paymentLimiter = limiter.define("payments", (ctx) => {
    const userId = ctx.auth.user?.id ?? "anon";
    return limiter
        .allowRequests(30)
        .every("1 minute")
        .usingKey(`user:${userId}`)
        .limitExceeded(() => recordRateLimitThrottled("payments"));
});

/**
 * 60/min per IP on inbound PSP callbacks. We can't pin the limiter to the user (callbacks
 * are unauthenticated), but the IP rule still cuts off a misconfigured retry storm before
 * it amplifies into the queue.
 */
export const webhookLimiter = limiter.define("webhooks", (ctx) => {
    return limiter
        .allowRequests(60)
        .every("1 minute")
        .usingKey(`ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("webhooks"));
});

/** 120/min per admin user on admin mutation routes. Lets one operator do bulk updates without rugpulling them, but a runaway script gets capped. */
export const adminWriteLimiter = limiter.define("admin_writes", (ctx) => {
    const userId = ctx.auth.user?.id ?? ctx.request.ip();
    return limiter
        .allowRequests(120)
        .every("1 minute")
        .usingKey(`admin:${userId}`)
        .limitExceeded(() => recordRateLimitThrottled("admin_writes"));
});

/**
 * Admin "send test SMS": 5 per 10 minutes per shop. Each call spends real provider credit and texts
 * a typed number, so it is capped per tenant (not per operator) to stop it becoming a free SMS cannon.
 */
export const smsTestLimiter = limiter.define("sms_test", (ctx) => {
    const tenantId = maybeTenantId() ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(5)
        .every("10 minutes")
        .usingKey(`sms_test:tenant:${tenantId}`)
        .limitExceeded(() => recordRateLimitThrottled("sms_test"));
});

/**
 * Shopper product-alert subscriptions ("tell me when it's back / cheaper"): 20 per 10 minutes per
 * IP per shop. The endpoint accepts guests (email only), so it must not become a way to sign an
 * arbitrary inbox up for a stream of shop mail.
 */
export const productAlertLimiter = limiter.define("product_alerts", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    return limiter
        .allowRequests(20)
        .every("10 minutes")
        .usingKey(`product_alerts:tenant:${tenantId}:ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("product_alerts"));
});

/**
 * Review "helpful / not helpful" votes: 60 per minute per signed-in shopper per shop. Generous for a
 * shopper tapping through a long review list (the storefront also collapses rapid taps on one card
 * into one request), tight enough that a script cannot churn the counters.
 */
export const reviewVoteLimiter = limiter.define("review_votes", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const subject = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(60)
        .every("1 minute")
        .usingKey(`review_votes:tenant:${tenantId}:user:${subject}`)
        .limitExceeded(() => recordRateLimitThrottled("review_votes"));
});
