set dotenv-load := true

mod api-docs "docs/api/mod.just"

# --- one-letter aliases for the recipes typed most often ---------------------
alias r := ready
alias b := build
alias i := install
alias t := test
alias tc := typecheck
alias l := lint
alias fmt := format
alias d := dev
alias u := up
alias s := spin
alias sd := spin-down

default: dev

# === dependencies + workspace bootstrap ======================================

# Install workspace dependencies via pnpm (catalogs honoured; npm is hook-blocked).
install:
    pnpm install

# Copy .env.example → runtime .env files where missing + warn about drift.
env-sync:
    @node scripts/env-sync.mjs

# Nuke build artefacts, caches, and node_modules across the workspace + worktrees.
clean:
    find . \( -name 'node_modules' -o -name '.pnpm' -o -name '.turbo' -o -name 'build' -o -name '.next' -o -name '.cache' -o -name 'dist' -o -name 'coverage' -o -name 'playwright-report' -o -name 'test-results' \) \
    	-type d -prune -print -exec rm -rf '{}' \;
    find . -type f -name 'tsconfig.tsbuildinfo' -exec rm -f {} +

# Clean + reinstall + reset the dev database. Use after a long break or botched merge.
fresh: clean install env-sync db-reset

# === dev infra (lightweight per-checkout layer) ==============================

# Bring up the per-checkout containers (postgres + pgadmin + mailpit + redis + adminer).
db-up:
    cd apps/api && docker compose up -d --wait

# Stop the per-checkout containers (volumes survive, data persists).
db-down:
    cd apps/api && docker compose down

# Wipe the dev db volume + bring it back fresh + re-migrate ("clean slate" button).
db-reset: env-sync
    cd apps/api && docker compose down -v
    @just db-up
    @just migrate

# Tail the Postgres container logs.
db-logs:
    cd apps/api && docker compose logs -f db

# Open a psql shell inside the Postgres container.
db-shell:
    cd apps/api && docker compose exec db psql -U $${DB_USER:-raayti} -d $${DB_DATABASE:-raayti}

# === spin: the stack against the current checkout ==============================
#
# `just spin` brings the stack up on the current checkout — no worktree, no branch. For
# worktree-based per-task spins, use `pnpm spin <slug>` directly; see
# packages/spin/README.md and the spin-task skill.
#
# Spins are LITE by default: Postgres, Redis, Meilisearch, Mailpit, the Caddy edge and the
# datastore browsers — everything the product itself needs, and nothing else. Add the
# observability estate with `just spin-upgrade` (or start with `just spin --full`).

# Bring up the lite stack (caddy + datastores + meilisearch) in-place. `--full` adds observability.
spin *args:
    @pnpm spin local {{ args }}

# Promote the in-place spin from lite to full — adds observability + error tracking, keeps the data.
spin-upgrade *args:
    @pnpm spin upgrade local {{ args }}

# Drop the in-place spin back to lite — removes observability + error tracking, keeps the data.
spin-downgrade:
    @pnpm spin downgrade local

# Tear down the in-place spin. Pass `--purge` to also drop docker volumes.
spin-down *args:
    @pnpm spin local stop {{ args }}

# Per-service health pills for the in-place spin (up/down + URL).
spin-status:
    @pnpm spin local status

# JSON variant of spin-status — pipe into jq for scripted health checks.
spin-status-json:
    @pnpm -s spin doctor local --json

# Inventory every persisted spin (worktree-based AND `local`), with status + ports.
spin-list:
    @pnpm spin list

# JSON variant of spin-list — pipe into jq.
spin-list-json:
    @pnpm -s spin list --json

# Print one URL from the in-place spin to stdout. Default service: dashboard.
spin-url service='dashboard':
    @pnpm -s spin url local {{ service }}

# Print the absolute log path for the in-place spin. Default stream: api.ndjson.
spin-logs stream='api.ndjson':
    @pnpm -s spin logs local {{ stream }}

# curl the in-place spin's /metrics endpoint → stdout (pipe into grep / awk).
spin-metrics:
    @pnpm -s spin metrics local

# Query the in-place spin's Prometheus /api/v1/alerts → stdout (pipe into jq).
spin-alerts:
    @pnpm -s spin alerts local

# On WSL this imports into the WINDOWS CurrentUser root store, which is the one Chrome and
# Edge read: the stack runs in WSL but the browser is a Windows process, so trusting the CA
# inside WSL alone still leaves the browser at ERR_CERT_AUTHORITY_INVALID. No elevation
# needed, and it is idempotent. One root signs every spin, so future spins are covered too.

# Trust the local CA so https://*.raayti.localhost is green. Run once per machine.
trust:
    @pnpm -s spin trust

