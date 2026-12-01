# Calibra → Raayti rename

The product is renamed from **Calibra** («کالیبرا») to **Raayti** («رایتی»). The owner owns two domains:

- **raayti.ir** for the platform: marketing at the apex, `api.raayti.ir`, `console.raayti.ir` and `<slug>.admin.raayti.ir`.
- **raayti.com** for shop storefronts, which sit directly under it (`volta.raayti.com`). There is no `shops.` label.

Nothing is deployed to production, so changing persisted names (DB roles, cookies, Redis prefixes, bucket names, image names) costs nothing there. Only the developer's local spin and CI need to follow.

The rename is applied by one codemod, [`scripts/rebrand-raayti.mjs`](../scripts/rebrand-raayti.mjs). This document holds its mapping, the exclusions, the Persian copy decisions, the follow-up steps the codemod cannot take, the local-dev migration, and how to re-run it after other branches merge.

## The codemod

```sh
node scripts/rebrand-raayti.mjs --dry-run          # report, write nothing, prove a second run is a no-op
node scripts/rebrand-raayti.mjs --dry-run --diff --only deploy/   # preview the diff of a subtree
node scripts/rebrand-raayti.mjs                    # apply (refuses on a dirty tree; --allow-dirty overrides)
node scripts/rebrand-raayti.mjs --check            # residue only, exit 1 if any (runs in `pnpm run lint`)
```

It reads every git-tracked text file. It changes file contents and, when a tracked path contains the old name, renames the file with `git mv`. Today no tracked path contains the name, but branches merged later might. It runs in four layers, in this order:

