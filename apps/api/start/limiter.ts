import type { HttpContext } from "@adonisjs/core/http";
import limiter from "@adonisjs/limiter/services/main";
import { createHash } from "node:crypto";

import { recordRateLimitThrottled } from "#services/metrics/domain_metrics";
import { ipBucket } from "#services/net/ip_bucket";
import { maybeTenantId } from "#services/tenant_context";
import env from "#start/env";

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
 * Every limiter also calls `.limitExceeded()` so the `raayti_rate_limit_throttled_total`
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

/**
 * 120/min per admin user on admin mutation routes. Lets one operator do bulk updates without rugpulling them, but a runaway script gets capped.
 * Grant requests (MCP, `ctx.mcp`) are exempt: they count against `mcp_grant_writes` instead, so an AI
 * loop cannot exhaust the member's own dashboard budget (`docs/mcp.md` §4.9.4 step 5).
 */
export const adminWriteLimiter = limiter.define("admin_writes", (ctx) => {
    if (ctx.mcp) return limiter.noLimit();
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

/** Personal-recommendation requests per visitor a minute (one per page view is the norm). */
export const RECS_PERSONAL_PER_VISITOR = 30;
/** ... and per shop a minute for requests that carry no visitor id (the budget they share). */
export const RECS_PERSONAL_ANONYMOUS = 120;

/**
 * `POST /storefront/recs/personal`: unauthenticated and compute-heavy (history reads, neighbour lists,
 * a pool of up to 500 items), so it is budgeted per shop and visitor (the signed visitor id the
 * storefront forwards; requests without one share one budget per shop). The storefront also limits per
 * client address before it signs anything; this is the API's own backstop.
 */
export const recsPersonalLimiter = limiter.define("recs_personal", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const visitor = ctx.request.input("visitor_id");
    const subject = typeof visitor === "string" && visitor.length > 0 ? `visitor:${visitor}` : "anonymous";
    return limiter
        .allowRequests(subject === "anonymous" ? RECS_PERSONAL_ANONYMOUS : RECS_PERSONAL_PER_VISITOR)
        .every("1 minute")
        .usingKey(`recs_personal:tenant:${tenantId}:${subject}`)
        .limitExceeded(() => recordRateLimitThrottled("recs_personal"));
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

/**
 * Blog comment writes (post, reply, edit, delete) per shopper: 6 a minute keeps a person typing
 * replies comfortably under it while a script posting in a loop stops at once. Votes get their
 * own, looser budget (`post_comment_votes`, 60 a minute) like review votes.
 */
export const postCommentLimiter = limiter.define("post_comments", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const subject = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(6)
        .every("1 minute")
        .usingKey(`post_comments:tenant:${tenantId}:user:${subject}`)
        .limitExceeded(() => recordRateLimitThrottled("post_comments"));
});

export const postCommentVoteLimiter = limiter.define("post_comment_votes", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const subject = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(60)
        .every("1 minute")
        .usingKey(`post_comment_votes:tenant:${tenantId}:user:${subject}`)
        .limitExceeded(() => recordRateLimitThrottled("post_comment_votes"));
});

/**
 * Composer (storefront customizer) budgets. The handoff mint is per admin (10/min), the exchange
 * per IP (10/min: a token is useless after 60 seconds and one use, this only caps guessing noise),
 * editor writes per session (120/min — autosave is debounced, so a person never gets near it),
 * publish / restore per session (10/min) and the lock heartbeat per tab (6/min; the editor beats
 * every 20 seconds).
 */
export const composerHandoffLimiter = limiter.define("composer_handoff", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    return limiter
        .allowRequests(10)
        .every("1 minute")
        .usingKey(`composer_handoff:tenant:${tenantId}:user:${ctx.auth.user?.id ?? ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("composer_handoff"));
});

export const composerExchangeLimiter = limiter.define("composer_exchange", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("1 minute")
        .usingKey(`composer_exchange:ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("composer_exchange"));
});