# Also add the CA to the Linux system store (curl/node inside WSL). Needs sudo.
trust-linux:
    @pnpm -s spin trust --install

# === staging rehearsal: deploy/bootstrap.sh against a local "VPS" container ======
#
# A privileged Ubuntu 24.04 container (systemd + sshd) plays the server; deploy/remote.sh drives the
# real bootstrap over ssh. Ports 14080/14443/14022/14500 on 127.0.0.1 — never spin's 131xx.
# See deploy/RUNBOOK.md §Rehearse locally.

# Full rehearsal: build images once → VPS → bootstrap → mail checks → re-run → smoke test (incl. mail delivery + DKIM) → tear down.
staging-rehearsal *args:
    @deploy/rehearsal/rehearsal.sh all {{ args }}

# Remove the rehearsal containers + VPS volumes (`--purge` also drops the built images).
staging-rehearsal-down *args:
    @deploy/rehearsal/rehearsal.sh down {{ args }}

# Build + push the four staging images into the rehearsal registry (`--rebuild` to force).
staging-rehearsal-build *args:
    @deploy/rehearsal/rehearsal.sh build {{ args }}

# === dev servers (host) ======================================================

# Bring up db + migrations + every dev server. Storefront :3000, admin :3001, api :3333.
up: install env-sync db-up migrate
    pnpm dev

# Like `up` but only the api dev server.
up-api: install env-sync db-up migrate
    pnpm dev:api

# Like `up` but only the storefront (assumes api is already running elsewhere).
up-web: install env-sync
    pnpm dev:web

# Like `up` but only the admin panel (assumes api is already running elsewhere).
up-admin: install env-sync
    pnpm dev:admin

# Run dev servers without touching docker (assumes db is already up).
dev: install env-sync
    pnpm dev

# Stop the dev infra containers (preserves volumes).
down: db-down

# === adonisjs ace ============================================================

# Ensure the two multi-tenant Postgres roles exist (idempotent; needs a superuser DB_SUPERUSER_*).
bootstrap-roles: env-sync
    pnpm --filter @raayti/api exec node ace db:bootstrap-roles

# Run pending Lucid migrations as raayti_admin (BYPASSRLS). Roles are bootstrapped first.
migrate: env-sync bootstrap-roles
    pnpm --filter @raayti/api exec node ace migration:run --connection=postgres_admin

# Roll back the last migration batch (as raayti_admin).
migrate-rollback: env-sync
    pnpm --filter @raayti/api exec node ace migration:rollback --connection=postgres_admin

# Run every Lucid seeder (the small dev dataset) as raayti_admin so it can write across tenants.
seed: env-sync
    pnpm --filter @raayti/api exec node ace db:seed --connection=postgres_admin

# Seed the bulk dataset (~100k products / 500k users / ~100k orders). Idempotent.
bulk-seed: env-sync
    pnpm --filter @raayti/api exec node ace db:bulk-seed

# Clear the whole Bentocache. For targeted: `just ace 'cache:clear --tags=catalog:products'`.
cache-clear: env-sync
    pnpm --filter @raayti/api exec node ace cache:clear

# Run an arbitrary Ace command — e.g. `just ace 'make:controller orders'`.
ace arg: env-sync
    pnpm --filter @raayti/api exec node ace {{ arg }}

# === build / test / quality ==================================================

# Build every package + app via turbo.
build:
    pnpm build

# Run the full unit + functional Japa suite (api) and Vitest suites (everywhere else).
test *args:
    pnpm test {{ args }}

# Run the admin e2e suite.
test-e2e-admin *args:
    pnpm --filter @raayti/admin run test:e2e {{ args }}

# Run tsc --noEmit across every workspace.
typecheck:
    pnpm typecheck

# Run all linters (oxlint + custom @raayti/lint rules + sherif).
lint:
    pnpm lint

# Apply format:fix across the workspace.
format:
    pnpm format:fix

# Ready-for-PR-review gate: format + lint + typecheck + build + test.
ready: format lint typecheck build test

# === api docs ================================================================

# Build the OpenAPI docs bundle into docs/api/dist/ and serve it on :5055.
docs-dev:
    @just api-docs::dev

# Bundle both storefront and admin OpenAPI specs into docs/api/dist/.
docs-build:
    @just api-docs::build

# Run redocly lint across both storefront and admin specs.
docs-lint:
    @just api-docs::lint

# Diff the live Adonis router against the bundled OpenAPI specs (fails on new drift).
docs-check:
    pnpm --filter @raayti/api-docs run build:json
    TRANSMIT_TRANSPORT=none QUEUE_DRIVER=sync LIMITER_STORE=memory CACHE_DRIVER=memory pnpm --filter @raayti/api exec node ace check:api-docs
