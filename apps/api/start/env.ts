/**
 * Validated environment for the API. Anything read elsewhere via `env.get(…)` must be declared here
 * — values that don't pass validation will block boot in every environment, including production.
 */

import { Env } from "@adonisjs/core/env";

export default await Env.create(new URL("../", import.meta.url), {
    NODE_ENV: Env.schema.enum(["development", "production", "test"] as const),
    PORT: Env.schema.number(),
    APP_KEY: Env.schema.string(),
    APP_NAME: Env.schema.string(),
    HOST: Env.schema.string({ format: "host" }),
    LOG_LEVEL: Env.schema.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]),
    /**
     * Per-request access log (`#middleware/access_log_middleware`). `ACCESS_LOG=false` silences the
     * info line; `API_ACCESS_LOG_FILE` additionally appends one ndjson line per request to that file
     * (`{ t, ms, url, method, route, status, tenant_id, cache, trx, request_id }`, the shape
     * `apps/web/scripts/perf-measure.mjs --api-log` reads). Both off-path knobs for local measuring.
     */
    ACCESS_LOG: Env.schema.boolean.optional(),
    API_ACCESS_LOG_FILE: Env.schema.string.optional(),

    /**
     * Postgres connection — matches the `docker-compose.yml` defaults out of the box.
     *
     * Multi-tenancy splits the runtime into two roles (see `config/database.ts`):
     *  - `DB_USER` / `DB_PASSWORD` is the **runtime app role** (`raayti_app`, NOBYPASSRLS). Every
     *    request rides this connection so Row-Level Security is always enforced.
     *  - `DB_ADMIN_USER` / `DB_ADMIN_PASSWORD` is the **admin role** (`raayti_admin`, BYPASSRLS)
     *    used by migrations, seeders, and the queue worker so they can read/write across tenants.
     *  - `DB_SUPERUSER_USER` / `DB_SUPERUSER_PASSWORD` is only consumed by `node ace
     *    db:bootstrap-roles` to CREATE the two roles (BYPASSRLS can only be granted by a superuser).
     *
     * The admin/superuser vars are optional so an un-migrated env still boots; when absent the admin
     * connection falls back to `DB_USER`. Real multi-tenant isolation requires the distinct roles —
     * the spin, `.env.example`, and `.env.test` set them explicitly.
     */
    DB_HOST: Env.schema.string({ format: "host" }),
    DB_PORT: Env.schema.number(),
    DB_USER: Env.schema.string(),
    DB_PASSWORD: Env.schema.string.optional(),
    DB_DATABASE: Env.schema.string(),
    DB_ADMIN_USER: Env.schema.string.optional(),
    DB_ADMIN_PASSWORD: Env.schema.string.optional(),
    DB_SUPERUSER_USER: Env.schema.string.optional(),
    DB_SUPERUSER_PASSWORD: Env.schema.string.optional(),
    /**
     * TEST-ONLY. When set (only in `.env.test`), every pooled connection seeds a session-level
     * `app.current_tenant` so the `tenant_id` column default fills for factory/seeder inserts that
     * run outside a request. Per-request work overrides it via `SET LOCAL`. NEVER set in production —
     * a session default there would collapse tenant isolation.
     */
    DB_DEFAULT_TENANT: Env.schema.number.optional(),

    /**
     * Outbound SMS (`#services/messaging/sms_registry`). Drivers:
     *  - `mock` — the dev/test default: the Kavenegar adapter pointed at the in-process mock gateway
     *    (`/__mock/sms/*`, dev inbox UI). Refused in production.
     *  - `log` — accepts and logs metadata only (never the body); the production default until a
     *    real gateway is configured.
     *  - `kavenegar` / `smsir` / `ghasedak` — real gateways over `fetch`.
     * `SMS_API_KEY` / `SMS_BASE_URL` configure the **platform** account; `SMS_FROM` is its sender-line
     * fallback when a shop has no `sms.from_number`; `SMS_TEMPLATE_OTP` is its fallback pre-approved
     * OTP template. A shop that connects its own provider account (admin → Settings → SMS) uses
     * its own key / line / template and none of these. `SMS_BASE_URL` defaults per driver
     * (Ghasedak: the gateway API `https://gateway.ghasedak.me/rest/api/v1/WebService`, not the
     * legacy v2). `SMS_LIVE_CHECK=true` unlocks `node ace sms:provider-check` (real HTTP, never CI).
     * `SMS_MOCK_BASE_URL` overrides where the mock driver reaches the gateway
     * (default `http://127.0.0.1:$PORT/__mock/sms/v1`); `SMS_MOCK_DLR_DELAY_MS` sets the mock's
     * delivery-report delay (default 1500ms in development, manual-only in tests).
     */
    SMS_DRIVER: Env.schema.enum.optional(["log", "mock", "kavenegar", "smsir", "ghasedak"] as const),
    SMS_FROM: Env.schema.string.optional(),
    SMS_API_KEY: Env.schema.string.optional(),
    SMS_BASE_URL: Env.schema.string.optional({ format: "url", tld: false }),
    SMS_TEMPLATE_OTP: Env.schema.string.optional(),
    SMS_TIMEOUT_MS: Env.schema.number.optional(),
    SMS_MOCK_BASE_URL: Env.schema.string.optional({ format: "url", tld: false }),
    SMS_MOCK_DLR_DELAY_MS: Env.schema.number.optional(),
    SMS_LIVE_CHECK: Env.schema.boolean.optional(),
    /**
     * Shared secret required as `?token=` on `/api/v1/webhooks/sms/*` for the platform account when
     * set (gateways don't sign DLRs). Shops on their own account use a derived per-shop token instead.
     */
    SMS_WEBHOOK_TOKEN: Env.schema.string.optional(),
    /**
     * Operator alerts for new marketing leads (`#services/platform/operator_notifier`), every channel
     * off while its keys are unset. `OPS_BALE_BOT_TOKEN` + `OPS_BALE_CHAT_ID` post to Bale's
     * Telegram-compatible bot API (`OPS_BALE_API_BASE`, default `https://tapi.bale.ai`), which the
     * Iranian VPS can reach; Telegram's own API is filtered there. `OPS_SMS_TO` texts an ops mobile
     * through the platform SMS account. `LEAD_AUTOREPLY_SMS=true` also texts the lead a short
     * confirmation. All of it runs after the response and never fails the request. Both SMS
     * channels share one global cap, `LEAD_SMS_PER_HOUR` (default 30 an hour across all leads), so
     * a flood of fresh numbers cannot run up the SMS bill or text strangers; Bale is uncapped.
     * `LEAD_IP_PER_HOUR` (default 5) is the form's per-IP budget; raise it when carrier CGNAT makes
     * real visitors share an address.
     */
    OPS_BALE_BOT_TOKEN: Env.schema.string.optional(),
    OPS_BALE_CHAT_ID: Env.schema.string.optional(),
    OPS_BALE_API_BASE: Env.schema.string.optional({ format: "url", tld: false }),
    OPS_SMS_TO: Env.schema.string.optional(),
    LEAD_AUTOREPLY_SMS: Env.schema.boolean.optional(),
    LEAD_SMS_PER_HOUR: Env.schema.number.optional(),
    LEAD_IP_PER_HOUR: Env.schema.number.optional(),
    /**
     * Self-serve signup on raayti.com/signup (`#services/platform/signup_config`). Ships switched
     * off: `SIGNUP_MODE` unset is `closed`, and every signup endpoint then answers
     * `E_SIGNUP_PAUSED`. `review` provisions shops with the storefront closed until an operator
     * approves; `open` provisions them live. Codes go out through the platform `smsProvider()`
     * (`SMS_DRIVER` + `SMS_*`), so any gateway plugs in by env alone.
     *
     * `SIGNUP_TRIAL_DAYS` (default 14) overrides the plan's trial for self-serve shops;
     * `SIGNUP_SMS_HOURLY_CAP` (default 300) is the platform-wide breaker on signup SMS;
     * `SIGNUP_BLOCKED_SLUGS` adds comma-separated labels to the code's brand list;
     * `SIGNUP_TEST_PHONES` (`09120000001:11111,…`, fixed codes, no SMS) is honoured only when
     * `RAAYTI_ENV=staging`.
     */
    SIGNUP_MODE: Env.schema.enum.optional(["closed", "review", "open"] as const),
    SIGNUP_TRIAL_DAYS: Env.schema.number.optional(),

    /**
     * Shops per staff account (`docs/multi-workspace.md` §3.9). `ACCOUNT_MAX_SHOPS` (default 5) is the
     * cap on shops an account creates (self-serve signup and the shop switcher), unless the console
     * set `accounts.max_shops` for that account. A shop it closed keeps counting for
     * `ACCOUNT_SHOP_COOLDOWN_DAYS` (default 30) after archiving, so close → create cannot mint endless
     * trials. `INVITATION_TTL_HOURS` (default 168) is how long a team invitation stays redeemable.
     */
    ACCOUNT_MAX_SHOPS: Env.schema.number.optional(),
    ACCOUNT_SHOP_COOLDOWN_DAYS: Env.schema.number.optional(),
    INVITATION_TTL_HOURS: Env.schema.number.optional(),
    SIGNUP_SMS_HOURLY_CAP: Env.schema.number.optional(),
    SIGNUP_BLOCKED_SLUGS: Env.schema.string.optional(),
    SIGNUP_TEST_PHONES: Env.schema.string.optional(),
    /**
     * Which deployment this is, independent of `NODE_ENV` (staging runs `NODE_ENV=production`).
     * Unset is `production`. Only staging-only escape hatches read it (`SIGNUP_TEST_PHONES`).
     */
    RAAYTI_ENV: Env.schema.enum.optional(["production", "staging"] as const),
    /**
     * Staging only: `DEMO_CONTENT_ON_STAGING=true` (with `RAAYTI_ENV=staging`) lets the `dev:demo-*`
     * commands seed the Volta demo shop from Digikala content; they refuse production otherwise.
     * `DEMO_CACHE_DIR` is their cache (the staging volume); `DEMO_SHOP_OWNER_PASSWORD` replaces the
     * shared dev password for a shop they provision. bootstrap.sh's `volta` step sets all three.
     */
    DEMO_CONTENT_ON_STAGING: Env.schema.boolean.optional(),
    DEMO_CACHE_DIR: Env.schema.string.optional(),
    DEMO_SHOP_OWNER_PASSWORD: Env.schema.string.optional(),
    /**
     * Public base URL of this API, used to build provider delivery-report callback URLs
     * (`{API_PUBLIC_URL}/api/v1/webhooks/sms/{driver}`). Defaults to `http://127.0.0.1:$PORT`.
     */
    API_PUBLIC_URL: Env.schema.string.optional({ format: "url", tld: false }),
    /**
     * Storefront origin template for links in shopper emails (password reset). `{slug}` → tenant
     * slug. Unset → `SHOP_URL_TEMPLATE`, else the tenant's primary domain, else `https://{slug}.<SHOP_DOMAIN_SUFFIX>`.
     */
    STOREFRONT_URL_TEMPLATE: Env.schema.string.optional(),
    /**
     * Storefront revalidation webhook (`config/storefront.ts`). `STOREFRONT_INTERNAL_URL` is the web
     * app's base URL on the private network (`http://web:3000` in production, the spin's web port in
     * dev); every public write POSTs the affected cache tags to `<url>/internal/revalidate`, signed
     * with `STOREFRONT_REVALIDATE_SECRET` (shared with the web app). Either one unset → no webhook
     * (the web's 5-minute safety TTL still applies).
     */
    STOREFRONT_INTERNAL_URL: Env.schema.string.optional(),
    STOREFRONT_REVALIDATE_SECRET: Env.schema.string.optional(),
    /**
     * Recommendations experiment salt (`#services/recs/rollout`): the dedicated secret behind the
     * visitor holdout bucket (`HMAC(salt, experiment + ":" + visitor)`), never `APP_KEY`, so rotating
     * the app key never reshuffles the arms. Unset → no visitor is held out and none is analysed.
     */
    RECS_EXPERIMENT_SALT: Env.schema.string.optional(),
    /**
     * Storefront templates (`#services/storefront_templates`), read with the web app's rules so both
     * sides agree: `TEMPLATE_KEYS` narrows the templates this deployment serves (comma list, empty →
     * all), and `TEMPLATE_PREVIEW=1` allows `?template=` previews in production.
     */
    TEMPLATE_KEYS: Env.schema.string.optional(),
    TEMPLATE_PREVIEW: Env.schema.string.optional(),

    /** Comma-separated origins allowed via CORS. Empty falls back to `*` in dev. */
    ALLOWED_ORIGINS: Env.schema.string.optional(),

    /**
     * Upstream hops trusted to set `X-Forwarded-*` (`#lib/trust_proxy`): `true`, `false`, or a
     * comma list of IPs / CIDRs / `loopback` / `uniquelocal`. Unset keeps Adonis' `loopback`.
     */
    TRUST_PROXY: Env.schema.string.optional(),

    /**
     * Optional override for links into one shop's admin (`adminShopUrl`): `{slug}` is substituted,
     * then the page path is appended. Unset → `<ADMIN_ORIGIN>/<slug>`, the single admin host
     * (`docs/multi-workspace.md` §2.1). Only an unusual deployment sets it; the spin does not.
     */
    ADMIN_URL_TEMPLATE: Env.schema.string.optional(),

    /**
     * The one admin origin (`docs/multi-workspace.md` §2.1): every shop's admin lives at
     * `<ADMIN_ORIGIN>/<slug>/…`. Unset → `https://<ADMIN_DOMAIN_SUFFIX>` (`https://dashboard.raayti.com`),
     * but only in production: elsewhere one of the two must be set or `adminOrigin()` throws, so a dev
     * link never names the live host. The spin writes it. Every admin link is built on it: account
     * links (sign-in, reset, invitations, the signup handoff, `impersonate_url`) on the origin, shop
     * links on `<origin>/<slug>/…`.
     */
    ADMIN_ORIGIN: Env.schema.string.optional({ format: "url", tld: false }),

    /**
     * Per-tenant storefront URL template for the Composer handoff ("Customize shop" opens
     * `<shop>/__editor/start?t=…`). `{slug}` is substituted. Unset → `https://{slug}.<SHOP_DOMAIN_SUFFIX>`;
     * the spin writes the local shop host (`https://{slug}.web.local.raayti.localhost:<port>`).
     */
    SHOP_URL_TEMPLATE: Env.schema.string.optional(),

    /**
     * Hostname suffixes: a shop's storefront is `<slug>.<SHOP_DOMAIN_SUFFIX>`; `ADMIN_DOMAIN_SUFFIX`
     * is the admin host itself (every shop at `<ADMIN_DOMAIN_SUFFIX>/<slug>/…`; the old
     * `<slug>.<ADMIN_DOMAIN_SUFFIX>` hosts only redirect). Unset → `raayti.com` / `dashboard.raayti.com`.
     * Must match the frontends' `NEXT_PUBLIC_SHOPS_ROOT` / `NEXT_PUBLIC_ADMIN_ROOT` (see `deploy/`).
     */
    SHOP_DOMAIN_SUFFIX: Env.schema.string.optional({ format: "host" }),
    ADMIN_DOMAIN_SUFFIX: Env.schema.string.optional({ format: "host" }),

    /**
     * Mail / SMTP. The spin script writes `localhost:11025` (Mailpit) by default;
     * production overrides to the real relay. `MAIL_NOTIFICATIONS_ENABLED` is the runner-side
     * opt-out — CI runs with no catcher set it to `false` so terminal-event notifications
     * don't fail the test.
     */
    MAIL_FROM_ADDRESS: Env.schema.string({ format: "email" }),
    MAIL_FROM_NAME: Env.schema.string(),
    MAIL_NOTIFICATIONS_ENABLED: Env.schema.boolean(),
    SMTP_HOST: Env.schema.string({ format: "host" }),
    SMTP_PORT: Env.schema.number(),
    SMTP_USERNAME: Env.schema.string.optional(),
    SMTP_PASSWORD: Env.schema.string.optional(),
    /**
     * SMTP transport security (`config/mail.ts`). `SMTP_SECURE=true` → implicit TLS (port 465);
     * otherwise STARTTLS is attempted, and `SMTP_REQUIRE_TLS` (default **true in production**)
     * refuses to send over plaintext. `SMTP_IGNORE_TLS` (dev-only, default true outside production,
     * refused in production) skips STARTTLS for Mailpit-style catchers. `SMTP_TLS_REJECT_UNAUTHORIZED`
     * (default true) verifies the relay certificate. `SMTP_AUTH_METHOD` picks the SASL mechanism.
     * `SMTP_TLS_CA_FILE` adds one PEM trust anchor on top of the public roots: the production stack
     * pins the on-box MTA's own certificate with it (`deploy/mail`, RUNBOOK.md §Email).
     */
    SMTP_SECURE: Env.schema.boolean.optional(),
    SMTP_REQUIRE_TLS: Env.schema.boolean.optional(),
    SMTP_IGNORE_TLS: Env.schema.boolean.optional(),
    SMTP_TLS_REJECT_UNAUTHORIZED: Env.schema.boolean.optional(),
    SMTP_AUTH_METHOD: Env.schema.enum.optional(["login", "plain"] as const),
    SMTP_TLS_CA_FILE: Env.schema.string.optional(),
    MAILPIT_WEB_URL: Env.schema.string.optional(),

    /**
     * Job queue driver. `sync` for tests (runs the job inline), `database` for dev + prod (uses
     * the existing Postgres connection — needs `node ace queue:work` running alongside the API).
     */
    QUEUE_DRIVER: Env.schema.enum(["sync", "database"] as const),

    /**
     * Redis — used by Transmit's redis transport (cross-process SSE) and any future cache /
     * limiter / lock store. Dev spins point at the shared Redis container from
     * `scripts/redis-compose.yml` on `localhost:16379`. Per-spin keyspace isolation lives in
     * `config/redis.ts` via `keyPrefix: ${APP_NAME}:`.
     */
    REDIS_HOST: Env.schema.string({ format: "host" }),
    REDIS_PORT: Env.schema.number(),
    REDIS_PASSWORD: Env.schema.string.optional(),

    /**
     * Transmit transport driver. `redis` bridges SSE broadcasts across the api ↔ queue worker
     * processes (required when QUEUE_DRIVER=database). `none` keeps it single-process — used
     * by tests + ace commands (`check:api-docs`, `migration:run`) that boot the app without
     * needing live SSE and shouldn't crash if Redis is unreachable.
     */
    TRANSMIT_TRANSPORT: Env.schema.enum(["redis", "none"] as const),

    /**
     * Rate limiter store. `redis` shares counters across the api ↔ queue worker processes;
     * `memory` is used by tests and any boot path that should not touch Redis. The composite
     * limiters in `start/limiter.ts` key off the active store via `limiter.use("...")`.
     */
    LIMITER_STORE: Env.schema.enum(["redis", "memory"] as const),

    /**
     * Default cache store name. `redis` is the production multi-tier store (L1 memory + L2 Redis
     * + Redis bus) used by every hot read path. `memory` is the single-tier in-process fallback —
     * .env.test sets it so Japa runs never reach Redis. Per-call `cache.use("...")` still works
     * either way; this only sets the *default* store when callers do not specify one.
     */
    CACHE_DRIVER: Env.schema.enum(["redis", "memory"] as const),

    /**
     * OpenTelemetry OTLP endpoint. Optional — when blank we skip the exporter and the
     * SDK falls back to no-op (spans are created in-memory and dropped). Point at any
     * OTLP collector (Tempo, Jaeger, Honeycomb's free tier, Grafana Cloud free tier).
     */
    OTEL_EXPORTER_OTLP_ENDPOINT: Env.schema.string.optional(),

    /**
     * Meilisearch — full-text + faceted search. Per-spin instance brought up by
     * `docker/observability/docker-compose.meili.yml`; production points at the managed
     * Meilisearch cluster. Both vars are optional so legacy spins and ace commands that
     * don't touch search still boot.
     */
    MEILISEARCH_HOST: Env.schema.string.optional(),
    MEILISEARCH_API_KEY: Env.schema.string.optional(),
    /**
     * Prefix for every storefront search index name (`<prefix>t<tenantId>_products`), so several
     * environments (or a test run) can share one Meilisearch without touching each other's indexes.
     */
    MEILISEARCH_INDEX_PREFIX: Env.schema.string.optional(),

    /**
     * The PDF service (Gotenberg), which turns a sales invoice into a PDF (`docs/invoices.md` §8).
     * Unset → PDFs are unavailable: the routes answer 503 and the pay page hides its button. Spins
     * start one with `--with-pdf`; production runs one on the internal `pdf` network.
     * `GOTENBERG_TIMEOUT_MS` (default 40000) covers the wait for a render slot and the render, and a Chromium cold start after a recycle.
     */
    GOTENBERG_URL: Env.schema.string.optional({ format: "url", tld: false }),
    GOTENBERG_TIMEOUT_MS: Env.schema.number.optional(),

    /**
     * Media object storage — the S3-compatible bucket every product/brand/branding image and
     * uploaded file lives in (`config/drive.ts` → the `media` disk). Media never touches the
     * server disk. Production targets ArvanCloud Object Storage; every spin runs a per-spin MinIO
     * container on the same code path; Japa swaps the disk for Drive's fake.
     *
     *  - `MEDIA_S3_ENDPOINT` — the S3 API endpoint the api writes to, e.g.
     *    `https://s3.ir-central1.arvanstorage.ir` (Arvan) or `http://127.0.0.1:13xxx` (spin MinIO).
     *  - `MEDIA_S3_REGION` — the signing region (`ir-thr-at1` on Arvan; MinIO accepts any value).
     *  - `MEDIA_S3_BUCKET` — the bucket name. Keys are tenant-namespaced inside it
     *    (`tenants/<tenantId>/media/…`), so one bucket serves every shop.
     *  - `MEDIA_S3_ACCESS_KEY_ID` / `MEDIA_S3_SECRET_ACCESS_KEY` — write credentials.
     *  - `MEDIA_PUBLIC_URL` — the public base browsers fetch objects from (a CDN in front of the
     *    bucket, or the bucket's own public URL). Object URLs are `<MEDIA_PUBLIC_URL>/<key>`, so
     *    images are served by the bucket/CDN directly, never proxied through the api.
     *  - `MEDIA_S3_FORCE_PATH_STYLE` — `true` for MinIO (`<endpoint>/<bucket>/<key>`); leave unset
     *    for virtual-hosted providers like Arvan (`<bucket>.<endpoint>/<key>`).
     *  - `MEDIA_S3_SUPPORTS_ACL` — `true` to stamp each object with a `public-read` ACL on write.
     *    Default `false`: public read is granted by a bucket policy instead (MinIO ignores
     *    object ACLs; Arvan supports both).
     */
    MEDIA_S3_ENDPOINT: Env.schema.string({ format: "url", tld: false }),
    MEDIA_S3_REGION: Env.schema.string(),
    MEDIA_S3_BUCKET: Env.schema.string(),
    MEDIA_S3_ACCESS_KEY_ID: Env.schema.string(),
    MEDIA_S3_SECRET_ACCESS_KEY: Env.schema.string(),
    MEDIA_PUBLIC_URL: Env.schema.string({ format: "url", tld: false }),
    MEDIA_S3_FORCE_PATH_STYLE: Env.schema.boolean.optional(),
    MEDIA_S3_SUPPORTS_ACL: Env.schema.boolean.optional(),

    /**
     * Support attachments — a separate, PRIVATE S3-compatible bucket (`config/drive.ts` → the
     * `support` disk; `docs/support.md` §5). Screenshots, invoices and logs a shop sends support
     * must never land in the public media bucket: objects are written private and only ever
     * streamed back through the authenticated admin / console controllers
     * (`#services/support/attachment_storage`). A new private Arvan bucket on staging and
     * production; the spin's MinIO gets a private `raayti-support` bucket.
     *
     *  - `SUPPORT_S3_BUCKET` — the bucket. Unset → attachments are off (uploads answer 503
     *    `E_SUPPORT_STORAGE_UNAVAILABLE`); tickets without files still work.
     *  - `SUPPORT_S3_ENDPOINT` / `SUPPORT_S3_REGION` / `SUPPORT_S3_ACCESS_KEY_ID` /
     *    `SUPPORT_S3_SECRET_ACCESS_KEY` / `SUPPORT_S3_FORCE_PATH_STYLE` — default to the `MEDIA_S3_*`
     *    values (same provider, same account), so only the bucket must be set when the media
     *    credentials may write it. Give the bucket its own key in production if they may not.
     *
     * The bucket must have NO public-read policy; there is no `SUPPORT_PUBLIC_URL` on purpose.
     */
    SUPPORT_S3_BUCKET: Env.schema.string.optional(),
    SUPPORT_S3_ENDPOINT: Env.schema.string.optional({ format: "url", tld: false }),
    SUPPORT_S3_REGION: Env.schema.string.optional(),
    SUPPORT_S3_ACCESS_KEY_ID: Env.schema.string.optional(),
    SUPPORT_S3_SECRET_ACCESS_KEY: Env.schema.string.optional(),
    SUPPORT_S3_FORCE_PATH_STYLE: Env.schema.boolean.optional(),

    /**
     * GlitchTip (Sentry-protocol) DSN. Optional — when blank the `@sentry/node` init is
     * skipped and uncaught exceptions surface only through Pino. When set, exceptions
     * ship to the per-spin GlitchTip instance and appear at `errors.<slug>.raayti.localhost`.
     */
    GLITCHTIP_DSN: Env.schema.string.optional(),

    /**
     * Per-PSP webhook HMAC secrets. The `webhook_signature_middleware` reads these by the
     * env-key name stored on the gateway row (`payment_gateways.webhook_secret_env_key`).
     * Optional because most Iranian PSPs don't sign callbacks today; populated only when a
     * gateway opts into HMAC verification by flipping `signed_callback = true`.
     */
    PAYMENT_WEBHOOK_SECRET_ZARINPAL: Env.schema.string.optional(),
    PAYMENT_WEBHOOK_SECRET_IDPAY: Env.schema.string.optional(),
    PAYMENT_WEBHOOK_SECRET_NEXTPAY: Env.schema.string.optional(),
    PAYMENT_WEBHOOK_SECRET_PAYIR: Env.schema.string.optional(),
    PAYMENT_WEBHOOK_SECRET_ZIBAL: Env.schema.string.optional(),
    /** Mock PSP (dev/test only) notification secret; unset → the documented dev secret. */
    PAYMENT_WEBHOOK_SECRET_MOCK: Env.schema.string.optional(),

    /**
     * Per-spin observability mode. When `true`, `config/logger.ts` adds a JSON-line
     * file target (`SPIN_API_LOG_PATH`) so Promtail can ship logs to Loki. When `false`
     * (production, tests, no-spin dev), only the default transport runs.
     *
     * Every spin sets this, including a `lite` one that runs no Promtail or Loki: the file is
     * also what the spin panel's log tab reads directly. Do not tie it to the observability
     * stack — an operator with an empty log pane cannot tell a quiet api from a dead one.
     * Tracing is the separately-gated switch; see `OTEL_EXPORTER_OTLP_ENDPOINT` below.
     */
    DEV_OBSERVABILITY: Env.schema.boolean.optional(),

    /**
     * Absolute path the file logger writes ndjson into when `DEV_OBSERVABILITY=true`.
     * Set by `scripts/spin.mjs` to `<worktree>/.spin/logs/api.ndjson` so the file lands
     * exactly where Promtail's bind-mount expects it. Optional; ignored without observability.
     */
    SPIN_API_LOG_PATH: Env.schema.string.optional(),

    /**
     * Console → Infrastructure (`#services/infrastructure/*`). Every key is optional: an unset key
     * turns its panel into "not available in this environment", never an error.
     *
     *  - `INFRA_DOCKER_URL` — base URL of a READ-ONLY Docker socket proxy (prod:
     *    `http://docker-socket-proxy:2375`, see `deploy/compose.yaml`). The api never mounts the
     *    Docker socket itself; it only issues `GET /containers/*` through the proxy.
     *  - `INFRA_COMPOSE_PROJECT` — only containers carrying this `com.docker.compose.project` label
     *    are listed and sampled (prod `raayti`). Unset = every container the proxy can see.
     *  - `INFRA_DISK_PATHS` — comma-separated `label:/path` pairs measured with `statfs`, e.g.
     *    `docker:/app/storage,backups:/run/raayti/backup`. Default: `root:/`.
     *  - `INFRA_BACKUP_STATUS_FILE` — the JSON marker `deploy/backup/backup.sh` writes after a
     *    successful run (`last-success.json`), mounted read-only into the api container.
     *  - `INFRA_SAMPLER` — `false` disables the 60s time-series sampler in this process.
     *  - `INFRA_THRESHOLDS_OVERRIDE` — dev-only JSON of threshold bands to force warning / critical
     *    states (`{"cpu":{"warning":0.02,"critical":0.05}}`); ignored when `NODE_ENV=production`.
     *  - `RAAYTI_VERSION` — git sha baked into the image at build time (images workflow).
     */
    INFRA_DOCKER_URL: Env.schema.string.optional({ format: "url", tld: false }),
    INFRA_COMPOSE_PROJECT: Env.schema.string.optional(),
    INFRA_DISK_PATHS: Env.schema.string.optional(),
    INFRA_BACKUP_STATUS_FILE: Env.schema.string.optional(),
    INFRA_SAMPLER: Env.schema.boolean.optional(),
    INFRA_THRESHOLDS_OVERRIDE: Env.schema.string.optional(),
    RAAYTI_VERSION: Env.schema.string.optional(),

    /**
     * The MCP server and its OAuth authorization server (`docs/mcp.md` §2.2–§2.5, §7.6). Every key is
     * optional so an environment without MCP boots unchanged; `#services/ai/mcp_config` reads them and
     * treats MCP as off until `MCP_ENABLED=true` and the secrets are set.
     *
     *  - `MCP_ENABLED` — the platform kill switch. Off: introspection answers `active: false` and
     *    `/oauth/authorize` answers `temporarily_unavailable`; grants keep existing.
     *  - `MCP_PUBLIC_URL` — `https://mcp.<domain>`: the OAuth issuer and the resource base
     *    (`<MCP_PUBLIC_URL>/mcp` is the canonical resource).
     *  - `MCP_SERVICE_SECRET` — shared with `apps/mcp` (≥ 32 bytes, base64url); sent as
     *    `X-Raayti-Mcp-Service` on introspection and every grant request.
     *  - `MCP_ASSERTION_KEY` — API-only HMAC key of the `mga_` grant assertion (≥ 32 bytes, base64url).
     *  - `MCP_INTERNAL_CIDR` — comma-separated CIDRs of the `mcp_internal` network; a grant request's
     *    raw socket peer must be inside it (a spin uses `127.0.0.1/32,::1/128`).
     *  - `OAUTH_DCR_ENABLED` — dynamic client registration (`/oauth/register`); off → 404 and no
     *    `registration_endpoint` in the metadata.
     *  - `MCP_EVAL_ENABLED` / `MCP_EVAL_SECRET` — the eval fixtures (`mcp:eval:*` commands refuse
     *    without them and always in production).
     */
    MCP_ENABLED: Env.schema.boolean.optional(),
    MCP_PUBLIC_URL: Env.schema.string.optional({ format: "url", tld: false }),
    MCP_SERVICE_SECRET: Env.schema.string.optional(),
    MCP_ASSERTION_KEY: Env.schema.string.optional(),
    MCP_INTERNAL_CIDR: Env.schema.string.optional(),
    OAUTH_DCR_ENABLED: Env.schema.boolean.optional(),
    MCP_EVAL_ENABLED: Env.schema.boolean.optional(),
    MCP_EVAL_SECRET: Env.schema.string.optional(),
});