/**
 * The signup handoff exchange (`POST /api/v1/staff/auth/handoff/exchange`): 10 a minute per IP. The code is
 * single use, lives 120 seconds and is 32 random bytes, so this only caps guessing noise.
 */
export const signupHandoffLimiter = limiter.define("signup_handoff", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("1 minute")
        .usingKey(`signup_handoff:ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("signup_handoff"));
});

/**
 * Staff account budgets (`docs/multi-workspace.md` §5.1). Keys are global (no tenant): a staff login
 * has no shop. Login is 5 a minute per IP and 5 a minute per email (the route mounts both, so a sweep
 * of one account from many addresses and of many accounts from one address are both cut off); the
 * phone-code routes 10 per 10 minutes per IP (the per-phone budget lives in `AccountOtpService`);
 * contact changes 5 an hour per account (each destination is also capped by `AccountOtpService`).
 */
export const staffLoginIpLimiter = limiter.define("staff_login_ip", (ctx) => {
    return limiter
        .allowRequests(5)
        .every("1 minute")
        .usingKey(`staff_login:ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("staff_login_ip"));
});

export const staffLoginEmailLimiter = limiter.define("staff_login_email", (ctx) => {
    const email = String(ctx.request.input("email", "")).trim().toLowerCase();
    return limiter
        .allowRequests(5)
        .every("1 minute")
        .usingKey(`staff_login:email:${email}`)
        .limitExceeded(() => recordRateLimitThrottled("staff_login_email"));
});