1. **Protect.** These spans are masked so nothing rewrites them:
   - `calibra-org`, `calibra-org/calibra` and `calibra-org-calibra` (the GitHub slug and the owner's directory);
   - the English words `calibrate`, `calibrated`, `calibration` (word-bounded, so `__calibraTenantLookup` is still renamed);
   - any line with a `rebrand-raayti:keep` pragma, and the line after a `rebrand-raayti:keep-next-line` pragma.
2. **Specific rules.** These handle the copy rewrites, the production domain split, the deploy and CI wiring for the new shop-domain variable, the Persian spellings and two fixture special cases. A rule is scoped to one file whenever its text is not unique across the repo.
3. **Generic rule.** Every remaining `calibra` becomes `raayti` in the same case: `calibra` → `raayti`, `Calibra` → `Raayti`, `CALIBRA` → `RAAYTI`, `CalibraRouteCache` → `RaaytiRouteCache`. A mixed-case spelling the script has no mapping for is left alone and reported as residue.
4. **Manifest order.** In a `package.json` the rename touched, the dependency maps are re-sorted. `@calibra/*` sorted between `@base-ui/*` and `@dnd-kit/*`; `@raayti/*` belongs after `@playwright/*`, and sherif's `unordered-dependencies` rule rejects the old order.

Exit codes are 0 (clean), 1 (residue, or a file that a second run would change again) and 2 (usage error or dirty tree).

**Idempotent by construction.** Every rule maps old to new and nothing maps back. Every rule that inserts text is guarded by the old text it consumes. `--dry-run` runs the transform twice in memory and fails if the second pass would change anything.

The dry run on `chore/rebrand-raayti` (from `integration/dashboard` at `ba84bb74`) reports:

- 4,597 text files scanned, 1,094 changed, 2,950 replacements and 0 path renames.
- The generic rule makes 2,836 of the replacements. The domain rules also catch hosts written inside regex literals (`admin\.calibra\.app`), which keep their escaped dots.
- Unmapped residue: none. Idempotent: yes. `--check` also flags `raayti.app` (plain or regex-escaped), since no such domain exists and it only appears where a `.app` host slipped past the domain split.
- Kept on purpose: `github-org-and-local-dir` 6, `english-calibrate` 5, plus the one guarded spin marker.

## Mapping

Every row below is applied by the codemod, so no hand edits are needed. "Generic" means the case-preserving `calibra` → `raayti` rule. Counts are from the dry run.

### Workspace packages, imports, tooling

| Old | New | Notes |
|---|---|---|
| `@calibra/admin`, `api`, `api-docs`, `composer`, `links`, `lint`, `monorepo`, `panel-kit`, `platform`, `sdk`, `shared`, `spin`, `typescript-config`, `web` | `@raayti/…` (same suffix) | Covers the `name` fields, `workspace:*` deps, every import, `tsconfig` `extends`, `transpilePackages`, every `--filter @calibra/…` (root `package.json`, `justfile`, CI, Dockerfiles, spin's `install.ts` / `servers.ts` / `pipeline-steps.ts`, `check_api_docs.ts`, `tests/bootstrap.ts`), `turbo prune`, and spin's `pkg.name === "@calibra/spin"` package lookup |
| oxlint plugin `meta.name: "calibra"` | `"raayti"` | Sets the rule prefix |
| 16 rule ids `calibra/<rule>` | `raayti/<rule>` | `semantic-tokens`, `logical-utilities`, `icons-via-proxy`, `no-raw-spinner-icon`, `no-native-date-input`, `no-panel-kit-in-web`, `overlay-open-state`, `field-font-size`, `composer-lazy-boundary`, `composer-client-import`, `no-request-api-in-cache`, `public-loader-shape`, `no-render-clock`, `bazaar-shop-link`, `no-direct-sdk-imports`, `use-cache-tenant-arg`. Renamed in `.oxlintrc.json`, every `oxlint-disable` pragma, the rule sources (four rules match `@calibra/…` import strings) and their tests |
| `turbo.json` env `CALIBRA_TAG`, `CALIBRA_CACHE_HANDLERS` | `RAAYTI_TAG`, `RAAYTI_CACHE_HANDLERS` | |

No `tsconfig` declares `paths` containing the brand, and `pnpm-workspace.yaml` has no entry for it.

### Code identifiers and in-process names

| Old | New |
|---|---|
| `CalibraRouteCache` | `RaaytiRouteCache` |
| `globalThis.__calibraCache{BuildId,ReadAt,L1,LedgerState,Ledger,LocalOnly,Redis}`, `__calibraProxyMark`, `__calibraVisitorKey`, `__calibraTenantLookup`, `__calibraEditorScopeKey`, `__calibra_composer_editor__` | `__raayti…` |
| `Symbol.for("calibra.mockPsp.store")`, `Symbol.for("calibra.test.truncatePatched")` | `raayti.…` |
| Temp-dir prefixes `calibra-demo-banner-`, `calibra-demo-cache-`, `calibra-demo-shop-`, `calibra-import-tests`, `calibra-xlsx-tests`, `calibra-fetcher-` | `raayti-…` |
| Cache tag `calibra:local-only` (web loaders and cache handler) | `raayti:local-only` |
| HMAC domain-separation strings `calibra-visitor\|`, `calibra-editor-scope\|` | `raayti-visitor\|`, `raayti-editor-scope\|` (existing signed visitor ids and editor scopes stop verifying, which is fine) |
| Mock PSP dev webhook secret `calibra-mock-psp-dev-secret` | `raayti-mock-psp-dev-secret` |
| Composer postMessage channel `calibra-composer` | `raayti-composer` |
| User-Agent `calibra-dataset-build/1.0` | `raayti-dataset-build/1.0` |
| Password denylist entry `calibra123!` | `raayti123!` |

### Environment variables

| Old | New | Where |
|---|---|---|
| `CALIBRA_DOMAIN` | `RAAYTI_DOMAIN` (platform apex, `raayti.ir`) | `deploy/{compose.yaml, .env.production.example, deploy.sh, caddy/Caddyfile, caddy/sites/*.example, RUNBOOK.md}`, `.github/workflows/images.yml` |
| (new) | `RAAYTI_SHOP_DOMAIN` (shop apex, `raayti.com`) | See [Domain split](#domain-split) |
| `CALIBRA_TAG` | `RAAYTI_TAG` | `apps/web/next.config.ts` (`deploymentId`), web Dockerfile, `turbo.json`, deploy, images workflow, `build-env.test.ts` |
| `CALIBRA_VERSION` | `RAAYTI_VERSION` | `apps/api/start/env.ts`, `infrastructure_service.ts`, api Dockerfile, `.env.test`, images workflow |
| `CALIBRA_REGISTRY` | `RAAYTI_REGISTRY` | deploy |
| `CALIBRA_CACHE_HANDLERS` | `RAAYTI_CACHE_HANDLERS` | web `next.config.ts`, `turbo.json` |
| `CALIBRA_EDITOR_INSECURE_COOKIE` | `RAAYTI_EDITOR_INSECURE_COOKIE` | `apps/web/src/composer/runtime/editor-cookie.ts` |
| `CALIBRA_CADDY_CA_DIR` | `RAAYTI_CADDY_CA_DIR` | spin `compose-assembly.ts`, `docker/observability/docker-compose.caddy.yml` |

Some environment *values* carry the brand while their names stay the same. All are generic renames:

- `APP_NAME`: `calibra-api` → `raayti-api` (`.env.example`, `.env.test`, CI), `calibra-api-<slug>` → `raayti-api-<slug>` (spin), and `calibra` → `raayti` (deploy). `APP_NAME` also sets the Redis `keyPrefix`, the limiter prefix `<APP_NAME>:limiter:`, the Transmit channel, the cache namespace, the pino logger name and the OTel `serviceName`. All of those move with it.
- `MAIL_FROM_ADDRESS` `ops@calibra.local` → `ops@raayti.local`; `MAIL_FROM_NAME` `Calibra` → `Raayti`; `# SMS_FROM=Calibra` → `Raayti`.
- `INFRA_COMPOSE_PROJECT` `calibra` → `raayti`, which must equal the compose `name:`, also renamed.
- `INFRA_DISK_PATHS` / `INFRA_BACKUP_STATUS_FILE` / `BACKUP_DIR`: `/run/calibra/backup` → `/run/raayti/backup`, `/var/backups/calibra` → `/var/backups/raayti`.
- `GLITCHTIP_DEFAULT_FROM_EMAIL` and `PGADMIN_EMAIL`: `@calibra.local`, `@calibra.dev` → `@raayti.local`, `@raayti.dev`.

### HTTP headers

These are a wire contract between api, web, admin, the SDK, the OpenAPI spec and the Caddyfile. The codemod changes them all at once.

| Old | New |
|---|---|
| `x-calibra-tenant` / `X-Calibra-Tenant` | `x-raayti-tenant` / `X-Raayti-Tenant` |
| `x-calibra-tenant-data` | `x-raayti-tenant-data` |
| `x-calibra-template` | `x-raayti-template` |
| `x-calibra-proxy` | `x-raayti-proxy` |
| `x-calibra-beacon` | `x-raayti-beacon` |
| `x-calibra-signature` | `x-raayti-signature` |
| `x-calibra-editor` / `X-Calibra-Editor` (also the OpenAPI `ComposerSession` security scheme) | `x-raayti-editor` / `X-Raayti-Editor` |
| `x-calibra-composer`, `x-calibra-composer-version` | `x-raayti-composer`, `x-raayti-composer-version` |
| `X-Calibra-Cache` | `X-Raayti-Cache` |
| `X-Calibra-Message-Id` (mail header) | `X-Raayti-Message-Id` |

### Cookies, browser storage and events

| Old | New |
|---|---|
| `calibra_session`, `calibra_vid`, `calibra_deliver_to`, `calibra_pending_favorite`, `calibra_pending_review_vote`, `calibra_template_preview` | `raayti_…` |
| `__Host-calibra_editor`, `calibra_editor`, `calibra_editor_ui`, `calibra_editor_scope` | `__Host-raayti_editor`, `raayti_editor`, `raayti_editor_ui`, `raayti_editor_scope`. The Caddyfile `@composer_editor` cookie regex changes in the same run, so the edge never caches a draft page |
| `calibra-admin-theme-pref`, `calibra-admin-theme` (legacy fallback), `calibra-admin-query-cache[:host]` | `raayti-admin-…` |
| `calibra-console-theme`, `calibra-console-theme-pref`, `calibra-console-sidebar-collapsed`, `calibra-console-backfill-banner-dismissed` | `raayti-console-…` |
| `calibra.admin.palette:<user>`, `calibra.admin.link-recents`, `calibra.admin.orders.trackedExport`, `calibra.platform.palette` | `raayti.…` |
| `calibra.composer.tour.v1`, `calibra.composer.dismissedHints`, `calibra.composer.link-recents` | `raayti.composer.…` |
| `calibra.recently_viewed`, `calibra.hints.<id>` | `raayti.…` |
| `calibra:recent-searches` (storage key and CustomEvent), `calibra:checkout-account`, `calibra:checkout-address` | `raayti:…` |

Browsers keep the old entries until they expire. In production nobody is affected. Locally the spin hosts change too, which gives the browser a fresh origin anyway.

The legacy admin theme cookie is renamed rather than kept. It is a fallback for choices made before the intent cookie existed, and no real operator has one.

### Postgres

| Old | New | Notes |
|---|---|---|
| superuser `calibra` / password `calibra` | `raayti` / `raayti` | `.env.example`, `.env.test`, spin `secrets.ts` / `migrate.ts` / `probes.ts`, `apps/api/docker-compose.yml`, postgres-init SQL, GlitchTip DB URL, deploy, CI, `justfile` |
| runtime role `calibra_app` | `raayti_app` | Also the isolation specs that bootstrap it |
| migration role `calibra_admin` | `raayti_admin` | |
| databases `calibra`, `calibra_test`, `calibra_drill`, `calibra_restore` | `raayti`, `raayti_test`, `raayti_drill`, `raayti_restore` | |
| SQL functions `calibra_product_current_price`, `calibra_products_stamp_current_price`, `calibra_deals_restamp_product_price`, `calibra_product_review_stats`, `calibra_product_reviews_restamp`, `calibra_inventory_stock_status`, `calibra_inventory_items_derive_status`, `calibra_product_stock_status`, `calibra_product_restamp_stock_status`, `calibra_inventory_items_restamp_product` | `raayti_…` | Renamed **in place** in migrations `1750015000000` and `1750032000000`, plus in `listing_prices.ts` and the specs. A fresh database (CI, new spins) gets the new names. An existing database needs [the local conversion](#local-development-migration) |

Unchanged: the 124 RLS policies (named `tenant_isolation`, `TO PUBLIC`), the trigger names, the migration file names, `adonis_schema` rows and the `glitchtip` database. None of them contains the brand.

### Redis, cache, search, object storage

| Old | New | Notes |
|---|---|---|
| Redis key prefix, limiter prefix, Transmit channel, cache namespace | follow `APP_NAME` | Old keys are orphaned and expire or rebuild; nothing to migrate |
| Web cache handler name `CalibraRouteCache`, globals `__calibraCache*` | `RaaytiRouteCache`, `__raaytiCache*` | The `next:` Redis prefix is unbranded and stays |
| Meilisearch indexes | unchanged | `t<id>_products` / `t<id>_taxonomy` carry no brand |
| bucket `calibra-media` | `raayti-media` | Media URLs stored in the DB embed the bucket; see local migration |
| `calibra-media-test`, `calibra-media-ci` | `raayti-media-test`, `raayti-media-ci` | Fake hosts; nothing persists |
| MinIO root `calibra` / `calibra-minio-secret` | `raayti` / `raayti-minio-secret` | |
| backup remotes `arvan:calibra-backups`, `/srv/calibra-backups` | `raayti-backups` | Examples only |

### Docker, compose, deploy host paths

| Old | New |
|---|---|
| images `calibra-{api,admin,platform,web,caddy}`, `calibra-media-ci` | `raayti-…` |
| `deploy/compose.yaml` `name: calibra` | `raayti` |
| `apps/api/docker-compose.yml` `name: calibra-api` | `raayti-api` |
| `/srv/calibra/deploy`, `/var/log/calibra-backup.log`, `/etc/cron.d/calibra-backup`, `/root/calibra-backup.agekey` | `/srv/raayti/deploy`, `raayti-backup…` |

### Spin

| Old | New | Notes |
|---|---|---|
| compose project prefix `calibra-spin-<slug>` | `raayti-spin-<slug>` | Applies only to newly created spins. An existing spin keeps the `composeProject` stored in `.claude/spin/<slug>.json` |
| hosts `*.<slug>.calibra.localhost` | `*.<slug>.raayti.localhost` | Also `allowedDevOrigins` in the three Next configs |
| shared CA dir `~/.calibra/caddy-ca`, `calibra-root-ca.crt`, `/usr/local/share/ca-certificates/calibra-root.crt` | `~/.raayti/caddy-ca`, `raayti-root…` | |
| env header marker `Generated by @calibra/spin` | `Generated by @raayti/spin` | `spin local` also accepts the old marker as a legacy one: the line is guarded by a `rebrand-raayti:keep-next-line` pragma, so an `apps/api/.env` written before the rename is still recognised |
| demo logins `admin@{bulk,mehr,kasra,electro}.calibra.dev`, `platform@calibra.dev` | `…raayti.dev` | |

### Observability

| Old | New |
|---|---|
| service / job label `calibra-api` (pino, OTel, Promtail, Prometheus scrape job) | `raayti-api` |
| metrics `calibra_cache_operations_total`, `calibra_storefront_revalidate_total`, `calibra_storefront_search_total`, `calibra_queue_jobs_active`, `calibra_queue_jobs_total`, `calibra_queue_job_duration_seconds`, `calibra_order_transitions_total`, `calibra_orders_finalized_total`, `calibra_payment_attempts_total`, `calibra_payment_attempt_duration_seconds`, `calibra_payment_stranded_orders`, `calibra_inventory_movements_total`, `calibra_inventory_oversell_attempts_total`, `calibra_auth_events_total`, `calibra_rate_limit_throttled_total`, `calibra_imports_rows_total`, `calibra_exports_rows_total`, `calibra_sse_clients`, `calibra_web_cache_redis_errors_total` | `raayti_…` |
| recording rules `calibra:{api_error_ratio:5m, api_latency_p50:5m, api_latency_p95:5m, api_latency_p99:5m, api_request_rate:1m, cache_hit_ratio:5m, eventloop_lag_seconds:gauge, heap_used_ratio:gauge, order_transition_rate:5m, payment_attempt_rate:5m, payment_success_ratio:5m, queue_failure_ratio:5m, queue_pending:gauge}` | `raayti:…` |
| rule groups `calibra_api`, `calibra_api_http`, `calibra_business`, `calibra_runtime` | `raayti_…` |
| Grafana UIDs `calibra-{api-overview, api-by-route, node-runtime, auth-ratelimits, cache-queue, orders-inventory, checkout-payments, imports-exports}`, tag `calibra`, provisioner `calibra` | `raayti-…` (spin's `catalog.ts` deep links move with them) |
| dashboard titles `Calibra api — …`, `Calibra — …` | `Raayti api — …`, `Raayti — …` |
| Alertmanager `oncall@calibra.local`, `alerts@calibra.local` | `@raayti.local` |

The metric, rule and dashboard names are renamed in one pass, so no dashboard goes blank. A full spin's Grafana volume may still hold the old-UID dashboards; see the local migration.

### Domain split

Before the rename, one variable (`CALIBRA_DOMAIN`) produced every host, and shops lived at `<slug>.shops.<domain>`. After it, the platform stays under `RAAYTI_DOMAIN` (`raayti.ir`) and shops sit directly under `RAAYTI_SHOP_DOMAIN` (`raayti.com`).

| Where | Old | New |
|---|---|---|
| code default shop suffix (`domain_suffixes.ts`, web `SHOPS_ROOT`, platform `new-shop.tsx` / `DomainsTab.tsx`, tests, OpenAPI examples) | `shops.calibra.app`, `<slug>.shops.calibra.app` | `raayti.com`, `<slug>.raayti.com` |
| code default admin suffix (`domain_suffixes.ts`, admin `ADMIN_ROOT`, tests, copy) | `admin.calibra.app` | `admin.raayti.ir` |
| other platform hosts | `api.calibra.app`, `cdn.calibra.app` | `api.raayti.ir`, `cdn.raayti.ir` |
| bare fallback (`shop_urls.ts`, `env.ts` JSDoc) | `https://{slug}.calibra.app` | `https://{slug}.raayti.com` (the old value was already inconsistent with the suffix) |
| OpenAPI contact and servers | `https://calibra.dev/support`, `support@calibra.dev`, `https://api.calibra.dev` | `https://raayti.ir/support`, `support@raayti.ir`, `https://api.raayti.ir` |
| HSTS comment, coupon fixture | `*.calibra.com`, `vip@calibra.com` | `*.raayti.com`, `vip@raayti.com` |
| mixed-case test host | `Aurora.Shops.Calibra.App:443` | `Aurora.Raayti.Com:443` |
| `deploy/compose.yaml` | `SHOP_DOMAIN_SUFFIX: shops.${CALIBRA_DOMAIN:?…}`, `ADMIN_DOMAIN_SUFFIX: admin.${CALIBRA_DOMAIN}`, `ALLOWED_ORIGINS …https://*.shops.${CALIBRA_DOMAIN}`, caddy env `CALIBRA_DOMAIN` | `${RAAYTI_SHOP_DOMAIN:?…}`, `admin.${RAAYTI_DOMAIN:?…}`, `https://*.${RAAYTI_SHOP_DOMAIN}`, caddy env gets both variables |
| `deploy/caddy/Caddyfile` | `*.shops.{$CALIBRA_DOMAIN}` site, apex block | `*.{$RAAYTI_SHOP_DOMAIN}` site. The platform apex block is kept, and a new `{$RAAYTI_SHOP_DOMAIN}, www.{$RAAYTI_SHOP_DOMAIN}` block redirects to the platform apex |
| `deploy/deploy.sh` warm-up | reads `CALIBRA_DOMAIN`, hits `${slug}.shops.${domain}` | reads `RAAYTI_SHOP_DOMAIN`, hits `${slug}.${domain}` |
| `deploy/.env.production.example` | `CALIBRA_DOMAIN=` | `RAAYTI_DOMAIN=` and `RAAYTI_SHOP_DOMAIN=`, both REQUIRED |
| `.github/workflows/images.yml` | `vars.CALIBRA_DOMAIN`, `NEXT_PUBLIC_SHOPS_ROOT=shops.$DOMAIN`, `NEXT_PUBLIC_SITE_URL=https://shops.$DOMAIN` | `vars.RAAYTI_DOMAIN` plus `vars.RAAYTI_SHOP_DOMAIN`; `NEXT_PUBLIC_SHOPS_ROOT=$SHOP_DOMAIN`, `NEXT_PUBLIC_SITE_URL=https://$SHOP_DOMAIN`; the skip gate needs both |
| `deploy/RUNBOOK.md` | `<slug>.shops.<domain>`, `*.shops.<domain>` DNS, `_acme-challenge.shops.<domain>`, cert SANs, env explanation | `<slug>.<shop-domain>`, DNS for `<shop-domain>`, `www.<shop-domain>` and `*.<shop-domain>`, SANs for both apexes, and a rewritten env bullet |
| `apps/web/Dockerfile` example | `NEXT_PUBLIC_SHOPS_ROOT=shops.example.ir` | `example.com` |
| `RESERVED_SLUGS` | (no `errors`) | adds `errors`. Shop slugs are now first-level labels of raayti.com, so every service label must be reserved; the list already had `www`, `api`, `admin`, `console`, `cdn`, `mail`, `status` |

### Dev and test domains, seeds, fixtures

| Old | New |
|---|---|
| `@calibra.dev` and subdomains (seeds, specs, `LoginForm.tsx`, web scripts, the bulk-reset matcher `%@bulk.calibra.dev`) | `@raayti.dev` |
| `calibra.local`, `calibra.localhost`, `demo.calibra.invalid` | `raayti.local`, `raayti.localhost`, `demo.raayti.invalid` |
| house brands "Calibra", "Calibra Kids/Home/Sport/Auto", seeded brand `{ fa: "کلیربا", en: "Calibra", slug: "brand-calibra" }` | "Raayti…", `{ fa: "رایتی", en: "Raayti", slug: "brand-raayti" }` |
| image alt `Calibra mock N` and the importer cleanup matcher `Calibra mock %` | `Raayti mock N`, `Raayti mock %` (same run) |
| fa fixture slugs `kalibra`, `kalibra-admin` | `raayti-fa`, `raayti-fa-admin` (kept distinct from the en slug) |
| case-insensitive filter fixture `@CaLiBrA` | `@RaAyTi` |
| `Sara@Calibra.dev`, `UPPER@CALIBRA.dev`, `Mixed.Case@CALIBRA.dev` (email-lowercasing tests) | `Sara@Raayti.dev`, `UPPER@RAAYTI.dev`, `Mixed.Case@RAAYTI.dev` (mixed case kept) |
| PSP sandbox recordings and `example.com/calibra-sandbox-callback` | `Raayti sandbox check`, `…/raayti-sandbox-callback` |
| Zarinpal refund idempotency marker `calibra:<key>` | `raayti:<key>` (sandbox refunds made before the rename are no longer matched) |

### User-facing copy

| Key / place | en | fa |
|---|---|---|
| admin `Site.name` | Raayti Admin | پنل مدیریت رایتی |
| admin `Login.footerCopyright` | © 2026 Raayti — all rights reserved. | © ۱۴۰۵ رایتی — تمامی حقوق محفوظ است. |
| admin `…attributesReadyDescription` | {count} variation(s) can be generated from the current attributes. (brand dropped, matching the fa text) | unchanged (already brandless) |
| admin `UnknownShop.hint` | …for example yourshop.admin.raayti.ir. | …برای نمونه ⁨yourshop.admin.raayti.ir⁩. (the host is wrapped in U+2068 / U+2069 isolates, the plain-text form of `<bdi>`, because the key is rendered with `t()`) |
| platform `Site.name` | Raayti Console | کنسول رایتی |
| web `Common.poweredBy` | Powered by Raayti | ساخته‌شده با رایتی |
| platform layout description, web `/platform` title, admin `dev/ds` titles, mock SMS inbox `<title>`, mock PSP page | Raayti … | `صندوق پیامک آزمایشی — رایتی` |
| shop-name fallback in mail/SMS (`shop_urls.ts`), sandbox description and shop name, SMS provider check text | Raayti | |
| `LICENSE`, README, AGENTS.md intro, RUNBOOK, docs, JSDoc | Raayti | |

AGENTS.md line 5 and the README intro are rewritten, not just swapped: the "agency baseline that is forked per client" framing is obsolete. The README's "Customising per client" section is removed.

## Persian copy decisions

- **New name:** «رایتی». Three old spellings are matched: «کالیبرا» (correct), «کلیبرا» (a misspelling in web `poweredBy`) and «کلیربا» (transposed letters in seeds, specs and the OpenAPI example).
- **Grammar.** «رایتی» ends in «ی», unlike «کالیبرا». The rules run before the bare-word rule so a future re-run stays correct, even though none of these forms exists in the repo today:
  - The ezafe «کالیبرای X» becomes «رایتی X». The ezafe stays unwritten and «رایتیی» is never produced.
  - The indefinite or adjective «کالیبرایی» becomes «رایتی‌ای», with a ZWNJ.
  - The plural «کالیبراها» or «کالیبرا‌ها» becomes «رایتی‌ها», with a ZWNJ.
- **`poweredBy`** becomes «ساخته‌شده با رایتی» instead of «قدرت‌گرفته از …», which is a calque.
- **Latin hosts inside fa copy** are isolated so the RTL paragraph does not reorder them. This follows the rule that technical terms stay English and are wrapped in bdi.
- **Product copy never names the platform to a shopper** beyond `poweredBy`. Merchant-facing copy names it only where the old copy did.

## Exclusions (not renamed)

| What | Where | Why |
|---|---|---|
| GitHub org/repo `calibra-org/calibra`, git remotes | `AGENTS.md` issue link | Awaits the owner's decision; renaming the org breaks links and remotes |
| The local directory `~/calibra-org/…` (and its path-encoded form `-calibra-org-calibra`) | `apps/api/app/services/dev_demo_catalog/guard.ts` (runtime default for the demo cache), `apps/api/commands/dev_demo_catalog_images.ts`, `apps/api/AGENTS.md`, `apps/web/docs/templates/bazaar.md`, `apps/web/docs/performance.md` (2) | The owner's dotfiles route git identity, SSH key and `gh` account by this directory; the demo importer reads a real directory under it |
| English `Calibrate`, `Calibrated`, `calibrated` | `docs/recommendations.md`, `docs/recommendations-sources.md`, `apps/admin/src/lib/table-view/date-adapter.ts` | Not the brand |
| `Generated by @calibra/spin` as a *legacy* marker | `packages/spin/src/commands/local.ts` | Lets `spin local` recognise an `apps/api/.env` written before the rename (pragma-guarded) |
| `pnpm-lock.yaml` | | Generated: run `pnpm install` |
| `packages/sdk/src/generated/*.d.ts` | | Generated: run the SDK codegen after the OpenAPI rename |
| `node_modules`, `.next`, `dist`, `.turbo`, `.claude/worktrees`, git history | | Not source |
| Untracked state: `.claude/spin/*.json`, `~/.calibra/caddy-ca`, running containers / volumes / networks (`calibra-spin-*`, `calibra-ci-pg`, `calibra-ci-redis`), installed CA files | | Machine state; see the local migration |
| GitHub repository variables (`vars.CALIBRA_DOMAIN`) | repo settings | Outside the repo: the owner creates `RAAYTI_DOMAIN` and `RAAYTI_SHOP_DOMAIN` |
| Third-party names that look related | `glitchtip`, `cart_token`, `__prerender_bypass`, the `next:` Redis prefix, `example.com` | Not ours |
| Persisted history | `platform_audit_log.payload`, `message_deliveries.params`, `infra_samples` labels, sent mail headers, PSP-side refund descriptions | History; leave as recorded |
| This document and the codemod | `docs/rebrand-raayti.md`, `scripts/rebrand-raayti.mjs` | They must name the old brand |

To keep any other line, add a JSDoc `/** rebrand-raayti:keep — <reason> */` to it, or put `rebrand-raayti:keep-next-line` on the line before it. The codemod and `--check` both honour these pragmas.

## Applying it

On `chore/rebrand-raayti`, with a clean tree:

```sh
node scripts/rebrand-raayti.mjs                     # rewrite contents + git mv; prints the summary
pnpm install                                        # regenerate pnpm-lock.yaml for @raayti/*
pnpm --filter @raayti/sdk codegen                   # rebuild the OpenAPI JSON + regenerate SDK types
pnpm format:fix                                     # "raayti" is one character shorter; oxfmt re-wraps
node scripts/rebrand-raayti.mjs --check             # must print "Residue …: none" and exit 0
```

Then run the gate: `pnpm run lint`, `pnpm run format`, `pnpm run typecheck`, the unit tests, `pnpm run build`, Japa, `node ace check:api-docs` and `pnpm --filter @raayti/sdk codegen:check`.

**Japa against the shared CI Postgres** (`calibra-ci-pg`, superuser `calibra`). Do not rename that container or its roles. Create a throwaway database and pass the superuser on the command line. Process env beats `.env.test`.

```sh
docker exec calibra-ci-pg psql -U calibra -d postgres -c "create database raayti_rebrand_test"
pnpm --filter "@raayti/api^..." run build
DB_DATABASE=raayti_rebrand_test PORT=<free> \
  DB_USER=calibra DB_PASSWORD=calibra DB_ADMIN_USER=calibra DB_ADMIN_PASSWORD=calibra \
  DB_SUPERUSER_USER=calibra DB_SUPERUSER_PASSWORD=calibra \
  pnpm --filter @raayti/api test
docker exec calibra-ci-pg psql -U calibra -d postgres -c "drop database raayti_rebrand_test"
```

After the rename, `.env.test` connects as the superuser `raayti` for `DB_USER`, `DB_ADMIN_USER` and `DB_SUPERUSER_USER`. The shared container only has `calibra`, so all three are overridden above. The isolation specs bootstrap `raayti_app` and `raayti_admin` idempotently. Roles are cluster-wide, so the shared container gains them, which is additive. Drop them afterwards with `DROP ROLE raayti_app, raayti_admin` if nothing else uses them. In GitHub CI the service container is created from the renamed `check.yml` as `raayti`, so no override is needed there.

### What the codemod cannot do

1. **Owner, GitHub settings:** create repository variables `RAAYTI_DOMAIN=raayti.ir` and `RAAYTI_SHOP_DOMAIN=raayti.com`, then delete `CALIBRA_DOMAIN`. Until then the Images workflow skips the Next images; it does not fail. `IMAGE_REGISTRY`, `CADDY_DNS_MODULE`, `NODE_IMAGE` and `NPM_REGISTRY` are unchanged.
2. **Owner, DNS:** `raayti.ir` needs records for the apex, `www`, `api`, `console` and `*.admin`. `raayti.com` needs the apex, `www` and `*`. Both zones must sit with a provider the Caddy DNS module supports. The rewritten RUNBOOK lists these records.
3. **Owner, registry:** old `calibra-*` image tags, if any were pushed, are stale; delete them when convenient.
4. **Optional code polish, not required for correctness:**
   - Make the shop-name fallback in `shop_urls.ts` locale-aware («رایتی» for fa shops).
   - Have the platform's `new-shop.tsx` / `DomainsTab.tsx` read the shop root from the environment instead of the hardcoded `raayti.com`.
   - Add a line to `docs/payments/psp-sandbox-results.md` noting that the transcripts were recorded before the rename. They are renamed so they match the renamed recordings.
5. **Out of scope:** README still calls `apps/web` an "intentionally empty placeholder". That was stale before the rename.

## Manual edits

These are the edits made by hand on `chore/rebrand-raayti`, on top of the codemod output (commit "chore: rename Calibra to Raayti across the monorepo"). They contain no old name, so a re-run of the codemod leaves them alone; re-apply them only when a merge conflict drops them.

1. **Residue check in lint** (`package.json`): `"lint:brand": "node scripts/rebrand-raayti.mjs --check"`, and `lint` becomes `pnpm run lint:oxlint && pnpm run lint:ws && pnpm run lint:brand`. CI's lint job runs `pnpm run lint`, so it fails on residue.
2. **CI step name** (`.github/workflows/check.yml`): `Lint (oxlint + @raayti/lint plugin + sherif + old-brand residue check)`.
3. **AGENTS.md, Linting and formatting**: the `pnpm lint` line gains "+ old-brand residue check", followed by a paragraph explaining `lint:brand` and pointing at the codemod and this document.
4. **README.md**: the `pnpm lint` line gains "+ old-brand residue check".

Everything else, including the regex-escaped host fix and the dependency-order fix found by the gate, is in the codemod, so a re-run after the Pages merge applies it too.

## Local development migration

The rename changes the names of things the developer's machine already holds:

- the spin DB roles, database names, SQL functions and seeded emails;
- the bucket name, and the media URLs stored in the DB;
- the Caddy CA directory and the spin hostnames;
- the compose project prefix, for new spins only.

It never stops, removes or renames a container.

The live `local` spin today is compose project `calibra-spin-local`, ports 13132–13154, with volumes `calibra-spin-local_{db,minio,meili,redis,caddy_data,caddy_config,pgadmin,redisinsight}_data`. Its DB is about 300 MB and includes the imported demo catalogs.

### Option 1 (recommended): convert in place, keep the containers

This works because `.claude/spin/local.json` pins `composeProject: "calibra-spin-local"` and the ports. The project name and volumes are reused, and the stored `localhost:<port>` URLs stay valid.

1. **Before pulling the rename**, back up and stop the spin:
   ```sh
   docker exec calibra-spin-local-db-1 pg_dumpall -U calibra > ~/calibra-local-$(date +%F).sql
   just spin-down            # no --purge
   ```
2. Copy (do not move) the CA so the trusted root carries over, and spins still on old code keep working:
   ```sh
   cp -a ~/.calibra ~/.raayti
   ```
3. Pull or merge the rename. `apps/api/.env` still says `Generated by @calibra/spin`, which spin accepts as a legacy marker, and spin rewrites it on the next start.
4. Start only the DB: `docker start calibra-spin-local-db-1`.
5. Rename roles and databases. You cannot rename the role you are logged in as, so use a temporary superuser:
   ```sh
   docker exec calibra-spin-local-db-1 psql -U calibra -d postgres -c "CREATE ROLE tmp_su SUPERUSER LOGIN PASSWORD 'x'"
   docker exec -e PGPASSWORD=x calibra-spin-local-db-1 psql -h localhost -U tmp_su -d postgres -v ON_ERROR_STOP=1 <<'SQL'
   ALTER ROLE calibra RENAME TO raayti;             ALTER ROLE raayti PASSWORD 'raayti';
   ALTER ROLE calibra_app RENAME TO raayti_app;     ALTER ROLE raayti_app PASSWORD 'raayti_app';
   ALTER ROLE calibra_admin RENAME TO raayti_admin; ALTER ROLE raayti_admin PASSWORD 'raayti_admin';
   ALTER DATABASE calibra RENAME TO raayti;
   ALTER DATABASE calibra_test RENAME TO raayti_test;
   SQL
   docker exec calibra-spin-local-db-1 psql -U raayti -d postgres -c "DROP ROLE tmp_su"
   ```
   Renaming a role clears an MD5 password; resetting it, as above, is safe for MD5 and SCRAM alike. Grants and default privileges are stored by OID and survive. If `calibra_infra_dev` exists, it is not created by tracked code, so rename or drop it as you like.
6. Rename the SQL functions in database `raayti` in one transaction, running as `raayti_admin` so ownership is unchanged:
   ```sql
   BEGIN;
   DO $$
   DECLARE r record; def text;
   BEGIN
     -- 1. new functions from the old definitions
     FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'calibra\_%' LOOP
       EXECUTE replace(pg_get_functiondef(r.oid), 'calibra_', 'raayti_');
     END LOOP;
     -- 2. triggers that call them
     FOR r IN SELECT t.oid, t.tgname, c.relname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
              JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal AND p.proname LIKE 'calibra\_%' LOOP
       def := replace(pg_get_triggerdef(r.oid), 'calibra_', 'raayti_');
       EXECUTE format('DROP TRIGGER %I ON %I', r.tgname, r.relname);
       EXECUTE def;
     END LOOP;
     -- 3. the CHECK constraint on inventory_items
     FOR r IN SELECT con.conname, c.relname, pg_get_constraintdef(con.oid) AS d FROM pg_constraint con
              JOIN pg_class c ON c.oid = con.conrelid WHERE pg_get_constraintdef(con.oid) LIKE '%calibra\_%' LOOP
       EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', r.relname, r.conname);
       EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', r.relname, r.conname, replace(r.d, 'calibra_', 'raayti_'));
     END LOOP;
     -- 4. drop the old functions
     FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'calibra\_%' LOOP
       EXECUTE format('DROP FUNCTION %s', r.sig);
     END LOOP;
   END $$;
   COMMIT;
   ```
   Afterwards `SELECT proname FROM pg_proc WHERE proname LIKE 'calibra%'` must return no rows.
7. Rewrite the stored data in database `raayti`, in this order:
   ```sql
   UPDATE media SET url = replace(url, '/calibra-media/', '/raayti-media/'),
                    attributes = replace(attributes::text, '/calibra-media/', '/raayti-media/')::jsonb
     WHERE url LIKE '%/calibra-media/%' OR attributes::text LIKE '%/calibra-media/%';
   UPDATE media SET alt = replace(alt, 'Calibra mock', 'Raayti mock') WHERE alt LIKE 'Calibra mock%';
   UPDATE product_translations SET description = replace(description, '/calibra-media/', '/raayti-media/')
     WHERE description LIKE '%/calibra-media/%';
   UPDATE settings SET value = replace(value::text, '.calibra.localhost', '.raayti.localhost')::jsonb
     WHERE value::text LIKE '%.calibra.localhost%';
   UPDATE tenant_domains SET domain = replace(domain, '.shops.calibra.app', '.raayti.com')
     WHERE domain LIKE '%.shops.calibra.app';
   UPDATE users          SET email = replace(email, 'calibra.dev', 'raayti.dev') WHERE email LIKE '%calibra.dev';
   UPDATE platform_users SET email = replace(email, 'calibra.dev', 'raayti.dev') WHERE email LIKE '%calibra.dev';
   UPDATE orders         SET billing_email = replace(billing_email, 'calibra.dev', 'raayti.dev') WHERE billing_email LIKE '%calibra.dev';
   UPDATE order_addresses SET email = replace(email, 'calibra.dev', 'raayti.dev') WHERE email LIKE '%calibra.dev';
   UPDATE product_reviews SET reviewer_email = replace(reviewer_email, 'demo.calibra.invalid', 'demo.raayti.invalid')
     WHERE reviewer_email LIKE '%demo.calibra.invalid';
   ```
   `media.url` and `media.alt` are strings and `media.attributes` and `settings.value` are jsonb (migrations `1747100000000`, `1747100900000`). Finish with a scan: every text and jsonb column `LIKE '%calibra%'` should match only the `platform_audit_log` and `message_deliveries` history.
8. MinIO. The container still has its old root credentials. Copy the bucket:
   ```sh
   docker start calibra-spin-local-minio-1
   docker run --rm --network calibra-spin-local_default minio/mc sh -c \
     'mc alias set s http://minio:9000 calibra calibra-minio-secret &&
      mc mb -p s/raayti-media && mc anonymous set download s/raayti-media &&
      mc mirror s/calibra-media s/raayti-media &&
      mc admin user add s raayti raayti-minio-secret && mc admin policy attach s readwrite --user raayti'
   ```
   Check the network name with `docker network ls`. The new env authenticates as `raayti`. Adding that user covers the case where the pinned MinIO keeps the old root credentials on existing data. If it still fails, use Option 2 for MinIO only.
9. Optionally flush Redis (`docker start calibra-spin-local-redis-1 && docker exec calibra-spin-local-redis-1 redis-cli FLUSHALL`). Old keys are orphaned by the new prefix anyway. Meilisearch needs nothing.
10. Run `just spin`. The env regenerates with the `raayti_*` roles, the `raayti` DB, the `raayti-media` bucket, `raayti-api-local` and the `*.raayti.localhost` hosts. Log in at `https://<shop>.admin.local.raayti.localhost:13143` as `admin@<shop>.raayti.dev`.
11. In a full spin, delete the old-UID Grafana dashboards or purge the Grafana volume. Browser cookies and storage for the old `*.calibra.localhost` hosts are orphaned.
12. After verifying, run `mc rb --force s/calibra-media`.

The containers and volumes are still named `calibra-spin-local-*`. That is cosmetic; Option 2 renames them.

### Option 2: a new compose project `raayti-spin-local`

1. Do steps 1–2 above.
2. Set `composeProject` in `.claude/spin/local.json` to `raayti-spin-local`. Ports and secrets are keyed by slug and stay the same.
3. Copy every volume except MinIO:
   ```sh
   for v in db_data meili_data caddy_data caddy_config pgadmin_data redisinsight_data; do
     docker volume create raayti-spin-local_$v
     docker run --rm -v calibra-spin-local_$v:/from:ro -v raayti-spin-local_$v:/to alpine cp -a /from/. /to/
   done
   ```
4. Run steps 5–7 against `docker compose -p raayti-spin-local up -d db`.
5. Run `just spin`, which creates a fresh MinIO with `raayti-media`.
6. `mc mirror` from the old MinIO into the new one. Start the old one on another host port, e.g. `-p 19000:9000` on the old volume, and use two `mc` aliases.
7. After verifying, run `docker compose -p calibra-spin-local down -v`.

### Option 3: purge and reseed (simplest, loses local data)

Before pulling, run `just spin-down --purge`; after pulling, run `just spin`. This loses the local DB, including the demo catalogs imported from `~/calibra-org/research/…`. That directory is not renamed, so they can be imported again.

Worktree spins follow the same steps per slug, or a purge. Until a branch merges the rename it runs old code against old names, which keeps working. `~/.calibra` stays in place for those spins.

## Re-running after the Pages branches merge

The `feat/pages-*` branches are written against the old names. After one merges into the line that already carries the rename:

```sh
git switch <branch-with-both>                 # clean tree
node scripts/rebrand-raayti.mjs --dry-run     # expect only the Pages files; "idempotent: yes"; no residue
node scripts/rebrand-raayti.mjs
pnpm install && pnpm --filter @raayti/sdk codegen && pnpm format:fix
node scripts/rebrand-raayti.mjs --check       # exit 0
git commit -am "chore: apply the Raayti rename to <what merged>"
```

Merge conflicts: when a Pages commit edits a line the rename also changed, take the Pages side and re-run the codemod. The codemod only maps old to new, so re-running resolves the names. New SQL functions, metrics, cookies, headers or env names added by Pages under the old brand are renamed by the generic rule with no extra mapping.

If Pages adds a **new migration** that references `calibra_*` functions, that migration is renamed too. Any spin that already ran it needs step 6 of Option 1 again; that step is a no-op when nothing matches.

`node scripts/rebrand-raayti.mjs --check` runs as `lint:brand` inside `pnpm run lint`, so the CI lint job fails as soon as the old name comes back. A branch merged with the old names fails lint until the codemod is re-run on it, which is the point. The script and this document stay as the record, and the `--check` allowlist lives in the script's `PROTECT` list.
