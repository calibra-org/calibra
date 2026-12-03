# apps/api

AdonisJS 7 backend. Source of truth for products, orders, customers, auth, and admin operations. Both the [storefront](../web) and the [admin panel](../admin) talk to it through [`@raayti/sdk`](../../packages/sdk).

## Stack

- **AdonisJS 7** (TypeScript ESM, hot-reload via `hot-hook`, `@poppinss/ts-exec` as the JIT loader).
- **`@adonisjs/bouncer`** — abilities under `app/abilities/main.ts` enforce per-row ownership. Throw via `ctx.bouncer.authorize(ability, resource)` from controllers; the framework's self-handled `E_AUTHORIZATION_FAILURE` turns into a 403. Use a `findOrFail` + `authorize` pair instead of inline `where("user_id", ctx.auth.user!.id)` lookups.
- **`@adonisjs/limiter`** — named limiters in `start/limiter.ts` (auth/login_email/payments/webhooks/admin_writes). Apply per-route via `.use(limiterName)`. The bootstrap clears the memory store between specs so tests don't collide.
- **`@adonisjs/shield`** — security headers (CSP report-only, HSTS, X-Frame DENY, X-Content-Type nosniff). CSRF is disabled — bearer-token API has no cookie surface.
- **`@adonisjs/lock`** — distributed mutex via `lock.createLock(key, ttl).runImmediately(callback)`. Wrap any critical section where two concurrent requests with the same id would corrupt state (import rollback, refund issuance, PSP verify). Returns `[acquired, result]`; treat `acquired=false` as 409.
- **`@adonisjs/core/health`** — `/health/live` + `/health/ready`. The ready probe runs registered checks from `start/health.ts` (DB, Redis, memory, disk) and returns 503 on degraded.
- **`@adonisjs/otel`** — env-gated. `OTEL_EXPORTER_OTLP_ENDPOINT` enables tracing; pointed at any OTLP collector (Tempo, Jaeger, Grafana Cloud free tier). Error reporting today is Pino structured logs only; a Sentry-protocol receiver like GlitchTip can be wired later if/when needed.
- **Domain events** — `app/events/<event>.ts` subclasses `BaseEvent`. Listeners register in `start/events.ts`. Use events to decouple side effects (audit log writes, broadcasts) from the request flow.
- **Domain exceptions** — `app/exceptions/domain_exceptions.ts` provides `ResourceNotFound` (404), `ResourceConflict` (409), `ResourceGone` (410), `BusinessRule` (422). Each self-handles to the consistent `{ errors: [{ message, code, ...meta }] }` envelope.
- **Request ID** — every response carries `X-Request-Id`; the global exception handler tags Sentry with it. Upstream-provided IDs (load balancer, Cloudflare) are honoured verbatim.
- **Lucid 22** ORM on **PostgreSQL 17**. v22 auto-generates `database/schema.ts` from migrations — models extend the generated `<Entity>Schema` classes (column types come for free, no hand-maintained `@column` boilerplate).
- **VineJS 4** for request validation. Schemas compile once at module scope.
- **`@adonisjs/auth` 10** with the `access_tokens` guard (configured on first wiring — see "Auth" below).
- **`@adonisjs/i18n` 3** wired; the active locale is on `ctx.i18n` (set by the `detect_user_locale_middleware` from the `Accept-Language` header). API `defaultLocale` is `"fa"` — see `config/i18n.ts`.
- **`@adonisjs/cors` 3** + **encryption** (`config/encryption.ts`, chacha20 driver).
- **Japa 5** for unit + functional tests, with **`@japa/api-client` 3** for real-HTTP assertions through the wired router. **Model factories** live under `database/factories/`.
- **AdonisJS Transformers** (first-party in v7 — `https://docs.adonisjs.com/guides/frontend/transformers`) shape every API response. Each resource gets a class extending `BaseTransformer<T>` under `app/transformers/`. Sensitive columns are never picked, so they cannot leak. Controllers stay one-liners: `return serialize(ProductTransformer.transform(products))` (or `.paginate(paginator)` for paginated responses).
- **Pino** structured logging (pretty in dev, ndjson in production).

Local docs cache for the agent doing the work: `~/adonis-v7-docs/content/` (framework) and `~/adonis-lucid-docs/content/docs/` (ORM). Read those before reaching for memory.

## Caching (`@adonisjs/cache` / Bentocache)

The api uses `@adonisjs/cache` (Bentocache under the hood) configured as a **multi-tier store**: in-memory L1 + Redis L2 + Redis bus, defined in `config/cache.ts`. The bus keeps the L1 layer of every process (api + queue worker + future replicas) coherent — when one writes, the others evict.

**Default story** for read endpoints: wrap the heavy fetch in `cache.getOrSet({ key, ttl, grace, tags, factory })`. The factory only runs on a real miss; stampede protection means 10,000 simultaneous misses still produce one query. Set a `grace` window so a brief Postgres / Redis hiccup serves slightly-stale data instead of a 500 — this is a UX feature, not a perf hack.

**The "never cache" list** — these read paths mutate per request or carry correctness consequences if stale:
- Cart contents (per-session mutation surface).
- `inventory_items.stock_status` (oversell risk).
- Order detail/list/history, payment attempts, refunds (legal/financial state).
- Authenticated `/account/*` (per-user, low cache hit rate, high freshness expectation).
- Customer notes, customer timeline (admin operators expect live data).

When in doubt, ask: **"if this is 30 seconds stale, does a user see a wrong price, oversell, or wrong status?"** If yes → don't cache, or cache with `grace: undefined` and a sub-minute TTL.

**Keys + tags** live in `app/services/cache_keys.ts`. Always go through the builders — no inline string templates in controllers. Every key includes the locale segment (`fa` / `en`) because Persian and English responses are different bytes. Filter keys are built from a **sorted, normalized** parameter object so `?a=1&b=2` and `?b=2&a=1` collide.

**Invalidation is the contract.** Every write path must `cache.deleteByTag({ tags: [...] })` for the tags it touches. The mapping lives next to the tag constants in `cache_keys.ts`; wire it through domain events (`app/events/*`) where possible so a refund issued via any controller invalidates correctly. **A new read endpoint without a paired tag and a write-path invalidation is a bug — it ships stale data the moment anything changes.**

**Busts land after commit.** Every `CacheInvalidation.*` method goes through `bustAfterCommit()`: it deletes at once (so a later read in the same request sees its own write) and again in the owning transaction's `after("commit")` hook, coalesced to one `deleteByTag` per transaction and skipped on rollback, so a concurrent miss can never pin pre-commit rows for a TTL. Stock movements bust only when a shopper could see it (`stockChanged`: a status flip busts every list, a move into or out of the public "only N left" band busts the product); review saves bust through `ProductReview` model hooks. Storefront payloads never expose exact stock (`low_stock_remaining` ≤ `LOW_STOCK_PUBLIC_THRESHOLD` only), and neither does the cart: a managed-stock line's `max_quantity` and the add / update guard stop at `PUBLIC_LINE_QUANTITY_CAP` (20), so "add N until refused" learns at most "20 or more".

**Stock availability has one definition, kept by the database** (migration `1750032000000_derived_stock_status`, helpers in `#services/catalog/stock_availability`). A tracked inventory row's `stock_status` is derived by a trigger from quantity + backorders (a CHECK refuses drift; only untracked rows keep a hand-picked status), and `products.stock_status` is re-stamped from its rows (any instock → instock, else any onbackorder → onbackorder, else outofstock; no rows → instock). Every filter, facet count, export, search document and card badge reads the product column; never filter on `inventory_items.stock_status` to answer a product-level question, and never write a status for a managed row. "Low stock" is `isLowStockRow` / `lowStockRowSql` (tracked, quantity above zero, at or under the row's threshold, else the shop default).

**Lazy tenant transaction on public reads.** Anonymous `GET`s of the catalog / storefront reads listed in `LAZY_TENANT_PATHS` (`tenant_context_middleware`) open the tenant transaction only on a cache miss: `start/cache_hooks.ts` wraps `cache.getOrSet` to `ensure()` it before any factory runs, so an all-hit request runs no SQL at all. Database work outside a cached factory on such a route must `await ensureTenantTrx()` first (`currentTrx()` throws `TenantTrxNotOpenError` otherwise); a new path joins the list only with a hit/miss test (`tests/functional/catalog/listing_performance.spec.ts`).

**Access log.** `access_log_middleware` writes one line per request (`access: { method, route, url, status, ms, tenant_id, cache, cache_hits, cache_misses, trx, request_id }`, `ACCESS_LOG=false` silences it) and answers `X-Raayti-Cache: hit|miss|none` + `Server-Timing: app;dur=…, db;desc=trx|none`. `API_ACCESS_LOG_FILE=<path>` also appends ndjson for `apps/web/scripts/perf-measure.mjs --api-log`.

**Tests are mandatory.** Every cached endpoint needs a Japa functional test covering: (1) cold-miss populates the cache, (2) warm-hit doesn't re-query, (3) tag invalidation after a write returns fresh data, (4) the cached response still passes `assertAgainstApiSpec()`.

**Tunable defaults** (`config/cache.ts`): `ttl: "5m"`, `grace: "24h"`, `graceBackoff: "30s"`, soft `timeout: "200ms"`, `hardTimeout: "2s"`. Override per call when the data has different freshness needs (taxonomy → `30m`, admin counts → `2m`, shipping → `5m` no grace, single-use values → `pull`).

**Ace ops**: `node ace cache:clear` (whole store), `cache:clear --tags=catalog:products` (targeted), `cache:delete <key>` (surgical), `cache:prune` (n/a for Redis, only DB driver).

**Local docs cache**: `~/adonis-v7-docs/content/guides/digging_deeper/cache.md` (framework integration) and `~/Julien-R44/bentocache/docs/content/docs/` (engine details — grace, stampede, multi-tier, tags, namespaces, adaptive caching). Read these before reaching for memory.

## Storefront revalidation webhook

The storefront caches public pages and data per shop (`apps/web/docs/performance.md` §3.4 / §8.5); the API tells it what a write changed, after commit.