export const staffOtpLimiter = limiter.define("staff_otp", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("10 minutes")
        .usingKey(`staff_otp:ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("staff_otp"));
});

export const contactChangeLimiter = limiter.define("contact_change", (ctx) => {
    return limiter
        .allowRequests(5)
        .every("1 hour")
        .usingKey(`contact_change:account:${String(ctx.account?.id ?? ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("contact_change"));
});

/**
 * The confirm step of an email or phone change: 20 an hour per account. Kept apart from
 * {@link contactChangeLimiter} so a mistyped code never spends the budget for sending one; each code
 * still allows only 5 guesses (`AccountOtpService`).
 */
export const contactConfirmLimiter = limiter.define("contact_confirm", (ctx) => {
    return limiter
        .allowRequests(20)
        .every("1 hour")
        .usingKey(`contact_confirm:account:${String(ctx.account?.id ?? ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("contact_confirm"));
});

/**
 * Team and shop budgets (`docs/multi-workspace.md` §4.2, §3.9). `staff_reauth`: 5 re-auth requests a
 * minute per account, shared by the password or code proof and the code request (a wrong one is a
 * guess; the SMS code also has the account-code budgets). `invitation_create`: 20 invitations
 * an hour per shop, and `invitation_member`: 5 a minute per member (sent and re-sent; each one mails
 * a typed address). `invitation_token`: 10 a minute per IP on the public token routes (lookup,
 * accept, register-and-accept), so a 43-character token cannot be probed. `shop_create`: 3 new shops
 * an hour per account (the per-account cap is the real bound; this stops a script from racing it).
 */
export const staffReauthLimiter = limiter.define("staff_reauth", (ctx) => {
    return limiter
        .allowRequests(5)
        .every("1 minute")
        .usingKey(`staff_reauth:account:${String(ctx.account?.id ?? ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("staff_reauth"));
});

export const invitationCreateLimiter = limiter.define("invitation_create", (ctx) => {
    const tenantId = maybeTenantId() ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(20)
        .every("1 hour")
        .usingKey(`invitation_create:tenant:${tenantId}`)
        .limitExceeded(() => recordRateLimitThrottled("invitation_create"));
});

export const invitationMemberLimiter = limiter.define("invitation_member", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const member = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(5)
        .every("1 minute")
        .usingKey(`invitation_member:tenant:${tenantId}:member:${String(member)}`)
        .limitExceeded(() => recordRateLimitThrottled("invitation_member"));
});

export const invitationTokenLimiter = limiter.define("invitation_token", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("1 minute")
        .usingKey(`invitation_token:ip:${ctx.request.ip()}`)
        .limitExceeded(() => recordRateLimitThrottled("invitation_token"));
});

export const shopCreateLimiter = limiter.define("shop_create", (ctx) => {
    return limiter
        .allowRequests(3)
        .every("1 hour")
        .usingKey(`shop_create:account:${String(ctx.account?.id ?? ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("shop_create"));
});

/** The editor session's id when the request carries a live one, else the IP. */
function composerSubject(ctx: { composer?: { session: { id: unknown } }; request: { ip(): string } }): string {
    return ctx.composer ? `session:${String(ctx.composer.session.id)}` : `ip:${ctx.request.ip()}`;
}

export const composerWriteLimiter = limiter.define("composer_writes", (ctx) => {
    return limiter
        .allowRequests(120)
        .every("1 minute")
        .usingKey(`composer_writes:${composerSubject(ctx)}`)
        .limitExceeded(() => recordRateLimitThrottled("composer_writes"));
});

export const composerPublishLimiter = limiter.define("composer_publish", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("1 minute")
        .usingKey(`composer_publish:${composerSubject(ctx)}`)
        .limitExceeded(() => recordRateLimitThrottled("composer_publish"));
});

/**
 * Lock heartbeats, keyed on the editor session only: the tab id is client-chosen, so keying on it
 * would let a caller rotate ids past the cap. 12/min covers a couple of tabs at one beat per 20 s.
 */
export const composerHeartbeatLimiter = limiter.define("composer_heartbeat", (ctx) => {
    return limiter
        .allowRequests(12)
        .every("1 minute")
        .usingKey(`composer_heartbeat:${composerSubject(ctx)}`)
        .limitExceeded(() => recordRateLimitThrottled("composer_heartbeat"));
});

/** Composer media uploads (up to 10 MB each): 30/min per editor session, apart from the write budget. */
export const composerMediaLimiter = limiter.define("composer_media", (ctx) => {
    return limiter
        .allowRequests(30)
        .every("1 minute")
        .usingKey(`composer_media:${composerSubject(ctx)}`)
        .limitExceeded(() => recordRateLimitThrottled("composer_media"));
});

/** The lead form's per-IP budget an hour when `LEAD_IP_PER_HOUR` is unset (PLAN §3.1). */
export const LEAD_IP_PER_HOUR_DEFAULT = 5;
/** Accepted submits a day per normalised phone; past it the receipt is still a 200, with no write. */
export const LEAD_PHONE_PER_DAY = 3;
/** Invalid-number (422) submits an hour per IP, apart from the real budget so typos never spend it. */
export const LEAD_INVALID_IP_PER_HOUR = 30;
/** Bot-dropped submits an hour per IP that are still stored as `spam` rows; past it they are discarded. */
export const LEAD_DROP_IP_PER_HOUR = 20;
/** Lead SMS (ops alert + auto-reply together) an hour across every lead when `LEAD_SMS_PER_HOUR` is unset. */
export const LEAD_SMS_PER_HOUR_DEFAULT = 30;

/**
 * The public lead form's buckets (`POST /api/v1/leads`). They are not route middleware: `LeadService`
 * consumes them after the number is normalised and the bot check ran, so only a real, valid submit
 * spends the per-IP budget, and a bot cannot burn a real person's phone budget.
 *
 * - `ip`: `LEAD_IP_PER_HOUR` (default 5) per client IP, a real 429 + `Retry-After`. Iranian carriers
 *   put many mobile users behind CGNAT, so raise it from env if `raayti_rate_limit_throttled{limiter="lead_ip"}`
 *   climbs during a campaign. The IP is the browser's because the marketing server forwards it as
 *   `X-Forwarded-For` (trusted through `TRUST_PROXY`).
 * - `invalidIp`: a looser cap on 422s so a script cannot hammer the validator for free.
 * - `dropIp`: caps how many bot-dropped submits become `spam` rows.
 * - `phone`: 3 a day per normalised number (`۰۹۱۲…`, `0912 …` and `+98912…` share one bucket), so a
 *   script cannot keep rewriting one lead's row; over it the person still gets the 200 receipt.
 */
export function leadBuckets() {
    return {
        ip: limiter.use({ requests: env.get("LEAD_IP_PER_HOUR") ?? LEAD_IP_PER_HOUR_DEFAULT, duration: "1 hour" }),
        invalidIp: limiter.use({ requests: LEAD_INVALID_IP_PER_HOUR, duration: "1 hour" }),
        dropIp: limiter.use({ requests: LEAD_DROP_IP_PER_HOUR, duration: "1 hour" }),
        phone: limiter.use({ requests: LEAD_PHONE_PER_DAY, duration: "1 day" }),
    };
}

/** The global brake on paid lead SMS (`LEAD_SMS_PER_HOUR`, default 30 an hour across all leads). */
export function leadSmsBucket() {
    return limiter.use({ requests: env.get("LEAD_SMS_PER_HOUR") ?? LEAD_SMS_PER_HOUR_DEFAULT, duration: "1 hour" });
}

/**
 * Self-serve signup budgets (design 05 §3.5). Like the lead form's, they are consumed inside the
 * signup services and controllers rather than as route middleware, so a refusal carries the
 * signup's own `E_*` code and `retry_after` instead of the limiter's bare 429, and the order of
 * checks (mode gate, bot drop, phone format, then budgets) stays explicit.
 *
 * Per client IP (the browser's, forwarded by the marketing server; Iranian carriers put many mobile
 * users behind CGNAT, so these stay generous and the phone is the real gate):
 * - `signupSlugCheck`: 30 slug checks a minute (the form debounces at 300 ms).
 * - `signupOtpIp` / `signupOtpIpDay`: 10 codes an hour, 30 a day.
 * - `signupVerify`: 20 verify attempts per 10 minutes (each code also dies after 5 guesses).
 * - `signupCreate` / `signupCreateDay`: 5 shops an hour, 10 a day.
 *
 * Per normalised phone: one code a minute, 3 per 10 minutes, 6 a day; 10 wrong codes in 15 minutes
 * lock the phone (request and verify) for 15 minutes. Platform-wide: `SIGNUP_SMS_HOURLY_CAP`
 * (default 300) signup SMS an hour, after which the breaker stays open for 30 minutes.
 */
export const SIGNUP_LIMITS = {
    slugCheckPerMinute: 30,
    otpIpPerHour: 10,
    otpIpPerDay: 30,
    verifyIpPer10Minutes: 20,
    createIpPerHour: 5,
    createIpPerDay: 10,
    otpPhonePerMinute: 1,
    otpPhonePer10Minutes: 3,
    otpPhonePerDay: 6,
    failuresBeforeLock: 10,
    failureWindow: "15 minutes",
    lock: "15 minutes",
    breakerOpenFor: "30 minutes",
} as const;

export function signupBuckets() {
    return {
        signupSlugCheck: limiter.use({ requests: SIGNUP_LIMITS.slugCheckPerMinute, duration: "1 minute" }),
        signupOtpIp: limiter.use({ requests: SIGNUP_LIMITS.otpIpPerHour, duration: "1 hour" }),
        signupOtpIpDay: limiter.use({ requests: SIGNUP_LIMITS.otpIpPerDay, duration: "1 day" }),
        signupVerify: limiter.use({ requests: SIGNUP_LIMITS.verifyIpPer10Minutes, duration: "10 minutes" }),
        signupCreate: limiter.use({ requests: SIGNUP_LIMITS.createIpPerHour, duration: "1 hour" }),
        signupCreateDay: limiter.use({ requests: SIGNUP_LIMITS.createIpPerDay, duration: "1 day" }),
        otpPhoneMinute: limiter.use({ requests: SIGNUP_LIMITS.otpPhonePerMinute, duration: "1 minute" }),
        otpPhone10Minutes: limiter.use({ requests: SIGNUP_LIMITS.otpPhonePer10Minutes, duration: "10 minutes" }),
        otpPhoneDay: limiter.use({ requests: SIGNUP_LIMITS.otpPhonePerDay, duration: "1 day" }),
        failures: limiter.use({
            requests: SIGNUP_LIMITS.failuresBeforeLock,
            duration: SIGNUP_LIMITS.failureWindow,
            blockDuration: SIGNUP_LIMITS.lock,
        }),
    };
}

/** The platform-wide signup SMS breaker: `cap` sends an hour, then blocked for 30 minutes. */
export function signupSmsBreaker(cap: number) {
    return limiter.use({ requests: cap, duration: "1 hour", blockDuration: SIGNUP_LIMITS.breakerOpenFor });
}

/**
 * MCP and OAuth budgets (`docs/mcp.md` §7.5); every IP-keyed one keys IPv6 on its /64 (`ipBucket`).
 *
 * Grant requests are budgeted inside `enforceMcpPolicy` (once per request, keyed on the grant id,
 * never the IP) through {@link mcpGrantBuckets}; the OAuth endpoints and media URL import mount the
 * route limiters below.
 */
export const MCP_LIMITS = {
    /** API requests per grant a minute (`mcp_grant`). */
    grantPerMinute: 180,
    /** Writes per grant a minute (`mcp_grant_writes`); replaces `admin_writes` for grant requests. */
    grantWritesPerMinute: 30,
    /** Report and insight calls per grant a minute (`mcp_reports`). */
    reportsPerMinute: 20,
    /** API requests per shop a minute across every grant (`mcp_shop`). */
    shopPerMinute: 600,
    /** `GET /oauth/authorize` per IP (/64) a minute. */
    authorizePerMinute: 30,
    /** Unconsumed authorization requests per IP (/64), and in total (checked by the controller). */
    openRequestsPerIp: 20,
    openRequestsGlobal: 5000,
    /** `POST /oauth/token` per IP (/64) and per `client_id` a minute. */
    tokenPerIpPerMinute: 60,
    tokenPerClientPerMinute: 30,
    /** `POST /oauth/register` per IP (/64) and in total an hour. */
    registerPerIpPerHour: 10,
    registerGlobalPerHour: 200,
    /** Concurrent CIMD fetches per process (checked by the fetcher). */
    cimdConcurrent: 8,
    /** `POST /admin/media/import` per shop an hour. */
    mediaImportPerHour: 30,
} as const;

/**
 * The per-grant and per-shop buckets of a grant request. Keys: `grant:<id>` for the first three,
 * `tenant:<id>` for `shop`. Consumed by `enforceMcpPolicy`; a refusal is a 429 with `Retry-After`.
 */
export function mcpGrantBuckets() {
    return {
        grant: limiter.use({ requests: MCP_LIMITS.grantPerMinute, duration: "1 minute" }),
        grantWrites: limiter.use({ requests: MCP_LIMITS.grantWritesPerMinute, duration: "1 minute" }),
        reports: limiter.use({ requests: MCP_LIMITS.reportsPerMinute, duration: "1 minute" }),
        shop: limiter.use({ requests: MCP_LIMITS.shopPerMinute, duration: "1 minute" }),
    };
}

/** `GET /api/v1/oauth/authorize`: 30/min per IP (/64). */
export const oauthAuthorizeLimiter = limiter.define("oauth_authorize", (ctx) => {
    return limiter
        .allowRequests(MCP_LIMITS.authorizePerMinute)
        .every("1 minute")
        .usingKey(`oauth_authorize:ip:${ipBucket(ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("oauth_authorize"));
});

/** `POST /api/v1/oauth/token`: 60/min per IP (/64). */
export const oauthTokenIpLimiter = limiter.define("oauth_token_ip", (ctx) => {
    return limiter
        .allowRequests(MCP_LIMITS.tokenPerIpPerMinute)
        .every("1 minute")
        .usingKey(`oauth_token:ip:${ipBucket(ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("oauth_token_ip"));
});

/**
 * `POST /api/v1/oauth/token`: 30/min per `client_id` (form or JSON body) **and** IP (/64). A CIMD
 * client id is one URL shared by every user of that app across the platform, and the caller is not
 * authenticated yet, so a bucket keyed on the client id alone would let one anonymous caller (or plain
 * traffic) lock every user of the app out of code exchange and refresh.
 */
export const oauthTokenClientLimiter = limiter.define("oauth_token_client", (ctx) => {
    const clientId = String(ctx.request.input("client_id", "")).slice(0, 512);
    return limiter
        .allowRequests(MCP_LIMITS.tokenPerClientPerMinute)
        .every("1 minute")
        .usingKey(`oauth_token:client:${clientId}:ip:${ipBucket(ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("oauth_token_client"));
});

/** `POST /api/v1/oauth/register`: 10/h per IP (/64). */
export const oauthRegisterIpLimiter = limiter.define("oauth_register_ip", (ctx) => {
    return limiter
        .allowRequests(MCP_LIMITS.registerPerIpPerHour)
        .every("1 hour")
        .usingKey(`oauth_register:ip:${ipBucket(ctx.request.ip())}`)
        .limitExceeded(() => recordRateLimitThrottled("oauth_register_ip"));
});

/** `POST /api/v1/oauth/register`: 200/h across every caller. */
export const oauthRegisterGlobalLimiter = limiter.define("oauth_register_global", () => {
    return limiter
        .allowRequests(MCP_LIMITS.registerGlobalPerHour)
        .every("1 hour")
        .usingKey("oauth_register:global")
        .limitExceeded(() => recordRateLimitThrottled("oauth_register_global"));
});

/** `POST /api/v1/admin/media/import`: 30/h per shop. */
export const mediaImportLimiter = limiter.define("media_import", (ctx) => {
    const tenantId = maybeTenantId() ?? `ip:${ipBucket(ctx.request.ip())}`;
    return limiter
        .allowRequests(MCP_LIMITS.mediaImportPerHour)
        .every("1 hour")
        .usingKey(`media_import:tenant:${tenantId}`)
        .limitExceeded(() => recordRateLimitThrottled("media_import"));
});

/**
 * Raayti Support (`docs/support.md` §5): a burst guard on opening tickets per member (the daily
 * budgets, 10 per member and 30 per shop, are counted in the database and answer 429
 * `E_TICKET_LIMIT` with a pointer to the open tickets), on replies and typing per member, and on
 * attachment uploads per member.
 */
export const supportTicketCreateLimiter = limiter.define("support_ticket_create", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const member = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(10)
        .every("10 minutes")
        .usingKey(`support_ticket_create:tenant:${tenantId}:member:${String(member)}`)
        .limitExceeded(() => recordRateLimitThrottled("support_ticket_create"));
});

export const supportMessageLimiter = limiter.define("support_message", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const member = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(30)
        .every("1 minute")
        .usingKey(`support_message:tenant:${tenantId}:member:${String(member)}`)
        .limitExceeded(() => recordRateLimitThrottled("support_message"));
});

export const supportUploadLimiter = limiter.define("support_upload", (ctx) => {
    const tenantId = maybeTenantId() ?? "none";
    const member = ctx.auth.user?.id ?? `ip:${ctx.request.ip()}`;
    return limiter
        .allowRequests(40)
        .every("1 hour")
        .usingKey(`support_upload:tenant:${tenantId}:member:${String(member)}`)
        .limitExceeded(() => recordRateLimitThrottled("support_upload"));
});

/**
 * The public sales-invoice link (`docs/invoices.md` §5.2). Reads are keyed on the shopper's address
 * (the shop's web server forwards the edge's), where a guessed link costs double; writes on the link,
 * hashed, so a payable token never sits in the limiter store. Pay is capped on both.
 */
const SALES_INVOICE_READS = { requests: 60, duration: "1 minute" } as const;

function salesInvoiceIpKey(ctx: HttpContext): string {
    return `ip:${ipBucket(ctx.request.ip())}`;
}

function salesInvoiceLinkKey(ctx: HttpContext): string {
    return `link:${createHash("sha256")
        .update(String(ctx.params.token ?? ""))
        .digest("hex")}`;
}

/** 60/min per IP. */
export const salesInvoicePublicLimiter = limiter.define("sales_invoice_public", (ctx) => {
    return limiter
        .allowRequests(SALES_INVOICE_READS.requests)
        .every(SALES_INVOICE_READS.duration)
        .usingKey(salesInvoiceIpKey(ctx))
        .limitExceeded(() => recordRateLimitThrottled("sales_invoice_public"));
});

/** The second unit an unknown link costs, on the bucket of {@link salesInvoicePublicLimiter}. */
export async function chargeUnknownSalesInvoice(ctx: HttpContext): Promise<void> {
    await limiter.use({ ...SALES_INVOICE_READS }).attempt(`sales_invoice_public_${salesInvoiceIpKey(ctx)}`, () => undefined);
}

/** 30 per 10 minutes per link. */
export const salesInvoiceViewLimiter = limiter.define("sales_invoice_view", (ctx) => {
    return limiter
        .allowRequests(30)
        .every("10 minutes")
        .usingKey(salesInvoiceLinkKey(ctx))
        .limitExceeded(() => recordRateLimitThrottled("sales_invoice_view"));
});

/** 10 per 10 minutes per link. */
export const salesInvoiceAddressLimiter = limiter.define("sales_invoice_address", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("10 minutes")
        .usingKey(salesInvoiceLinkKey(ctx))
        .limitExceeded(() => recordRateLimitThrottled("sales_invoice_address"));
});

/** 10 per 10 minutes per link, and 20 per 10 minutes per IP across links. */
export const salesInvoicePayLimiter = limiter.define("sales_invoice_pay", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("10 minutes")
        .usingKey(salesInvoiceLinkKey(ctx))
        .limitExceeded(() => recordRateLimitThrottled("sales_invoice_pay"));
});
export const salesInvoicePayIpLimiter = limiter.define("sales_invoice_pay_ip", (ctx) => {
    return limiter
        .allowRequests(20)
        .every("10 minutes")
        .usingKey(salesInvoiceIpKey(ctx))
        .limitExceeded(() => recordRateLimitThrottled("sales_invoice_pay_ip"));
});

/**
 * Sales-invoice PDFs through the link: each one keeps headless Chromium busy for about a second, so 10
 * per 10 minutes per IP. The shop's hourly budget is consumed by the service, just
 * before a render (`#services/sales_invoices/pdf_limits`), so a guessed link cannot use it up.
 */
export const salesInvoicePdfIpLimiter = limiter.define("sales_invoice_pdf_ip", (ctx) => {
    return limiter
        .allowRequests(10)
        .every("10 minutes")
        .usingKey(salesInvoiceIpKey(ctx))
        .limitExceeded(() => recordRateLimitThrottled("sales_invoice_pdf_ip"));
});

/**
 * The same from the dashboard, where opening the export sheet and switching the layout each render a
 * preview, and a shop's members often share one address: 80 per 10 minutes per IP.
 */
export const salesInvoicePdfDashboardLimiter = limiter.define("sales_invoice_pdf_dashboard_ip", (ctx) => {
    return limiter
        .allowRequests(80)
        .every("10 minutes")
        .usingKey(`dashboard:${salesInvoiceIpKey(ctx)}`)
        .limitExceeded(() => recordRateLimitThrottled("sales_invoice_pdf_dashboard_ip"));
});