- **Seam.** `bustAfterCommit()` (every `CacheInvalidation.*`) hands the API tags it deleted to `notifyStorefront()` once the owning transaction commits (at once without one; never on rollback). `#services/storefront_revalidate/tags` maps them to the web's vocabulary, keyed by the **shop slug**: `catalog:products` → `t:{slug}:catalog` + `:collections`, `catalog:product:{id}` → `:product:{id}`, `catalog:reviews:{id}` → `:reviews:{id}`, `catalog:categories` → `:categories`, `catalog:taxonomy` → `:taxonomy`, `currency:config` / `storefront:tenant` → `:tenant`, `storefront:design` → `:design`, `storefront:banners` → `:banners`, `merchandising:deals` → `:deals`, `merchandising:collections` → `:collections`, `shipping:zones` → `:shipping`; admin / settings / regional tags map to nothing. `tenantChanged` (template, status, domain, plan, currency code; also lifecycle and domain attach / detach) sends the bare `t:{slug}` purge; `settingsChanged` maps public settings groups (`merchandising` → deals + collections). A new public read path needs its API tag mapped here, or the web never hears about its writes.
- **Delivery.** Per tenant, writes within 250 ms coalesce into one POST to `<STOREFRONT_INTERNAL_URL>/internal/revalidate`, body `{ id, tenant_slug, tags }`, header `x-raayti-signature: t=<unix>,v1=<hex HMAC-SHA256(STOREFRONT_REVALIDATE_SECRET, t + "." + body)>` (`psp_signature` helpers; `verifyRevalidateSignature` is the reference check). More than 100 kinds → one `t:{slug}` purge. A network error / 5xx / 408 / 429 dispatches `StorefrontRevalidateJob` (same id, 5 retries, backoff 1 s → 1 min); other 4xx are refused for good. Metric `raayti_storefront_revalidate_total{result}`. Unset URL or secret → off (the web's 5-minute TTL is the only bound). The spin writes both for api and web.
- **Clock boundaries.** `storefront-boundaries` (every minute, `StorefrontBoundariesJob`) finds sale windows (products and variations), deals, banners and Composer slides that opened or closed since the last run (`(watermark, now]`, watermark in the cache), deletes the API's OWN cached entries for them (`bustAfterCommit` of the matching API tags: lists, details, the deals block, banners, the design) and so revalidates exactly their storefront tags, so scheduled changes show up within a minute without a write and the storefront's re-read never lands on a stale API answer. The product detail's TTL also stops at the product's or a variation's next sale edge, not only at deal edges.
- **Tests:** `tests/unit/storefront/revalidate.spec.ts` (mapping, wire tags, signature, coalescer), `tests/functional/storefront/revalidate_webhook.spec.ts` (fake transport via `setRevalidateTransport`; `drainStorefrontRevalidation()` flushes the window).

## Storefront search (Meilisearch)

- **One index pair per shop**: `<MEILISEARCH_INDEX_PREFIX>t{id}_products` and `…_taxonomy` (categories + brands, for suggestions), named from the request's resolved tenant (`currentTenantId()`) or the job payload, never from shopper input. Chosen over one shared index + `tenant_id` filter + tenant tokens: isolation holds by construction (no filter to forget), the API is the only Meilisearch client (the storefront goes through its BFF, so tenant tokens buy nothing), and relevance and rebuilds stay per shop. Indexer SQL also names `tenant_id` explicitly.
- **Documents** (`#services/search/indexer`): folded (`#services/search/text`: Arabic yeh / kaf, diacritics, tatweel, ZWNJ, Persian digits) fa + en names and slugs, sku / gtin, brand / category / tag names, `in_stock`, `review_count`, `featured`. Ranking: Meilisearch's relevance rules, then in stock, most reviewed, featured. Typos: one from 4 letters, two from 8 (sku / gtin exact).
- **Sync.** `CacheInvalidation` product / stock-status-flip / review-aggregate writes queue product ids, taxonomy writes a rebuild, after commit; per tenant they coalesce for 250 ms into `SearchIndexJob` (`default` queue, per-tenant lock, retried), which reads the rows back and upserts or deletes. A shop's indexes are trusted only after a complete build (`CacheKeys.search.ready`); before that, or when its index is missing, searches use Postgres and a rebuild is queued. `node ace search:reindex [--tenant=<slug|id>] [--drop]` rebuilds by generation (write all, then prune older documents), so a rebuild never serves a half-filled index.
- **Reads.** `GET /products?search=` narrows the listing to the index's matches (≤ 1000) and, with no `sort` / `orderby`, keeps their relevance order; `GET /search/suggest?q=&limit=` returns product cards (through the cached listing), three categories and two brands in one Meilisearch multi-search. Both fall back to Postgres `ILIKE` (name, slug, sku) when the engine is unconfigured, the breaker is open (3 failures → 30 s), a search exceeds 800 ms, or the index is missing; metric `raayti_storefront_search_total{engine,kind}`.
- **Tests:** `tests/functional/catalog/search.spec.ts` (in-memory `FakeSearchEngine` from `#tests/helpers/search`: isolation, relevance, sync, fallback, breaker, suggest); `tests/unit/services/search_meili_live.spec.ts` runs against a real server only with `MEILISEARCH_LIVE_HOST` + `MEILISEARCH_LIVE_KEY`.

## Local observability & search (per-spin)

Every `pnpm spin <slug>` brings up a full prod-parity infra alongside the app:

- **Caddy** terminates TLS for every service with an internal CA. All UIs reachable at `https://<service>.<slug>.raayti.localhost`. Run `caddy trust` once on your machine to trust the local root. Bare ports still work as escape hatches; the hostname route is the prod-parity path.
- **GlitchTip** (Sentry-protocol) — errors thrown via `@sentry/node` show up at `errors.<slug>.raayti.localhost`. The DSN is written to `apps/api/.env` as `GLITCHTIP_DSN` once the operator registers + creates an org/project on first run (auto-provisioning is on the roadmap; the handoff card prints the one-time setup blurb). Anything you'd report in prod, report locally too — that's how we catch silent error-handler regressions.
- **Prometheus + Grafana + Loki + Tempo + Alertmanager** — the api exposes `/metrics` (Prometheus text format), tees ndjson logs to `<worktree>/.spin/logs/api.ndjson` (Promtail → Loki), and emits OTLP traces to Tempo (the OTLP/HTTP receiver is published on the `tempo` port; the HTTP API is fronted by Caddy for Grafana datasource access). The starter Grafana dashboard "Raayti api — request overview" loads on first visit. Adding a new dashboard? Commit it to `docker/observability/grafana/dashboards/` — clickops dashboards aren't reproducible.
- **Uptime Kuma** runs an external probe against `/health/ready`. Configure additional probes via the UI; the config is per-spin (lives in the spin's docker volume).
- **MinIO** (media object storage) publishes its S3 API on the spin's `minio` port and its console at `storage.<slug>.raayti.localhost`; spin writes the `MEDIA_*` env and a one-shot init creates the public-read `raayti-media` bucket.
- **Meilisearch** runs on `search.<slug>.raayti.localhost`. The api auto-discovers it via `MEILISEARCH_HOST` + `MEILISEARCH_API_KEY` (`config/env.ts`); the singleton client lives in `app/services/meilisearch.ts`. Storefront search is built on it — see "Storefront search" below (`node ace search:reindex` builds the indexes).

**Production parity is the contract.** Production will use the same images (Caddy, Grafana, Prometheus, Loki, Tempo, GlitchTip, Meilisearch) reached via real hostnames behind Cloudflare/Arvan. If a feature behaves differently in your spin than it does on staging, that's a dev-env bug — file it, don't paper over it.

**Stack down**: `pnpm spin stop <slug>` stops everything. `--purge` drops the data volumes (Grafana dashboards you didn't commit, Meilisearch index, Loki history, GlitchTip events). Commit anything you want to keep.

**Direct-port escape hatches** (in addition to the Caddy routes): `localhost:<api>`, `localhost:<redis>`, `localhost:<mailpit-web>`, `localhost:<adminer>`, `localhost:<redisinsight>`, `localhost:<meilisearch>`. Useful for `curl`, `redis-cli`, `psql`, and HMR. Other UIs are intentionally Caddy-only — go through the hostname.

**Sentry/Pino layering** — Pino remains the structured-logging primary; Sentry/GlitchTip captures exceptions and tracks regressions. Don't log AND `Sentry.captureException` for the same event from controllers; the global exception handler already does both. Use `Sentry.captureMessage()` only for non-throw notable events (e.g. a fallback path firing).

## Layout

```
apps/api/
├── adonisrc.ts                    # providers / preloads / test suites / v7 hooks (indexEntities)
├── ace.js                         # node ace entry — loads @poppinss/ts-exec then bin/console.ts
├── .adonisjs/                     # generated barrels (gitignored) — powers #generated/* imports
├── bin/
│   ├── server.ts                  # HTTP entry — `node bin/server.js`
│   ├── console.ts                 # Ace entry — booted by `node ace …`
│   └── test.ts                    # Japa entry — booted by `node ace test`
├── start/
│   ├── env.ts                     # validated env (every env key must be declared here)
│   ├── kernel.ts                  # server + router middleware stacks (named middleware map)
│   ├── routes.ts                  # /health + per-domain route file imports
│   └── routes/                    # per-domain route files (added as phases ship)
├── config/                        # app, bodyparser, cors, hash, logger, database, i18n, encryption, auth
├── app/
│   ├── controllers/               # one class per resource (snake_case_controller.ts)
│   ├── exceptions/handler.ts      # global error handler
│   ├── middleware/                # request middleware (auto-snake_cased filenames)
│   ├── models/                    # Lucid models; each extends its <Entity>Schema from #database/schema
│   ├── transformers/              # BaseTransformer<T> subclasses — owns API response shape
│   ├── validators/                # VineJS schemas (extract from controllers as they grow)
│   ├── services/                  # plain domain services (settings, slug, inventory, …)
│   └── enums/                     # shared enums (e.g. OrderStatus)
├── database/
│   ├── migrations/                # timestamped — never edit a migration after it's run
│   ├── seeders/main_seeder.ts     # the only auto-discovered seeder: system always, dev outside production
│   ├── seed_modules/system/       # SYSTEM seed (every env, incl. production) — see "Seeding"
│   ├── seed_modules/dev/          # LOCAL-DEV seed (development + test only) — see "Seeding"
│   ├── factories/                 # Lucid model factories for tests (`UserFactory`, `ProductFactory`, …)
│   └── schema.ts                  # auto-generated by `node ace migration:run` (gitignored)
├── resources/lang/{fa,en}/        # i18n catalogs (`messages.json` → `messages.*` keys; `errors.json` → framework `errors.E_*`)
├── tests/
│   ├── bootstrap.ts               # Japa plugins + lifecycle hooks
│   ├── unit/                      # `*.spec.{ts,js}`
│   └── functional/                # HTTP tests via @japa/api-client (`*.spec.{ts,js}`)
├── Dockerfile                     # multi-stage → standalone build via `pnpm deploy`
├── docker-compose.yml             # dev infra only: Postgres + pgAdmin (API runs on host via HMR)
├── .env.example                   # copy to .env (git-ignored)
└── tsconfig.json                  # extends @adonisjs/tsconfig/tsconfig.app.json
```

## Conventions

- **Subpath imports.** Every internal import goes through the `#namespace/*` aliases declared in `package.json#imports`. Available aliases: `#controllers/*`, `#exceptions/*`, `#models/*`, `#services/*`, `#middleware/*`, `#validators/*`, `#transformers/*`, `#providers/*`, `#database/*`, `#start/*`, `#tests/*`, `#config/*`, `#generated/*`. Never use deep relative paths like `../../models/product`. Ace scaffolds already follow this.
- **Filenames are `snake_case.ts`.** Controllers end with `_controller.ts`, middleware with `_middleware.ts`, models stay singular (`product.ts`), validators with `_validator.ts`, transformers with `_transformer.ts`. Class names stay PascalCase.
- **Models extend the generated schema class.** After `node ace migration:run`, `database/schema.ts` is regenerated with one `<Entity>Schema` per table. The hand-written model just does `class Product extends ProductSchema { /* relationships, hooks, computed */ }`. Don't redeclare columns the schema class already covers.
- **Transformers own response shape.** Never hand-build JSON objects in controllers. Each resource gets `app/transformers/<resource>_transformer.ts` extending `BaseTransformer<T>` with `toObject()` + variant methods (`forList`, `forDetail`, `forAdmin`). Sensitive fields are simply not picked.
- **Versioned routes.** Public endpoints sit under `/api/v1/*`. Liveness probe at `/health` is unversioned. Breaking changes go behind `/api/v2/*` rather than mutating v1. Each domain has its own file under `start/routes/<domain>.ts` imported from `start/routes.ts`.
- **Money in integer minor units.** Every monetary column is `BIGINT` Rial minor units. Convert to a major-unit string only at the JSON response edge (inside the transformer).
- **Validators are VineJS, called inside the controller** until they grow more than a handful of lines — then extract into `app/validators/<resource>_validator.ts` and import.
- **Every new list / paginated endpoint goes through the TableView primitive** (`#lib/table_view`). Declare a view under `app/table_views/<scope>/<resource>.ts` with the filterable / orderable columns + `defaultSort`, wrap `view.schema` in your validator (spread `view.schema.getProperties()` and add any endpoint extras like `q` / `tab` / `trashed`), then call `view.run(prebuiltBuilder, parsed)` from the controller. The shared wire grammar (`filter[]=field:op:value`, `filterOr[]=…`, `sort[]=field:dir`, `page`, `limit`) is uniform across resources. Full guide + worked examples + migration status in [`app/lib/table_view/README.md`](app/lib/table_view/README.md).
- **Migrations are immutable once shipped.** Use a new migration to alter an existing table, never edit history. Seeders must be idempotent (`updateOrCreate`, not `create`) and classified system or dev — see "Seeding".
- **Pagination response envelope:** `{ data: T[], meta: { page, perPage, total, lastPage } }` — produced by `Transformer.paginate(paginator)`. The SDK's `Paginated<T>` matches this exactly; keep them in sync.
- **Statement and payload budgets.** `#tests/helpers/statements` records the SQL a request runs (`recordStatements`, `requestStatements`, `fixedStatementCount`) and sizes a body (`payloadBytes`); a lean read path pins its count and size in its spec (see `admin_products_summary.spec.ts`, `reviews.spec.ts`), and the number only goes down. `scripts/concurrency.mjs` fires authenticated admin GETs at a running API, all at once or one by one.
- **Every new endpoint ships with a Japa functional test.** Mandatory, no exceptions. Live under `tests/functional/<domain>/<resource>.spec.ts` (mirror the controller layout — e.g. `app/controllers/admin/reports_controller.ts` → `tests/functional/admin/reports.spec.ts`). Cover at minimum: the unauthenticated 401, an unauthorized 403 (if the route is admin-only or otherwise gated), the happy-path 200 with `response.assertAgainstApiSpec()` (this is what enforces the schema is real), and each meaningful query/filter dimension as its own test. Don't open a PR with a new endpoint and "I tested manually with curl" — the spec assertion *is* the contract and CI runs it.
- **Response shapes are named components, never inlined.** Anything that returns a domain object (product row, report row, range window, …) gets a schema file at `docs/api/reference/openapi/common/components/schemas/<Entity>.yaml` and is `$ref`'d from the path file. Inlined `properties: { ... }` blocks in path files are a code smell — they hide the entity, prevent reuse, bloat the bundle, and produce anonymous types in the generated SDK. The litmus test: if the same shape might appear in a sibling endpoint *ever*, extract now. Examples already in `common/components/schemas/`: `Money`, `PaginationMeta`, `Address`, `Region`, `Translation`, `BasicMessage`, `ValidationErrorMessage`, `TopProduct`, `ReportRange`.

## Multi-tenancy (bridge model)

One shared Postgres holds every tenant. Each per-tenant row carries `tenant_id BIGINT NOT NULL` and is guarded by `ENABLE` + `FORCE ROW LEVEL SECURITY` with a `tenant_isolation` policy keyed off the `app.current_tenant` GUC. A future whale tenant is promoted to its own database by setting `tenants.connection_name` — `resolveTenantConnection()` (`config/database.ts`) is the seam.

- **Two Postgres roles** (`node ace db:bootstrap-roles`, once, as superuser): `raayti_app` (NOBYPASSRLS) is the runtime role on the default `postgres` connection — RLS is *always* enforced for it, so a query with no GUC set returns **zero rows** (fail-closed). `raayti_admin` (BYPASSRLS) is the `postgres_admin` connection — migrations, seeders, and the queue worker run here to read/write across tenants. Env: `DB_USER`/`DB_PASSWORD` (app), `DB_ADMIN_USER`/`DB_ADMIN_PASSWORD` (admin), `DB_SUPERUSER_*` (bootstrap only).
- **Run migrations + seeders on `postgres_admin`**: `node ace migration:run --connection=postgres_admin`, `node ace db:seed --connection=postgres_admin`. `just migrate` / `just seed` already do this (and bootstrap roles first).
- **Per-request context**: `tenant_context_middleware` (server-level, before metrics) resolves the tenant from the `X-Raayti-Tenant` header (id or slug, set by the web/admin BFFs) → falling back to `Host` → `tenant_domains`. It opens a transaction, sets `app.current_tenant` via `set_config(..., true)` (≡ `SET LOCAL`, PgBouncer-safe), and runs the request inside `runWithTenant` (`#services/tenant_context`). Platform (`/api/v1/platform/*`) and infra (`/health*`, `/metrics`) routes skip resolution. A tenant indicated-but-missing → 404; suspended/archived → 503; no tenant indicated → request proceeds unscoped (and sees zero per-tenant rows under `raayti_app`).
- **Tenant-scoped models** are bound automatically by the `start/tenant_scope` preload (it stamps `tenant_id` on insert and wraps `query()` to ride the request transaction for every model with a `tenantId` column) — only `User` + `OtpCode` additionally compose the `TenantScoped` mixin. Tenant-scoped controllers + services **never** import `db` directly for tenant tables — use the model, `currentTrx()`, or `withTenantTransaction()`. A bare `db.from("…")`/`db.rawQuery("…")` on a per-tenant table runs on a pool connection with no GUC and returns **zero rows under `raayti_app`** (fail-closed) in production even though the superuser test suite is green; treat any such site as a prod bug. **Global / platform / control-plane reads use `db.connection("postgres_admin")` explicitly** (auth user-create, platform, `tenant_provisioning_service`, `tenant_resolver`).
- **Caching is fully tenant-namespaced.** Every `CacheKeys.*` / `CacheTags.*` builder takes a **required leading `tenantId`** and prefixes the key/tag with `tenantSegment(tenantId)` (`#services/cache_keys`) — two tenants can never share a cache slot (a cross-tenant hit is a data leak, not staleness). Read paths pass `currentTenantId()`; write-path invalidation (`#services/cache_invalidation`) takes the acting tenant id (from `currentTenantId()` or `order.tenantId`). The only un-namespaced keys/tags are the control-plane tenant-resolution ones (`CacheKeys.tenant.*`, `CacheTags.tenants`), which run before tenant context is established.
- **Media storage is per-tenant and lives in object storage, never on the server disk**: `media.tenant_id` + FORCE RLS (migration `1750002000000`); objects go to the S3-compatible `media` Drive disk (`config/drive.ts`, `MEDIA_S3_*` env — ArvanCloud in prod, per-spin MinIO in dev, `drive.fake("media")` in Japa) under `tenants/{tenantId}/media/…` (`#services/media_storage`). Browsers fetch them from `MEDIA_PUBLIC_URL` (bucket/CDN) directly; keys carry a random id and are cached `immutable`. Raster uploads are rotated, capped at 2000px, re-encoded to WebP q80 and stripped of metadata; variants are WebP too. SVG (by MIME, extension *or* content sniffing) is sanitized with DOMPurify (`#services/svg_sanitizer`) before it is stored — on upload, seed ingest and migration alike — and a fake SVG is a 422; only `image/*` objects are written `Content-Disposition: inline`, everything else `attachment` (S3 can't send a per-object CSP). Legacy `/uploads/t{id}/…` rows are moved by `media:migrate-to-object-storage` (`--dry-run`, `--delete-local`); the `/uploads/*` route serves still-local files and 301s migrated ones to the bucket. `media:regenerate-variants` and the migration run per-tenant.
- **Background jobs run with no request context.** Export/import jobs wrap the runner in `withJobTenantContext` (`#jobs/with_job_tenant_context`): discover the owning row's `tenant_id` on `postgres_admin`, then run the body on the `raayti_app` connection with the GUC set (RLS-scoped). Cross-tenant CLI commands (`cart:purge`, `payments:reconcile`, `media:regenerate-variants`, `media:migrate-to-object-storage`) loop tenants via `forEachTenant` (`#services/tenant_runner`). Both ride the caller's context when one already exists (inline sync-driver dispatch).
- **Numbering**: per-tenant order/refund numbers come from `nextNumber("order"|"refund")` / `reserveNumberBlock` (`#services/tenant_numbering_service`) — the ONLY allocator (there is no global sequence). One upsert on the tenant's `tenant_number_counters` row under the request-txn row lock; numbers restart at 1000 per tenant and never go at or below the tenant's existing `MAX(number)`, so rows written with explicit numbers (seeders, imports) can't cause a collision. Never hand-pick a number for a new order/refund row.
- **Provisioning**: `TenantProvisioningService` / `node ace tenant:create <slug>` create a tenant + subdomain + defaults (tax/shipping/settings/gateway) + the first owner. Defaults include an `sms` settings group (`from_number` / `from_name`, empty → fall back to `SMS_FROM`); SMS sends resolve the per-tenant sender via `resolveSmsFrom()` (`#services/sms/sms_sender`); delivery itself is the messaging engine (see "Messaging"). Currency resolves per-tenant too — `resolveCurrencyConfig` reads the General `currency` setting then the tenant row's `currency_code`.
- **Owners only — no staff, roles or permissions.** A shop's admin accounts are its owners (one or more); an owner can do everything in their shop. The single authorization fact is `isShopOwner(user)` (`#services/shop_owner`: `role = 'admin'`, `is_shop_owner`, not soft-deleted); `admin_middleware` requires it plus `user.tenant_id` = the request's tenant on every `/api/v1/admin/*` route (customer token → 403, another shop's owner → 403 `E_TENANT_MISMATCH`), and the Composer editor session re-checks the same. `users.is_shop_owner` is pinned to `role = 'admin'` by the `users_sync_shop_owner` trigger + `users_admin_is_owner_check` (migration `1750020000000`), so an admin is always an owner and a customer never is. Owners are added / removed **only from the platform console** (`GET|POST /platform/tenants/:id/owners`, `DELETE …/owners/:userId`, `#services/platform/shop_owners_service`; never the last one, 409 `E_LAST_OWNER`; an email that belongs to a shopper is refused, never promoted). Removing an owner **deletes** the account: tokens, reset/invite tokens, editor sessions and notifications cascade; a linked `customers` row is unlinked and kept. Audit and history actor columns (`admin_audit_log.actor_user_id`, `*_history.actor_user_id`, notes' `author_user_id`, `changed_by_user_id`, `published_by`, imports/exports `user_id`, …) have **no foreign key** to `users`: they keep the id, and the `users_remember_deleted_admin` trigger copies the email / name into `deleted_admins` (tenant-scoped, RLS). Readers fall back to it: `withDeletedActors(rows, fk, relation)` / `deletedAdminsById(ids)` (`#services/deleted_admins`) after a `preload`, or a `leftJoin("deleted_admins")` + `coalesce` in raw queries. A new actor column follows the same rule (no FK, add it to a reader's fallback). Plans have no staff cap (`max_staff` is gone); the daily usage gauge is `owners`.
- **Auth**: shoppers + shop owners live in tenant-scoped `users` (per-tenant email/phone uniqueness); phone/email OTP (`/api/v1/auth/otp/{request,verify}`) + email-password login. Platform operators are global `platform_users` authenticated by the standalone `platformAuth` middleware (`pat_` tokens in `platform_access_tokens`) — kept off `ctx.auth` so the tenant-side user type stays `User`. Impersonation mints a short-lived token for one of the shop's owners with an `impersonated_by:<id>` ability, audits to `tenant_impersonation_events`, and is surfaced by `/auth/me` + revoked by `/auth/impersonation/stop`.
- **Request transactions**: `tenant_context_middleware` wraps each tenant request in one transaction carrying the GUC. Controllers/services that need their own transaction use `withTenantTransaction(cb)` (`#services/tenant_context`) — it runs the callback directly on the request transaction so reads/writes/locks stay on one connection (a separate `db.transaction()` can't see the request's uncommitted rows). Reads ride the request transaction too: the `start/tenant_scope` preload wraps every per-tenant model's `query()`. **Caveat**: when a user must be created *and* have an access token minted in the same request, create it on the committed `postgres_admin` connection first (the token provider runs on its own connection) — see `otp_controller` / `register_controller`. **Never make a request wait for a second pool connection while it holds its transaction**: with `pool.max` requests in flight every connection is held and the pool deadlocks until Knex's acquire timeout (`DB_POOL_ACQUIRE_TIMEOUT_MS`, 60 s; 5 s in `.env.test`). That is why bearer tokens are verified on the request transaction (`RequestAccessTokensProvider`, `#services/auth/access_tokens_provider`) and `last_used_at` is written at most once a minute per token, after the request has moved on; `tests/functional/auth/token_verify.spec.ts` fires twice `pool.max` concurrent requests to catch a regression.
- **Control-plane surface (Phase 5 brought forward)**: the platform endpoints have a full OpenAPI surface (`docs/api/reference/openapi/platform.v1.yaml`) and a generated SDK surface (`@raayti/sdk` `createPlatformClient` / `client.platform`). `check:api-docs` and the test-spec merge cover all three surfaces (storefront / admin / platform).

> Caveat: minting an access token for a user **created in the same request transaction** fails the token table's FK (the provider runs on its own connection and can't see the uncommitted user). Create such users on the admin connection (committed) before minting — see `otp_controller`.

## Seeding: system vs dev

Every seed row is one of two kinds, and the directory says which:

| Set | Where | Runs in | What it seeds |
| --- | --- | --- | --- |
| **SYSTEM** | `database/seed_modules/system/` (`SYSTEM_SEEDERS` in `system_seeder.ts`) | every env, incl. production, on every deploy | currencies, subscription plans (`starter` / `growth` / `scale`), the 31 IR provinces + fa/en names, and their ~1,200 cities (`iran_cities_seeder.ts`, child `regions` rows read by the address book's city picker). |
| **LOCAL-DEV** | `database/seed_modules/dev/` (`DEV_SEEDERS` in `dev_seeder.ts`) | `development` + `test` only | the `platform@raayti.dev` / `Passw0rd1!` operator, the aurora / mehr / kasra demo tenants with exactly one owner each (`admin@bulk.raayti.dev` for aurora, `admin@<slug>.raayti.dev` for the rest; the bulk seeder creates shoppers only), bulk catalogs/customers/orders, branding, kasra's overdue invoice. Also the per-tenant test fixtures (`foundation_seeder`, `attributes_seeder`) and the unwired demo extras (`coupons_demo_seeder`, `regional_demo_seeder`). |

- `node ace db:seed --connection=postgres_admin` runs `database/seeders/main_seeder.ts` — the system set always, the dev set only when `NODE_ENV` is `development` / `test`. Spin and `just seed` rely on this; local logins are unchanged.
- `node ace db:seed:system` runs only the system set (one transaction, any `NODE_ENV`) — the production entry point.
- Seed modules live outside `database/seeders/` on purpose: Lucid discovers that directory recursively and would run every module on its own, alphabetically. Never put a module there.
- Every dev seeder extends `DevOnlySeeder` (`dev/dev_only_seeder.ts`): Lucid's `static environment = ["development", "test"]` plus a constructor that throws under `NODE_ENV=production`, however it is reached (this also makes `db:bulk-seed` refuse in production).
- **System seeders** must be idempotent upserts, must never create tenants, users, operators, or demo data, and must never overwrite an operator-editable value — plans are insert-once on re-seed (only a `0` price is backfilled, and `is_default` is only claimed while no plan is the default).

**New seed data must be classified.** Ask: "does a fresh production database need this row to boot or provision a tenant?" Yes → system (and keep it idempotent and console-safe). Anything with a known password, a fake person, or a demo shop → dev. Per-tenant defaults belong in `TenantProvisioningService`, not in a seeder.

**Production bootstrap** (fresh database, in order):

```sh
node ace db:bootstrap-roles                          # once, as superuser: raayti_app + raayti_admin
node ace migration:run --connection=postgres_admin
node ace db:seed:system                              # re-run on every deploy; idempotent
node ace platform:operator:create --email=ops@… --name="…"   # prompts twice (or --generate prints once); 12+ chars, mixed classes
# then provision tenants from the platform console (or `node ace tenant:create <slug> …`)
```

`platform:operator:create` errors if the email exists; `--reset` rotates that operator's password and revokes its console tokens. There are no default credentials in any production path.

### Dev demo images (local only)

`node ace dev:demo-catalog-images` swaps the bulk demo catalog's placeholder images (`BULK-*` products) for real product photos from digikala.com, so the local storefront can be tested like a real shop. With `--realistic` it also overwrites each product's fa/en name, brand and price from the matched Digikala product.

**Boundaries — the photos belong to Digikala and the brands:**

- **Local development only.** The command refuses to run when `app.inProduction` or `NODE_ENV=production`. Never wire it into `MainSeeder`, the system or dev seed sets, CI, Docker images, spin bring-up, or any deploy. It is always a manual, opt-in step.
- **Nothing it fetches is ever committed.** Downloaded images and Digikala API JSON live in a cache outside the repo, by default `~/calibra-org/research/digikala-storefront/demo-cache/` (`--cache-dir` overrides it; a path inside the checkout is refused). The repo holds only the command and the category → search-term mapping (`app/services/dev_demo_catalog/category_terms.ts`). Tests use hand-written fixtures and sharp-generated images.
- **Polite and read-only.** Requests go one at a time, at least 1s apart (default 1.5s), through the shared adaptive fetcher (`app/services/dev_demo_catalog/fetcher.ts`, see "Dev demo shops" below). It sends anonymous GETs only (no login, cart or forms), skips a product when a request fails, and caches every response, so a re-run makes no network calls.

How it works: it reads the public search API the site itself uses (`api.digikala.com/discovery/api/v2/search?q=…`) with the product's leaf terms plus the brand. It keeps only hits whose title starts with the product type (`matcher.ts`) and prefers the same brand and model. Then it reads the product page (`api.digikala.com/product/v1/products/<id>/`) for the gallery, brand and price. The main image plus up to 3 gallery images go through the real media pipeline (`ingestFile` → WebP + variants under `tenants/<id>/media/…`) and replace the product's image links. Shared placeholder media is left in place. Demo media rows carry `attributes.dev_demo`, so a product that already has demo photos is skipped unless you pass `--refresh`. Digikala prices are already in Rial, so they are stored as-is (the list price becomes `regular_price`, and the selling price becomes `sale_price` when it is ≥3% lower). Variation prices scale by the same factor.

```sh
just ace 'dev:demo-catalog-images --tenant=aurora --dry-run'      # print planned matches, write nothing
just ace 'dev:demo-catalog-images --tenant=aurora'                # attach photos
just ace 'dev:demo-catalog-images --tenant=aurora --realistic'    # + names / brand / prices
just ace 'dev:demo-catalog-images --category=bk-headphones --limit=5 --refresh'
```

Products with no hit that passes the gates keep their placeholder; the run lists them as `unmatched`.

### Dev demo shops (local only)

`node ace dev:demo-shop --slug=<shop>` builds a **focused, realistic shop** from one department of a public Digikala-family site, so a real customer shop can be looked at end to end (storefront + admin): ~500 popular in-stock products with their real category tree, brands (logo + description), full galleries, descriptions + expert-review sections, grouped specifications, key features, warranty, colour / size variations with their own price, stock and photo, tags, and anonymized reviews with pros / cons, plus ~200 demo orders over the last 90 days. Same boundaries as the demo images above: **local only** (refuses `app.inProduction` / `NODE_ENV=production`, never wired into seeders, CI, Docker, spin or deploys), **nothing fetched is committed** (cache outside the checkout), **anonymous read-only GETs**, and **no WAF bypass**.

| Shop | Identity | Source department | Command |
| --- | --- | --- | --- |
| `electro` | ولتا / Volta — electronics, teal | digikala `electronic-devices` + phones | `dev:demo-shop --slug=electro` (provisions the tenant, owner `admin@electro.raayti.dev`) |
| `aurora` | آرورا — lighting, warm amber | digikala `light-brightness` | `dev:demo-shop --slug=aurora --replace-catalog` |
| `kasra` | کسری — fashion (men / women / kids), violet | digistyle.com `apparel` | `dev:demo-shop --slug=kasra --replace-catalog` |
| `mehr` | مهر — beauty & personal care, terracotta | digikala `personal-appliance` | `dev:demo-shop --slug=mehr --replace-catalog` |

Identities live in `app/services/dev_demo_shop/shops.ts`; the dev seeder (`demo_tenants_seeder.ts`) reads the same presets, so `just spin --purge` reproduces names, taglines, palettes and about texts (the catalog import stays a manual step). Once a tenant holds imported products (`DK-` / `DS-` SKUs), re-seeding no longer tops its bulk catalog back up. `--replace-catalog` first removes the tenant's `BULK-*` products with their orders, reviews, unused taxonomy and orphaned demo media (customers and admin logins stay). Another department works the same way without a preset: `dev:demo-shop --slug=homeware --category=home-and-kitchen --name="خانه نو"` (roots = the department's child categories).

**Two phases.** *Fetch* (`crawler.ts`) prefetches the roots' best-selling in-stock listing pages, picks each root's share of `--count` by review count (a root that runs out hands its share to the others), then pipelines several products at once: product JSON → reviews + Q&A + brand + every image in parallel. *Import* (`importer.ts`) writes the taxonomy in one transaction, then **one transaction per product** (a crash or a failed product leaves whole products only; a re-run skips existing SKUs — `--reimport` redoes them from the cache), then related links and orders.

**Fetcher** (`dev_demo_catalog/fetcher.ts`, shared with `dev:demo-catalog-images`): an API pool (`--concurrency` 4, token bucket `--rps` 3) and a CDN pool (`--image-concurrency` 8, no delay). A 429, 403, WAF HTML page, 503 or timeout halves that pool's concurrency and rate, honours `Retry-After`, backs off exponentially with jitter, and recovers after a streak of successes; 8 blocks in a row **halt** the run cleanly (exit 2, everything cached, re-run later). Measured 2026-11-29: 500 products in ~9 min at ~10–14 req/s, 0 blocks.

**Endpoints** (observed in headless Playwright as a guest): Digikala — `discovery/api/v1/category-container/<dept>`, `discovery/api/v2/categories/<code>/products?page=N&sort=7&has_selling_stock=1`, `product/v1/products/<id>/`, `v1/rate-review/products/<id>/?page=N&sort=newest` (20/page; `media_comments` carry title + pros/cons), `v1/product/<id>/questions/?page=N`, `v1/brands/<code>/`; images on `dkstatics-public.digikala.com`. Digistyle — `api.digistyle.com/discovery/api/digistyle/v1/categories/<code>/products`, `v1/products/<id>/`, `v1/products/<id>/rate-reviews/`, `v3/products/<id>/recommendations/` (used for related products). Digikala's recommendation endpoints answer 403/404 to guests, so related / upsell links there are derived from the same category.

**Archive.** Every raw body is kept in the cache (`api/{category,product,comments,questions,brand}/…`, digistyle under `digistyle/api/…`, images under `images/`), plus `shops/<slug>/manifest.json` listing per product what was fetched and the fetch statistics — data Raayti cannot hold yet is not lost.

**Reviewers are anonymized.** Author names are replaced by generated Persian names (deterministic per review id), emails by `reviewer-…@demo.raayti.invalid`; user ids, handles, avatars and seller names are never read; phone numbers, emails, URLs and long digit runs are cut out of the text and a review that was mostly personal data is dropped (`anonymize.ts`). Q&A is archived only (no Raayti model yet).

**What maps where.** Imported: fa/en title, slugs, brand (+logo/description), category path (linked at every level), gallery (12 by default, `--gallery`), description built from the intro + expert-review sections (text escaped, their images re-hosted, nothing external), key features → `product_translations.key_features`, warranty → `.warranty`, every spec row → `product_custom_attributes` with `group_name`, colour / size / other axes → global attributes + variations (colour terms carry `attributes.color_hex`, links use `color_swatch`), listing facets that the specs carry → filterable attributes, prices (Rial as-is; sale when ≥3% below list; timed special offers → `sale_ends_at`), demo stock (~8% out of stock), weight / dimensions from specs, tags, reviews (rating, title, body, pros, cons, verified buyer, date, approved), helpful / not-helpful tallies → real `product_review_votes` rows by the shop's demo customers (capped at the roster, the counters recomputed from the rows — never copied), related → cross-sells / upsells. Kept in `products.attributes.dev_demo_shop` only: rating average + distribution, badges, video URLs, SEO title / description, last-month minimum price, comment / question totals, size-guide flag. Archived only: Q&A, review photos, review intent stats, seller offers, insurance, shipping hints, price chart.

```sh
just ace 'dev:demo-shop --slug=electro --dry-run'          # category split + source counts, writes nothing
just ace 'dev:demo-shop --slug=electro'                    # fetch (or reuse the cache) + import + orders
just ace 'dev:demo-shop --slug=aurora --replace-catalog'   # swap the bulk catalog for the lighting shop
just ace 'dev:demo-shop --slug=kasra --fetch-only --rps=2' # archive only, gentler
just ace 'dev:demo-shop --slug=electro --reimport --skip-orders'
just ace 'dev:demo-shop --slug=electro --votes-only'       # (re)seed review votes from the cache for already-imported reviews
```

### Demo banners (local only)

`node ace dev:demo-banners --slug=<shop>` (or `--all`, `--replace`) gives a demo shop a curated home: five `home_hero` banners (desktop 1800×500 + mobile 1200×600 artwork; one uses overlay copy instead of baked text, one is scheduled for next month) and four `home_promo` tiles (900×450). The artwork is composed locally with sharp (`app/services/dev_demo_shop/banner_art.ts`) from the shop's own product photos, its brand accent and Persian headlines — never copied from the source marketplace — and ingested through the media pipeline (rows carry `attributes.dev_demo_banner`). `dev:demo-shop` runs it after an import and the dev seeder after seeding the demo tenants (skipped under Japa), so a fresh spin or a rebuilt shop opens on banners; a shop that already has banners keeps them unless `--replace`.

## Merchandising banners

Named placements (`home_hero` carousel, `home_promo` grid) are a code registry (`app/services/merchandising/placements.ts`: layout, capacity, recommended desktop/mobile artwork size) — adding one is an entry there plus the storefront section that renders it, no migration. `banners` + `banner_translations` (tenant-scoped, FORCE RLS) hold the merchant's ordered banners: desktop artwork (required), optional mobile artwork, link (shop path or absolute http(s) URL), active flag, optional `starts_at` / `ends_at` window (end exclusive), per-locale alt text and optional title / subtitle / CTA. Admin: `GET /admin/banner-placements`, `GET|POST /admin/banners`, `GET|PATCH|DELETE /admin/banners/:id`, `POST /admin/banners/reorder` (audited; a no-op PATCH or reorder writes nothing). Storefront: `GET /storefront/placements` returns every placement with its live banners and ORIGINAL artwork URLs + sizes (never the `thumbnail` variant); enabled banners are cached per tenant + locale (`CacheTags.storefrontBanners`, busted by every admin write) and the schedule is applied per request.

## Admin product picker search

`GET /api/v1/admin/products/picker` (`#services/catalog/product_picker`, `AdminProductPickerController`) is the admin's product search: Postgres, the query and every field folded with the `@raayti/links` table (`translate()`), every word must match the fa / en names and slugs, SKU / GTIN, versions' SKU / GTIN, brand or category names (or the whole query without spaces matches a name). Ranked in SQL: exact code → code prefix → name prefix → name-word prefix → name contains → code contains → rest, then published, in stock, 90-day sales, shorter name. No match → one retry at edit distance one (LIKE patterns per word ≥ 4 letters, `meta.fuzzy`). Empty `q` suggests best-sellers; `ids=` describes a saved selection in order (trashed included). Not a TableView on purpose (relevance order). `GET /products/:id/picker-variations` lists versions with term labels for order lines. Tests: `tests/functional/admin/catalog/product_picker.spec.ts`, `tests/unit/services/product_picker.spec.ts`.

## Links (the link picker)

Structured links (`@raayti/links`, see `packages/links/AGENTS.md`) are searched, resolved and tenant-checked through the server kind registry in `app/services/links/link_kinds.ts` (`SERVER_LINK_KINDS`: per kind `search` / `suggest` / `resolve` / `lookup`) and `link_service.ts`. Endpoints: `GET /api/v1/admin/links/search?q=&kinds=&parent=&limit=` and `GET /api/v1/admin/links/resolve?refs=kind:id,…&path=…`, plus the same controller under `/api/v1/composer/links/*` for the editor BFF. Search is Postgres today: names are folded with `translate()` from the same table the browser ranks with (`SEARCH_FOLD`), every word must match, and candidates are ranked across kinds with `rankTargets`; a Meilisearch product search can replace `product.search` alone. The Composer's `RefResolver.links` (`linkStates`) rejects foreign / unknown targets and warns on unpublished ones; `resolveRefs` returns `refs.links` (slug + label per locale) for rendering. Legacy banners keep their structured link in `banners.link` (backfilled from `link_url` by `1750025000000_structured_banner_links`); `/storefront/placements` serves the resolved, localized URL as `link_url` (`merchandising/banner_links.ts`).

## Storefront templates

`#services/storefront_templates` is the API's registry of the templates a shop can render with (`tenants.template_key`): the keys (in display order), each one's feature lines, the admin screenshot path (`apps/admin/public/template-previews/<key>.webp`), `DEFAULT_STOREFRONT_TEMPLATE` (`bazaar`: what `TenantProvisioningService` gives a new shop and the console preselects), and `composable` derived from the Composer manifests. Names, pitches and feature lines are translated in `resources/lang/*/messages.json` → `templates.*`. `tests/unit/storefront/storefront_templates.spec.ts` keeps it equal to the web's `TEMPLATES` (read as source), the manifests and the screenshots. `TEMPLATE_KEYS` (the web's allow-list, same rules) narrows what can be picked and `TEMPLATE_PREVIEW=1` mirrors the web's production preview switch.

- `GET /api/v1/admin/storefront/templates` (owner): the localized registry, the current key and a `preview_url` per card (`<shop>/?template=<key>`, `?template=` on the current one to clear a preview; `null` when previews are off).
- `PUT /api/v1/admin/storefront/template` `{ template_key }` (owner, `admin_writes` limiter): 422 for a key outside the registry, a no-op (no write, audit or bust) when unchanged; otherwise it writes the tenant row on the request transaction, audits `storefront.template.update` (`{ from, to }`) and busts like the console PATCH (`invalidateTenantResolution` after commit + `CacheInvalidation.tenantChanged` → `t:{slug}` purge). Designs are per tenant × template, so switching back restores the saved one.
- `GET /api/v1/platform/templates`: the console's template select; the platform tenant create / PATCH validate `template_key` against the same registry.

## Storefront Composer (designs, editor sessions)

The on-site storefront customizer's backend (spec: [`apps/web/docs/composer.md`](../web/docs/composer.md)). The rules (manifests, field kinds, validator, commands) are the workspace package [`@raayti/composer`](../../packages/composer), built to `dist` (the API imports it at runtime: `pnpm --filter @raayti/composer build` after a change; turbo's `^build` does it in CI).

- **Tables** (migration `1750014000000`, all FORCE RLS): `storefront_designs` (one private DRAFT per tenant × template: the whole document, `draft_revision`, canonical `draft_hash`, `published_version_id`), `storefront_design_versions` (append-only published snapshots, numbered; a rollback is a `restore` version), `composer_handoff_tokens` (sha256 only, 60 s, single use), `composer_sessions` (sha256 only, 60 min idle / 8 h absolute, revocable), `composer_locks` (soft lock per tenant × template, live while the heartbeat is < 60 s). (`user_permissions` was dropped by `1750020000000_owners_only`.)
- **Who may edit.** Any owner of the shop (see "Owners only" above) — there is no design permission. `/auth/me` returns `is_shop_owner`; `ComposerUser` is `{ id, name }`; `ComposerStatus` has no `can_design`.
- **Entry.** `POST /admin/composer/handoff { page }` (any owner, 10/min/owner, audited `composer.handoff.mint`) → `{ start_url: <shopUrlFor(slug)>/__editor/start?t=cht_…, expires_at }` (`SHOP_URL_TEMPLATE` env, else `https://{slug}.<SHOP_DOMAIN_SUFFIX>`). The shop exchanges it with `POST /composer/sessions { token }` (public, 10/min/IP; unknown → 404, spent / expired → 410; re-checks that the user owns this shop; audited `composer.session.start`).
- **Editor surface** (`start/routes/composer.ts`, `composerSession` middleware, kept off `ctx.auth` like `platformAuth`): `X-Raayti-Editor` → session in THIS tenant → user still a live owner of this shop (else all their sessions are revoked with reason `user_disabled`, committed outside the rolled-back request, and 403) → idle expiry rolls; `ctx.composer = { session, user }`; every response `no-store`. Routes: `GET|DELETE /composer/session`, `GET|PUT /composer/design`, `POST /composer/design/discard`, `POST /composer/publish`, `GET /composer/versions` (TableView), `GET /composer/versions/:id`, `POST /composer/versions/:id/restore`, `POST|DELETE /composer/lock`, `POST /composer/lock/heartbeat|takeover`, `GET /composer/pickers/{collections,categories}`, `GET /composer/samples`, `GET|POST /composer/media` (the admin media pipeline), `POST /composer/seals/parse` (`{ provider, input }`: reads only a trust seal's identifiers out of a pasted official snippet with `parseSealSnippet`, never stores or echoes the text; 422 `E_SEAL_UNRECOGNIZED`; write limiter). Writes need `X-Composer-Tab` holding the lock (`requireLock()`: taken over → 409 `E_COMPOSER_LOCK_LOST` + holder, none → 423 `E_COMPOSER_NO_LOCK`) and the current `base_revision` (409 `E_COMPOSER_STALE`), then full `validateDesign()` with `apiRefResolver` (422 `E_COMPOSER_INVALID` + `{ code, path }` issues, 413 over 256 KB). Same canonical document = no revision bump, no audit. Limiters: `composer_writes` 120/min/session, `composer_publish` 10/min/session, `composer_heartbeat` 12/min/session (never keyed on the client-chosen tab id), `composer_media` 30/min/session for uploads. Admin sign-out, password change (when other devices are signed out) and password reset revoke the user's editor sessions; deleting an owner deletes their sessions with the account.
- **Design schema 2 (the site-wide footer).** Documents carry `site` (zones every storefront page shows: the bazaar footer). A schema-1 write is upgraded before validation; migration `1750031000000_composer_design_site_scope` rewrote every stored draft and version (default footer + recomputed hashes, so unchanged drafts still equal their published version). The audit summary of a save carries `site: true` when the footer changed. Footer settings are validated by the package (phones, email, social handles per network, seal identifiers per provider, structured links checked against this shop by `apiRefResolver.links`).
- **Publish** (`#services/composer/design_service#publishDocument`): new numbered version (identical republish = no-op), `published_version_id`, theme projected into the public `branding` settings (`#services/composer/theme_projection`, owned by the theme builder), `CacheInvalidation.designPublished` (busts `storefrontDesign` + `storefrontTenant`). Restore = publish a copy (`source: restore`, `restored_from_id`) + reset the draft. Audit actions: `composer.handoff.mint`, `composer.session.start|end`, `composer.draft.save|discard` (summary only: revision, pages, theme), `composer.publish`, `composer.restore`, `composer.lock.takeover` (`entity_kind: storefront_design`).
- **Shoppers.** `GET /storefront/design?template=` → the PUBLISHED document only (`data: null` when never published or not composable: the web renders the default composition) with refs resolved per locale (`ResolvedRefs`: media url/size, collection/category slug + title). Cached `CacheKeys.storefront.design(tenant, template, locale)` / tag `CacheTags.storefrontDesign` (30 min, grace 24 h; also busted by `collectionsChanged` / `taxonomyChanged`); slide schedules and missing artwork are filtered per request after the cache read (`applySchedules`).
- **Tests:** `tests/functional/composer/*.spec.ts` (`#tests/helpers/composer`: `useTemplate("bazaar")`, `createOwner({ name })`, `startSession()`, `tab(client, session)` with the editor + tab headers, `readyToWrite()`).

## Pages (merchant content pages)

Content pages (About, Contact, FAQ, policies, landing pages; spec [`apps/web/docs/pages.md`](../web/docs/pages.md)). The body is a Composer `PageDocument` on the page's own row; theme and footer come from the design.

- **Tables** (migration `1750032000000`, FORCE RLS): `shop_pages` (current slug decoded + normalized, `visible`, `template_key`, `preset`, `noindex`, `og_image_id`, the draft + `draft_revision` + `draft_hash`, `published_version_id` / `published_at`, `scheduled_publish_at` + `scheduled_document` + `scheduled_by`, soft `deleted_at`), `shop_page_translations` (title + SEO per locale; `fa` always), `shop_page_slugs` (every slug a page has had, current included, `unique (tenant_id, slug)`: old slugs redirect, at most 10 per page), `shop_page_versions` (append-only, `source` publish / restore / schedule; `has_en` / `has_slide_windows` computed at publish). Children reference `(tenant_id, page_id) → shop_pages (tenant_id, id)`, and the version pointers (`published_version_id`, `restored_from_id`) reference `(tenant_id, page_id, id)` (migration `1750033000000`), so another shop's — or another page's — row can never be attached. A page is **live** iff visible, published once and not trashed; `ShopPage.displayStatus` derives trashed → scheduled → draft → hidden → published.
- **Services** (`app/services/pages/`): `page_service` (create from a preset — Persian copy, English only with an English title —, slug rules via `@raayti/links`, rename + history cap, meta updates with no-op detection, visibility, trash / restore, `references` (a `jsonb_path_exists` over the main draft + live design and every other non-trashed page's draft + live version), permanent delete only when trashed AND unreferenced, duplicate, the recommended bundle); `page_design_service` (validation with the main draft's site ids reserved and the stored draft's links tolerated, publish rules: Persian title + `publishIssues` for the title locales, first publish shows the page); `published_pages` (index / page / sitemap loaders); `scheduled_publish` (`pages-publish` job, every minute, `postgres_admin` scan + `withJobTenantContext`). Unique violations (`23505`) map to 422 `E_PAGE_SLUG_TAKEN`.
- **Routes**: admin `GET|POST /admin/pages`, `GET /admin/pages/{counts,presets,slug-check}`, `POST /admin/pages/recommended`, `GET|PATCH|DELETE /admin/pages/:id`, `POST /admin/pages/:id/{visibility,duplicate,restore}`, `DELETE /admin/pages/:id/permanent`, `GET /admin/pages/:id/references`; editor `GET|POST /composer/pages`, `GET|PUT /composer/pages/:id/design`, `POST …/design/discard`, `POST …/publish` (`show`, `design_base_revision` = design + page in one transaction, `publish_at`), `DELETE …/schedule`, `GET …/versions[/:versionId]`, `POST …/versions/:versionId/restore`; public `GET /storefront/pages/{index,sitemap,:id}` (lazy-tenant; with `STOREFRONT_REVALIDATE_SECRET` set the index answers only the proxy's signed request, `x-raayti-pages-index`). Scheduling: at most a year ahead, the page alone (`design_base_revision` + `publish_at` = 422 `E_PAGE_SCHEDULE_WITH_DESIGN`), `show` kept as `scheduled_show`; the job isolates each page (a failure is logged, one still failing an hour late loses its schedule) and audits `composer.page.publish` with `source: schedule`; cancelling is `composer.page.unschedule`. The handoff accepts `page:<id>`. Errors: `E_PAGES_LIMIT` (200 per shop), `E_PAGE_SLUG_INVALID` / `E_PAGE_SLUG_TAKEN` / `E_PAGE_MEDIA_NOT_FOUND` (422, VineJS shape: `rule` + `field`), `E_PAGE_NEVER_PUBLISHED` / `E_PAGE_NOT_TRASHED` / `E_PAGE_REFERENCED` (+ `references`) / `E_PAGE_TRASHED` (409), `E_PAGE_NOT_FOUND` (404), `E_PAGE_NOT_PUBLISHABLE` (+ `issues`) / `E_PAGE_TITLE_REQUIRED` (422). Audit `entity_kind: shop_page` (`pages.*`, `composer.page.*`).
- **Referential safety**: the `shop_page` link kind resolves trashed pages as `published: false` (a warning, never a failed save); both design services pass `tolerateMissingLinks = linkRefKeys(storedDraft)`, so a row deleted under a draft is `link_missing`, not 422.
- **Caching**: tags `storefrontPageIndex` (→ web `pages`: slug or liveness), `storefrontPage(id)` (→ `page:{id}`), `storefrontPageRefs` (→ `pagerefs`: every page payload), `storefrontSitemap` (→ `sitemap`). `CacheInvalidation.pagePublished` (page + sitemap; + index, design, banners, pagerefs when liveness changed), `pagesChanged(ids, { linkAffecting })` (SEO-only: page + sitemap; slug / title / visibility / trash / restore / delete: + index, design, banners, pagerefs), `refsChanged` (design + pagerefs; taxonomy / collections / media helpers use the same list), `storeAddressChanged` (General settings address → pagerefs). The public page loader never caches a `null`: the controller checks the cached index first. Slide windows on live pages are swept every minute (`boundaries.ts` → `page:{id}`). Public payloads are built field by field (no draft, hash, schedule or actor): `refs.links` leave out targets shoppers cannot open (`resolveRefs(…, { publicOnly: true })`, design too), `business_address` is sent only when a shown contact section shows the address, and `has_en` needs an English title AND English copy in the live version.
- **Tests**: `tests/functional/pages/admin_pages.spec.ts`, `tests/functional/composer/pages.spec.ts`, `tests/functional/storefront/pages.spec.ts` (`#tests/helpers/pages`).

## Payments: provider contract, engine, mock PSP

Redirect PSPs (the Iranian norm: create → hosted page → browser callback → verify) are split in two:

- **Provider** (`app/services/payments/providers/<code>_provider.ts`) — ONLY the PSP's wire protocol, implementing `PspProvider` from [`app/services/payments/psp_provider.ts`](app/services/payments/psp_provider.ts): `createPayment`, `parseCallback`, `verifyPayment`, optional `refund` / `inquire` / `parseWebhook`, plus `metadata` (code, fa/en name, `status: "stub" | "live"`, `devOnly`, amount unit, capabilities, admin settings schema, optional webhook signature header + secret env key).
- **Engine** — everything else. `RedirectPspAdapter` (`app/services/payments/redirect_psp_adapter.ts`) converts the locked Rial amount to the provider unit (exact or refused), maps transport errors (`PspTransportError` from `createPspHttpClient`: timeouts/DNS/5xx, retried for verify/inquiry) and verify statuses onto stable error codes, and redacts secrets from stored payloads. `PaymentService` owns attempt rows, the callback idempotency ledger, `FOR UPDATE` locking, order transitions (stock reserve/release via the state machine), HMAC webhooks, metrics and reconcile. `PaymentUrls` builds per-tenant callback/webhook/return URLs (`?tenant=<slug>` is appended so a shared host still resolves the tenant). Reason codes are translated in `resources/lang/{fa,en}/payments.json`.

Key engine rules: a verify that times out or answers "pending" **never fails** a payment — the attempt stays `awaiting_callback` and `payments:reconcile` finishes it; `already_verified` from the PSP counts as paid; an amount echoed back different from the locked attempt amount is `amount_mismatch` (order failed, Sentry error); a NOK callback is never verified; **sandbox mode is refused in production** (`isSandbox(settings)` → init fails with `gateway_sandbox_in_production` before any HTTP call — a sandbox "paid" would ship an unpaid order).

**Refunds** (`PaymentService.refund`, called by `RefundService` with the key `refund-<order_refunds.id>`): every successful PSP refund lands in the attempt's `gateway_payload.refunds` ledger; a key already on the ledger returns the recorded refund without calling the PSP (retries never double-refund); the ledger sum bounds partial refunds (`refund_exceeds_captured`); gateways without `partialRefunds` refuse anything but the full amount (`partial_refunds_unsupported`); the attempt flips to `refunded` when the ledger covers the captured amount. Providers receive `capturedAmount`, `refundedAmount` and `idempotencyKey`, and return a stable `errorCode` (`refund_window_expired`, `refund_requires_access_token`, `refund_unauthorized`, …) translated under `payments.reasons.*`.

### PSP status

Verified against the real sandboxes on 2026-11-29 — raw responses, fixed mismatches and the live-merchant checklist are in [`docs/payments/psp-sandbox-results.md`](../../docs/payments/psp-sandbox-results.md); the recorded bodies are the fixtures in `tests/helpers/psp_sandbox_recordings.ts`.

| PSP | Status | Sandbox | Refunds | Notes |
| --- | --- | --- | --- | --- |
| ZarinPal | live | `sandbox: true` → `sandbox.zarinpal.com`, any UUID merchant | full within 30 min via `reverse.json` (sandbox-verified); partial / later via GraphQL `AddRefund` (needs `access_token`; **no sandbox — unverified**) | errors come as HTTP 401/422 with `data: {}` |
| Zibal | live | `sandbox: true` → test merchant `zibal` | none (separate Zibal service) | sandbox verify returns `refNumber: null` → reference falls back to `trackId` |
| Pay.ir | stub | `sandbox: true` → `api: "test"` | none | `pay.ir` does not resolve outside Iran — run the check from an Iranian network |
| IDPay | stub | `sandbox: true` → `X-SANDBOX: 1` (real key still needed) | none | API TLS certificate expired 2025-05-27; service suspended |
| NextPay | stub | none | full within 20 min (`refund_request: yes_money_back`) | no public test key — needs a real-money round trip |

Round-trip a sandbox (real network; never in CI — the Japa twin `tests/unit/payments/psp_sandbox_live.spec.ts` only runs with `PSP_SANDBOX_LIVE=1`):

```sh
node ace payments:sandbox-check zarinpal --refund     # request → headless pay → verify ×2 → inquiry → reverse ×2
node ace payments:sandbox-check zibal --outcome=cancel
node ace payments:sandbox-check nextpay --api-key=…   # real money; idpay likewise needs --api-key
```

Exit `0` passed, `1` mapping mismatch, `2` blocked; `--json` prints the full report.

### Adding a payment provider

1. **Implement the contract.** Copy [`providers/zarinpal_provider.ts`](app/services/payments/providers/zarinpal_provider.ts) (the reference implementation) or [`providers/zibal_provider.ts`](app/services/payments/providers/zibal_provider.ts) (a non-ZarinPal dialect). If the PSP has a sandbox, add a `sandbox` boolean setting and implement `isSandbox(settings)` so production refuses it. Do every HTTP call through `ctx.http.postJson(url, body, { idempotent })` — never raw `fetch` — and read settings with `readSetting()`. Return business outcomes; don't throw for "declined".
2. **Map statuses.** `verifyPayment` → `paid | already_verified | pending | amount_mismatch | failed | not_found | error` with `referenceId` (required for paid) and `cardPanMasked`. `inquire` (if the PSP has one) → `paid | verified | pending | failed | reversed | not_found` — reconcile uses it to avoid verifying a payment the shopper is still completing. `parseCallback` reads the token + OK flag from the return hop and never throws.
3. **Declare metadata.** `amountUnit` (`rial` / `toman`; override per merchant via an `amountUnit(settings)` method), `capabilities`, and the `settings` schema — the admin form renders it automatically (`secret` fields are masked on read).
4. **Register it** — one line in `createPaymentAdapterRegistry()` (`app/services/payment_adapter_registry.ts`): `registry.registerPspProvider(myProvider)`. No seeder or migration: the admin gateway list creates the tenant's row (disabled) on first load.
5. **Test it.** Copy the wire-mapping specs in `tests/unit/payments/psp_providers.spec.ts` (fake `PspHttpClient`, one row per PSP code). If the PSP's dialect can be served by the mock, add it there and reuse `tests/functional/payments/mock_psp_flow.spec.ts`.
6. **Go live.** Teach `app/services/payments/sandbox_check.ts` the PSP (settings + headless hosted-page driver if the sandbox allows it), run `node ace payments:sandbox-check <code>`, record the raw responses as fixtures + in `docs/payments/psp-sandbox-results.md`, then flip `metadata.status` to `"live"` in the same PR — only if the round trip passed end to end. Until then the admin can store credentials but cannot enable it.

### The mock PSP (dev/test only)

`/__mock/psp/*` is a fake PSP hosted by the API itself, speaking the ZarinPal v4 dialect (`pg/v4/payment/{request,verify,inquiry}.json`, `pg/StartPay/:authority`) plus a `refund.json` extension. It keeps payments in memory and is reached by the `mock` provider (which **extends** `ZarinpalProvider`) over real HTTP via a configurable base URL — exactly like a real PSP. Neither the routes (`shouldMountMockPsp`) nor the provider (`devOnly`) exist when `app.inProduction`.

- **Hosted page** (Persian RTL, "درگاه آزمایشی"): merchant name, amount in rial + toman, order number, expiry countdown, and outcomes — success, user cancelled, insufficient funds, card blocked, wrong PIN/OTP (all `Status=NOK`), bank timeout (captured, **no callback** → reconcile must find it), duplicate callback (delivered server-side once, then by the browser), delayed settlement (verify answers "still settling" `-60` for N seconds).
- **Verify semantics**: first → `100` + `ref_id` + masked PAN; again → `101`; wrong amount → `-50`; unpaid/failed/expired → `-51`; unknown authority → `-54`.
- **Gateway settings** (admin → Payments → درگاه آزمایشی): `api_base_url` (empty = this API), `amount_unit`, `failure_mode` (`request_5xx`, `request_timeout`, `verify_5xx`, `verify_timeout`, `inquiry_5xx`, `refund_5xx`), `latency_ms`, `timeout_ms`, `expiry_minutes`, `webhook_enabled` (signed `X-Mock-PSP-Signature` POST to `/api/v1/payment/webhook/mock`; secret `PAYMENT_WEBHOOK_SECRET_MOCK`, dev fallback built in).
- **Dev return pages**: with empty `checkout_return_url_*` settings, non-production shoppers land on `/__mock/shop/checkout/{success,failed}` (Persian, order number + translated reason).
- **Debug**: `GET /__mock/psp/_debug/payments[/:authority]`.

Drive the whole flow against a running API:

```sh
node ace payments:simulate --tenant=aurora                        # prints the mock page URL; click an outcome in the browser
node ace payments:simulate --tenant=aurora --outcome=success      # headless: page → callback → report order/attempts/stock
node ace payments:simulate --tenant=aurora --outcome=bank_timeout # then reconciles and shows the auto-verify
node ace payments:reconcile --window=0                            # verify/fail every stranded attempt now (--dry-run lists only)
```

`payments:simulate` enables the tenant's `mock` gateway if needed and uses `--api-url` (default `http://<HOST>:<PORT>`).

## Common commands

```sh
# Multi-tenancy
node ace db:bootstrap-roles             # create raayti_app + raayti_admin (once, superuser)
node ace tenant:create <slug> --owner-email=… --owner-password=…
just migrate                            # bootstrap-roles + migration:run --connection=postgres_admin
just seed                               # db:seed --connection=postgres_admin (system + dev: 3 demo tenants, dev operator)
node ace db:seed:system                 # system reference data only — production bootstrap / every deploy
node ace platform:operator:create --email=… [--name=…] [--generate] [--reset]   # console operator; no default creds

# Dev infra (Postgres + pgAdmin in docker)
just db-up                              # block until db is healthy
just db-down                            # stop (volumes persist)
just db-reset                           # nuke volumes + re-migrate
just db-shell                           # psql inside the db container
just db-logs                            # tail postgres logs

# Dev servers (host)
just up                                 # db + migrate + web + admin + api (turbo, parallel)
just up-api                             # db + migrate + api only
pnpm --filter @raayti/api dev          # api only (node ace serve --hmr)

# Lucid + Ace
just migrate                            # node ace migration:run
just migrate-rollback                   # node ace migration:rollback
just seed                               # node ace db:seed (MainSeeder — system set, plus the dev demo set outside production)
just ace 'db:bulk-seed'                 # ~100k products / 500k users + 20 admins / ~100k orders (derived from --users at 20%); idempotent, opt-in
just ace 'db:bulk-seed --reset'         # wipe just the bulk dataset and re-seed
node ace db:bulk-seed --connection=postgres_admin --tenants=2   # seed N tenants (reuse oldest, provision more); per-tenant rows + numbering; run on the admin (BYPASSRLS) connection
just ace 'make:controller orders'       # scaffold a controller
just ace 'make:model Order -m'          # model + migration in one go
just ace 'make:validator order'         # VineJS schema
just ace 'make:transformer order'       # BaseTransformer<Order> stub

# Verification
pnpm --filter @raayti/api typecheck    # tsc --noEmit
pnpm --filter @raayti/api test         # full Japa suite (unit + functional)
just lint                               # oxlint + sherif

# Spec / route drift detection
just docs-check                         # bundle OpenAPI specs + node ace check:api-docs
node ace check:api-docs                 # diff registered routes against the bundled spec
node ace check:api-docs --update-known-drift  # rewrite .check-api-docs-known-drift.json
```

## Deals and collections (merchandising)

- **Deals** (`deals`, tenant FORCE RLS): a product (or one variation) at its own `deal_price` (Rial) inside `[starts_at, ends_at)`, optional `quantity_cap` / `quantity_sold`, optional `per_order_limit`, drag-and-drop `position`, `is_active`. Pure rules in `#services/merchandising/deal_rules` (`dealStatus`: inactive → ended → sold_out → scheduled → live; `pickDeal`: a variation's own deal beats the product-wide one; cards take the product-wide, else the cheapest variation deal).
- **Price precedence lives in `resolvePrice()` only**: live deal → live sale → regular. Every money path preloads the not-yet-over deals with `.preload("deals", preloadDeals)` (cart, cart view, coupons, order factory incl. the finalize drift check, catalog). A path that forgets the preload silently prices without deals — add it. Listing SQL (`CURRENT_PRICE_SQL`, `ON_SALE_SQL`, `DISCOUNT_PERCENT_SQL`, `HAS_LIVE_DEAL_SQL` in `#services/merchandising/catalog_sql`) mirrors the resolver for filters and sorts (`deal=live`, `min_discount`, `sort=discount|deal|deal_ending`).
- **Cap and limit**: the cart refuses a quantity above the live deal's per-order limit (`E_DEAL_ORDER_LIMIT`) or its remaining allocation (`E_DEAL_REMAINING`), both with `limit`; cart lines expose `deal_limit`. At submit, the finalizer stamps `order_line_items.deal_id`, and the `reserve_stock` effect moves the counter with one conditional `UPDATE … WHERE quantity_sold + n <= quantity_cap` (row lock; never past the cap — a race loser gets `409 E_DEAL_SOLD_OUT` and the whole submit rolls back); `restore_stock` (cancel, failed / expired payment) gives the units back, and the pay-link retry reserves again. A line captured at the deal price whose deal then sold out or ended is **repriced** (`current_price` ≠ `price`) and submit answers `409 E_PRICE_CHANGED` until the shopper takes the new price — the captured price is never silently honoured after the deal is gone.
- **Collections** (`collections` + `collection_translations` + `collection_products`): `manual` (ordered items) or `rule` (`CollectionRules`, evaluated by `#services/merchandising/collection_rules` on the listing's SQL). Public ones are `GET /collections/{slug}` + `GET /products?collection=<slug>`; `show_on_home` ones feed `GET /storefront/home-collections`.
- **Fallbacks**: the `merchandising` settings group (`deals_fallback`, `collections_fallback`, default on) — with nothing curated live, the deals block serves today's on-sale products and the home keeps its automatic picks. The flag is part of the cache key, so flipping it never serves the other answer.
- **Caching**: deals block 60s + `merchandisingDeals` tag; product detail TTL shrinks to the next deal start / end; every deal write and every order that moves a counter calls `CacheInvalidation.dealsChanged`, every collection write `collectionsChanged`.
- **Demo data (local only)**: `node ace dev:demo-merchandising --tenant=electro` replaces the shop's deals and the demo collections (capped / nearly sold out / scheduled-tomorrow deals, one hand-picked and two rule collections).

## Messaging (SMS + email)

Every outbound shopper/merchant message — OTP, order placed / paid / shipped / cancelled / refunded, password reset, account invite, owner new-order — goes through one engine: `messagingService.enqueue()` (`#services/messaging/messaging_service`).

- **Outbox + ledger**: one `message_deliveries` row per (message, channel), tenant-scoped with FORCE RLS. Status `queued → sent → delivered | failed`, or `suppressed` (rate limit, mail disabled). The full recipient is stored for retries; every API surface masks it. Secrets (OTP code, reset link) live only in the encrypted `secret_payload` and are wiped once the row is terminal. `idempotency_key` is unique per (tenant, channel), so replayed events never send twice.
- **After-commit dispatch**: `enqueue` writes the row on the request transaction and dispatches `SendMessageJob` (`messages` queue) only after that transaction commits — a rolled-back request never texts anyone, and the worker never races an uncommitted row.
- **Retries are the engine's, not the queue's**: retryable provider errors (5xx, timeout, network, 429) re-queue the row with backoff (`messagingConfig.retryDelaysMs`, 30s → 2m → 10m, 4 attempts); auth / credit / bad-recipient errors fail at once. Every attempt is visible on the row.
- **Templates** live in `#services/messaging/templates` (fa + en, SMS text, optional provider template + tokens, RTL/LTR email on `app/mails/_layout.ts`). Phones are normalised once in `#services/messaging/phone` (Persian/Arabic digits, `+98` / `0098` / `98` / bare `9…` → `09xxxxxxxxx`).
- **Toggles**: the `notifications` settings group (`<type>_<channel>` booleans + the quiet-hours keys), editable in the admin under Settings → Notifications (SMS / Email tabs, `?tab=sms|email`). OTP / reset / invite are `alwaysOn`. Owner new-order email is opt-in.
- **Quiet hours** (`#services/messaging/quiet_hours`): per shop, default ON 22:00–08:00 **Tehran time** (`notifications.quiet_hours_enabled|_start|_end`). A template opts in with `holdInQuietHours: true` (order placed/paid/shipped/cancelled/refunded, owner new-order); OTP, password reset and invites are `false` and are never held, and email is never held. A held SMS is written `queued` with `scheduled_for` = the window end and dispatched with the queue's delayed dispatch (`.in(ms)`, persisted in `queue_jobs` under the database driver); the send job refuses to deliver before `scheduled_for` (re-sleeps on an early wake), and the `messages-sweep` schedule (every 10 min, `MessagesSweepJob` → `messagingService.sweepOverdue()`) re-dispatches any `queued` row >5 min past due, so a hold survives a lost job / restart — the state is the row, not memory. Windows may cross midnight (`[start, end)`; `start == end` never holds). Iran has had a fixed UTC+03:30 with no DST since 2022 (tzdata 2022b+); we keep the IANA `Asia/Tehran` zone and `tests/unit/services/quiet_hours.spec.ts` pins the offset so a stale ICU fails CI. Tests pin the decision clock (`messagingConfig.clock`) to noon Tehran in `tests/bootstrap.ts`; the admin Sent messages page shows "held until HH:MM".
- **Per-shop SMS accounts** (`#services/messaging/sms_account`): a shop can connect its own `kavenegar` / `smsir` / `ghasedak` account (admin: Settings → Notifications → SMS; API `GET|PATCH /api/v1/admin/settings/sms`, `POST /api/v1/admin/settings/sms/test`). Storage is the tenant `sms` settings group: `driver`, `api_key` (**encrypted** with the app `encryption` service — chacha20 keyed by `APP_KEY`, the same mechanism as `secret_payload`; note payment-gateway secrets are stored in plain JSONB and only masked on read, so they were not a pattern to copy), `from_number`, `template_otp`. `resolveSmsAccount()` is called per delivery inside the row's tenant context: own driver + key → that account with the shop's line/template only (never `SMS_FROM` / `SMS_TEMPLATE_OTP`, they belong to another account); otherwise the platform account with the shop's line/template overriding the env. Each row records `sms_account` (`platform` | `shop`). The key reads back as `********`, a PATCH echoing the mask keeps it, `driver: null` disconnects and forgets it, and an undecryptable key (rotated `APP_KEY`) falls back to the platform account. The test send is synchronous (no outbox row), audited, and limited by `smsTestLimiter` (5 / 10 min / shop); provider rejections come back as data (`ok: false`, `error.kind`).
- **Delivery-report scoping**: `/api/v1/webhooks/sms/:provider?token=` accepts `SMS_WEBHOOK_TOKEN` (platform account; required when set) or a per-shop token `s<tenantId>.<HMAC-SHA256(APP_KEY)>` (`shopWebhookToken`, derived — nothing stored, rotates with `APP_KEY`; the admin shows the full URL when the shop's own provider pushes reports). A shop token matches only that tenant's `sms_account = 'shop'` rows; a platform call never touches shop-account rows. A forged shop token falls through to the platform rules.
- **Wiring**: order notifications are `start/events.ts` listeners on `order:placed`, `order:status_changed` (paid = `pending|on_hold → processing`, cancelled), `order:shipped` (emitted by admin mark-shipped) and `order:refunded`. Payment code is untouched.
- **OTP abuse limits** (`otpLimits` in `#services/otp_service`): 3 codes / 10 min per phone, 5 guesses per code (persisted on the admin connection so the 422 rollback can't erase them), lockout for 15 min after 10 wrong codes per identifier → `429 E_OTP_LOCKED` / `E_OTP_RATE_LIMITED` with `Retry-After`.
- **Never log secrets.** `config/logger.ts` redacts `token`, `password`, `otp`, `api_key`, `authorization`, … as a backstop; reset tokens are echoed in admin responses only outside production.

### Adding an SMS provider

The contract is `SmsProvider` in `#services/messaging/contracts`:

```ts
interface SmsProvider {
    readonly metadata: SmsProviderMetadata; // id, name, production, supportsTemplates, supportsDeliveryReports, settings[]
    sendText(req: { to; from; text; localId? }): Promise<SmsSendResult>; // { messageId, status, providerStatus?, cost? }
    sendTemplate?(req: { to; template; tokens; text? }): Promise<SmsSendResult>; // Kavenegar lookup / SMS.ir verify
    getStatus?(messageId: string): Promise<SmsDeliveryStatus>;
    parseDeliveryReport?(req: { body; query; headers }): SmsDeliveryStatus[];
    getCredit?(): Promise<SmsCredit>; // { amount, unit: "rial" | "credit" }
}
```

1. **Adapter**: `app/services/messaging/providers/<id>_provider.ts`. Use `providerFetch` (timeout + network errors → retryable `SmsProviderError`) and map every failure to an `SmsErrorKind` (`unauthorized`, `out_of_credit`, `invalid_recipient`, `invalid_sender`, `template_not_found`, `invalid_message`, `rate_limited`, `server_error`, …) — the kind decides retry vs give-up (only `rate_limited` / `server_error` / `timeout` / `network` retry). `to` is always `09xxxxxxxxx`. All three gateways are implemented from their official docs (checked 2026-11, see each adapter's JSDoc; doc-derived wire fixtures in `tests/helpers/sms_provider_fixtures.ts`):
    - **Kavenegar** (`api.kavenegar.com/v1/{key}/…`, form bodies; HTTP status mirrors `return.status`): `sms/send`, `verify/lookup` (`token`..`token3` no whitespace, ≤100 chars — checked locally), `sms/status`, `account/info` (Rial), push DLR (`messageid` + `status`, per-line "Status Callback URL"). Its **429 means "IP restricted"** (→ `unauthorized`); the throttle is 451. The mock gateway speaks this dialect.
    - **SMS.ir** (`api.sms.ir/v1`, `X-API-KEY`, JSON, `status: 1` = ok, real HTTP codes): `send/bulk` (`lineNumber` required; id `0` = blacklisted, `null` = invalid), `send/verify` with NAMED parameters — template setting `<id>` (single `CODE`) or `<id>:<NAME1>,<NAME2>`, values ≤25 chars — `send/{id}` (`deliveryState`), `credit` (unit undocumented → `credit`). No push DLR → polled. Sandbox: an account's "Sandbox" key type (template `123456`).
    - **Ghasedak** — the **gateway** API (`gateway.ghasedak.me/rest/api/v1/WebService`, `ApiKey` header, JSON); the old `api.ghasedak.me/v2` form API is legacy and no longer used. `SendSingleSMS` (`lineNumber` required), `SendOtpWithParams` (`param1..10`), `CheckSmsStatus`, `GetAccountInformation` (Rial). Docs show PascalCase, the live gateway answers camelCase — read case-insensitively. Its **429 is "parameter not found"**, 451 "duplicate request" (never retried). No push DLR, no sandbox.
2. **Register** one line in `FACTORIES` (`#services/messaging/sms_registry`, which also takes optional per-shop `SmsCredentials`), add the id to the `SMS_DRIVER` enum in `start/env.ts`, and to `SHOP_SMS_DRIVERS` if shops may connect their own account.
3. **Settings**: platform account via `SMS_API_KEY`, `SMS_BASE_URL` (optional override; defaults per driver in `DEFAULT_BASE_URLS`), `SMS_FROM` (default line), `SMS_TEMPLATE_OTP`; per shop via the `sms` settings group (see "Per-shop SMS accounts"). Declare them in `metadata.settings`.
3a. **Live check (opt-in, never CI)**: `SMS_LIVE_CHECK=true node ace sms:provider-check <driver> --api-key=… [--to=09… --template=… --from=…]` — credit check, then an optional real send + status poll. None of the three has a sandbox reachable without an account.
4. **Template mapping**: a message type uses `sendTemplate` when the template catalog defines `smsTemplate` (today: OTP → `[code]`), the provider implements `sendTemplate`, and a template name is configured; otherwise it falls back to `sendText`.
5. **Delivery reports**: implement `parseDeliveryReport`, then point the provider panel at `{API_PUBLIC_URL}/api/v1/webhooks/sms/<id>?token=<SMS_WEBHOOK_TOKEN>` (platform) — shops on their own account paste the URL shown in their settings (per-shop token). Providers without push reports implement `getStatus` (`messagingService.refreshStatus(row)` polls with the row's own account).
6. **Tests to copy**: `tests/unit/services/sms_providers.spec.ts` (doc fixtures → wire format + error-code tables, via `#tests/helpers/mock_fetch`), `tests/unit/services/messaging.spec.ts` (delivery-report status mapping), `tests/functional/messaging/mock_sms_gateway.spec.ts` (failure kinds, retries, reports) and `tests/functional/admin/sms_settings.spec.ts` (per-shop account end to end).

### Messaging in dev

- **SMS driver `mock` is the dev/test default** (`SMS_DRIVER` unset outside production; the spin writes `SMS_DRIVER=mock`). It is the real Kavenegar adapter pointed at an in-process fake gateway, `/__mock/sms/v1/{key}/…` (Kavenegar wire format, delivery reports POSTed back to `/api/v1/webhooks/sms/mock` after `SMS_MOCK_DLR_DELAY_MS`, default 1.5s). These routes are never registered in production, and `mock` is refused there.
- **Dev SMS inbox**: `http://localhost:<api-port>/__mock/sms` (filter by phone, OTP highlighted, delivery state, scenario bar). JSON: `GET /__mock/sms/api/messages?phone=…`, `GET /__mock/sms/api/messages/latest?phone=…` (`.data.otp` for e2e), `POST /__mock/sms/api/reports/flush`, `POST /__mock/sms/api/config` (`{ fail_next: { kind: "out_of_credit" | "unauthorized" | "invalid_key" | "invalid_number" | "server_error" | "timeout", remaining }, dlr_outcome, dlr_delay_ms, latency_ms }`). Magic receptors: `…0000` invalid number, `…0001` undelivered, `…0002` blacklisted, `…0003` out of credit.
- **Email** goes to the spin's Mailpit (`MAILPIT_WEB_URL`, e.g. `https://mail.local.raayti.localhost:13143`). With `MAIL_NOTIFICATIONS_ENABLED=false` email rows are `suppressed`, not failed.
- **Simulate any message**: `node ace messages:simulate --tenant=aurora --type=order_shipped --to=09121234567 [--email=a@b.c] [--locale=en]` — prints each delivery's status and the inbox / Mailpit URLs. Under `QUEUE_DRIVER=database` the worker must run with the `messages` queue (`node ace queue:work --queue=imports,exports,messages`, the spin does this).
- **Admin**: Settings → Notifications (SMS tab: order toggles, quiet hours, SMS account + test send; Email tab: email toggles) and Settings → Sent messages (`GET /api/v1/admin/messages`, masked log, "held until" for quiet-hours holds).

## Audience analytics (first-party visits)

Analytics → Audience in the admin (`/api/v1/admin/reports/audience`, `…/audience/sources`, `…/audience/pages`, `…/audience/vitals`) answers "who visits the shop": visitors, visits, device / OS / browser / screen / language, guest vs member, new vs returning, traffic source, landing pages and conversion per slice, and how fast the shop is for real visitors (Web Vitals). Collection is first-party end to end — no third-party script, tracker or service ever sees a visit.

**Signed beacons only.** `POST /storefront/visits` and `/storefront/vitals` sit behind `StorefrontBeaconMiddleware`: the storefront server signs `t + "." + rawBody` with `STOREFRONT_REVALIDATE_SECRET` (`x-raayti-beacon: t=…,v1=…`, ±300 s); anything else is a 401 (no secret configured = refuse all), and Caddy answers 404 for both paths on the public api host. The storefront mints the visitor cookie as `<id>.<HMAC>` and only forwards ids it signed, drops beacons without `Sec-Fetch-Site: same-origin`, and limits beacons per client address. Vitals rows are keyed `(tenant_id, visitor_hash, metric_id)` (migration `1750030000000`), capped at `MAX_VITALS_PER_VISITOR_DAY` (250) per visitor per Tehran day, a batch without a user agent is dropped as a bot, and a path gets its own `page` rollup row only once `VITALS_PAGE_MIN_VISITORS` (2) distinct visitors measured it that day.

**Pipeline.** A tiny client beacon in each storefront template's root layout (`apps/web/src/lib/audience/beacon.tsx`) posts `{ path+query, referrer (full loads only), screen width, touch points, navigator.webdriver }` with `navigator.sendBeacon` on load and on every client route change, after idle and only once a prerendered page is shown. The shop's own route handler `POST /api/visit` (`apps/web/src/app/api/visit/route.ts`, same-origin JSON only) classifies it with the in-house classifiers in `apps/web/src/lib/audience/` (Client Hints first, then UA: device / OS / browser; referrer + UTM + click ids: traffic source, tuned for Iran — Instagram, Telegram, WhatsApp, Aparat, Eitaa, Torob, Emalls, Digikala, Google, Bing, Yandex, Zarebin, our own `utm_medium=sms|email` links), drops prefetch / prerender (`Sec-Purpose`, `Purpose`, `Next-Router-Prefetch`), bots, headless browsers and automation, and forwards it to `POST /api/v1/storefront/visits` with the shopper's bearer when signed in (the only member link). The API (`VisitsController` → `#services/audience/visit_ingest`) re-checks the UA for bots, sessionizes and writes inside the request transaction (RLS).

**Privacy model.**
- **No IP is stored or forwarded** — the BFF never passes it to the API, and nothing derives from it (no geolocation).
- **Visitor id = a random 128-bit value in a first-party, httpOnly, host-only cookie `raayti_vid`** (13 months), minted by the shop's own domain. A long-lived id was chosen over a rotating daily salt because "new vs returning" — one of the owner's questions — is impossible with a salt that rotates; the id carries nothing about the person, is never readable by page scripts, never leaves the shop's domain and is never stored raw: the API keeps `HMAC-SHA256(APP_KEY, "<tenant>:<cookie>")` truncated to 128 bits (`visitorHash`), so the database cannot be joined back to the cookie and two shops never share a visitor. Browsers sending `Sec-GPC: 1` or `DNT: 1` get a **session-only** cookie: counted, but never recognised as returning across browser sessions.
- **No raw User-Agent, referrer URL or query string is stored.** The UA is reduced to device / OS / browser families; the referrer to a category + short name (`instagram`, `torob`, or a referring host); the path keeps no query or fragment, folds `/en` into the Persian path and collapses numeric segments to `:id`. Only `utm_campaign` survives from the query, and `order_key` is used once on the checkout success page to link the order, then discarded.
- **Members are linked by `customer_id` only** (from the forwarded bearer), solely for the guest / member split; `ON DELETE SET NULL` removes the link when a customer is erased.

**Schema** (migration `1750013000000`, every table `tenant_id` + FORCE RLS): `analytics_sessions` (one row per visit; entry dimensions, `pageviews`, `reached_checkout`, `order_id` / `order_total`, `synthetic` for dev backfill rows), `analytics_events` (one row per pageview: session + time + path; BRIN on `occurred_at`), `analytics_daily` (the rollup reports read: `(tenant, Tehran day, dimension, key)` → visits, distinct visitors, pageviews, bounces, checkout visits, orders, revenue).

**Sessionization** happens at ingest: a pageview extends the visitor's session when its last pageview was < 30 minutes ago (one indexed lookup under a per-visitor `pg_advisory_xact_lock`, so two tabs never split a visit), else opens a new one carrying the entry dimensions; a session is "new" when the shop has never seen that visitor hash. Conversion = the visit reached `/checkout/success` with an `order_key` of this shop's order (each order linked to at most one visit).

**Rollups + retention.** `audience-rollup` (every 15 min, `AudienceRollupJob`, locked) rebuilds yesterday + today for every shop in one transaction on `postgres_admin` — a `DELETE` of the day range plus two grouped `INSERT … SELECT`s (sessions fanned out to every dimension with `LATERAL VALUES`; pageviews for the `page` dimension) — then busts `CacheTags.adminAudience` for each shop it touched (the report cache's real invalidation; TTL 2 min is only a backstop). Rollups never reach past the raw retention, so an old day's rows can't be erased. `audience-prune` (04:10 Tehran) deletes pageviews > 90 days and sessions > 13 months; rollups are aggregates and are kept. Reports read only `analytics_daily`, except the exact unique-visitor counts, which are `COUNT(DISTINCT visitor_hash)` over the window's sessions (uniques don't add up across days).

**Web Vitals (Speed).** The same beacon starts `web-vitals` (attribution build, loaded after idle, soft navigations on where supported) after the first pageview (`apps/web/src/lib/audience/vitals.ts`): LCP / INP / CLS / FCP / TTFB per page view, queued by metric id (the latest report wins) and sent on page hide as beacon kind `k: "v"` to `/api/visit`, which drops bots / automation / prefetches, classifies the device and forwards `POST /api/v1/storefront/vitals` (`VitalsController` → `#services/audience/vitals_ingest`). The API samples per visitor and Tehran day (100% while the shop's busiest of yesterday / today is under 10,000 pageviews, else 25%: `#services/audience/vitals`, the rate cached in-process for an hour), re-rates every value against the web.dev thresholds (the client's rating is never trusted), normalizes the path like pageviews plus a page type (`home`, `product`, `listing`, `search`, `cart`, `checkout`, `account`, `other`), links the open session and upserts on `(tenant_id, metric_id)` so a re-reported CLS / INP replaces its row. Tables (migration `1750021000000`, FORCE RLS): `analytics_vitals` (raw, 30 days) and `analytics_vitals_daily` (per day × metric × `total|device|page_type|page|device_page_type` key: `percentile_cont(0.75)` p75, samples, good / ni / poor; 13 months), rebuilt by the same `audience-rollup` transaction (clamped to the raw window) and pruned by `audience-prune`. Reads (`#services/audience/vitals_report`, explicit `tenant_id` filter so it is correct under RLS and on `postgres_admin`): `GET /admin/reports/audience/vitals` (cached under `adminAudience`, busted by the rollup) and the console's `GET /platform/tenants/:id/vitals?range=7d|28d|90d` + `GET /platform/infrastructure/vitals?days=7` (fleet, week over week). A window inside the raw retention gets exact p75s (`exact: true`); an older one the sample-weighted mean of daily p75s. `dev:audience-backfill` also writes synthetic vitals (metric ids `demo-…`) for the last 30 days.

**Scaling.** Ingest is ~5 indexed statements on the request transaction; the BFF answers the browser `204` regardless and never blocks render. When volume outgrows that, the seam is `recordVisit`: buffer visits in Redis and flush in batches from the worker (sessionization keys stay the same). The rollup cost is proportional to the last two days' visits, not history; the window reads are a few `GROUP BY`s over at most `days × dimensions` rollup rows.

```sh
node ace audience:rollup                            # yesterday + today (the schedule's job)
node ace audience:rollup --days=60 --tenant=electro # rebuild a range for one shop
node ace audience:rollup --prune                    # apply retention first
node ace dev:audience-backfill --days=60            # LOCAL DEV ONLY: synthetic traffic for the demo shops
```

`dev:audience-backfill` (`#services/dev_demo_audience/backfill`) writes Iranian-realistic synthetic visits for the demo shops (~80% mobile, mostly Android; Instagram / Telegram / Torob / Google; Persian browsers; a busier Thursday / Friday and one SMS-campaign spike), links each of the shop's demo orders in the window to the visit that placed it (so conversion and AOV are the real orders'), marks every row `synthetic` and replaces only synthetic rows on a re-run. It refuses to run in production and is never wired into seeders, spin, CI or deploys.

## API spec drift

Two complementary mechanisms keep the hand-authored OpenAPI documentation honest with the code:

- **Runtime contract assertions.** `tests/bootstrap.ts` wires `@japa/openapi-assertions` against `docs/api/dist/_merged.test.json`. Functional tests call `response.assertAgainstApiSpec()` after every successful (2xx) status assertion; schema drift turns a test red. The `pretest` npm script regenerates the merged spec before every `node ace test` run, so the assertions always validate against the latest source.
- **Route inventory lint.** `node ace check:api-docs` diffs the live router against the bundled spec and exits 1 on new drift (`missing-in-spec` / `stale-in-spec` / `mismatch`). Acknowledged drift from before the lint was wired up lives in `.check-api-docs-known-drift.json`; remove entries when the route or spec catches up, regenerate with `--update-known-drift` after intentional changes.

## Auth (when wiring)

`@adonisjs/auth@10` is installed but not yet wired. When wiring:

1. `node ace configure @adonisjs/auth --guard=access_tokens` — wires the auth provider, generates the `auth_access_tokens` migration, scaffolds `app/middleware/auth_middleware.ts`.
2. Add a `User` model + `users` migration; reference it from `config/auth.ts` as the user provider.
3. Mount login routes (`POST /api/v1/auth/login`, `POST /api/v1/auth/logout`) under `start/routes/auth.ts`. Register the `auth` middleware in `start/kernel.ts` `router.named({ auth: () => import('#middleware/auth_middleware') })`.
4. Mint tokens with `User.accessTokens.create(user, abilities?, { expiresIn })`; ship `tokenResult.value!.release()` to the client.
5. In tests, use `.loginAs(user)` from `@japa/api-client` — it mints a real token and attaches the bearer header through the full pipeline.
