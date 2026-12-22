# AGENTS.md

Single source of truth for AI coding agents (Codex, Claude Code, Cursor, Aider, …) working anywhere in this repository. Rules here are repo-wide. Rules that are only true inside one package or app live in that scope's own `AGENTS.md` and are loaded automatically when an agent works in that directory.

This is **Raayti**, a multi-tenant commerce platform: everything on raayti.com: the marketing landing on the apex, the console and API on `console.` / `api.`, each shop's admin at `dashboard.raayti.com/<slug>` (one sign-in for every shop a person belongs to), and each shop's storefront on `<slug>.raayti.com` or its own domain.

## Monorepo map

- `apps/web/` — Next.js 16 storefront, the **starter template** (`template_key: default`): Host-resolved tenant + runtime branding, catalog, cart, checkout with online payment, OTP account. Tailwind v4, next-intl with Persian default + English RTL toggle.
- `apps/marketing/` — Next.js 16 marketing landing for the apex `raayti.com` (`@raayti/marketing`, port 3003): one static, Persian (`fa` only), light-only page. Copies the admin's Calm Neutral light tokens rather than importing them, never imports `@raayti/panel-kit`, and keeps out of the default `pnpm dev` (`pnpm dev:marketing`).
- `apps/admin/` — Next.js 16 admin panel (App Router, Tailwind v4, next-intl with Persian default + English). Port 3001. Intentionally different design language from `web`.
- `apps/api/` — AdonisJS 7 backend (Lucid ORM on Postgres, VineJS validators, Japa tests, `@adonisjs/i18n`). Source of truth for products / orders / customers / auth. Run via Docker.
- `apps/mcp/` — `@raayti/mcp` (port 3004): the remote MCP server shop members connect AI apps to (`https://mcp.<domain>/mcp`). An OAuth resource server that calls `apps/api` as one grant; holds no database connection. The authorization server lives in `apps/api`, consent in `apps/admin`. Design: [`docs/mcp.md`](docs/mcp.md). **Every new `/api/v1/admin` route must be classified for MCP** and the tool manifest regenerated; see ["Adding an admin route or a tool"](apps/mcp/AGENTS.md#adding-an-admin-route-or-a-tool).
- `packages/sdk/` — framework-agnostic TypeScript client for `apps/api`. Used by `admin` and `platform` (and the future storefront).
- `packages/shared/` — shared **utilities and types only** (cn helper, locale registry). **Not** UI components — the storefront and admin use different design languages by design.
- `packages/composer/` — `@raayti/composer`: the storefront Composer's template-agnostic rules (design document, registry contract, field kinds, validator, commands, hints) and each composable template's manifest (`@raayti/composer/bazaar`). Also owns the blog post body's model, validator and shared rules (`@raayti/composer/post`). Built to `dist` (the API imports it at runtime). Used by `api`, `web` and `admin` (the admin imports only the pure `@raayti/composer/post` subpath). See [`packages/composer/AGENTS.md`](packages/composer/AGENTS.md) and [`apps/web/docs/composer.md`](apps/web/docs/composer.md).
- `packages/links/` — `@raayti/links`: the shop's link model (structured, versioned links that resolve to the target's current localized URL at render time), the kind registry, Persian-aware search folding + ranking, and the link picker's shared list / keyboard / search logic. Built to `dist` (the API imports it). Used by `api`, `web`, `admin` and `composer`. See [`packages/links/AGENTS.md`](packages/links/AGENTS.md) — including how to add a link kind.
- `packages/invoicing/` — `@raayti/invoicing`: the money math of sales invoices (فاکتور / پیش‌فاکتور: discounts, VAT, totals in whole Toman), quantities, amounts in Persian words, and the QR code (`@raayti/invoicing/qr`). Built to `dist` (the API imports it at runtime). Used by `api` (authoritative) and `admin` (live totals); `web` never imports it. See [`packages/invoicing/AGENTS.md`](packages/invoicing/AGENTS.md); the feature's design is [`docs/invoices.md`](docs/invoices.md).
- `packages/panel-kit/` — shared **token-driven base primitives** for the two shadcn operator panels (`apps/admin` + `apps/platform`) only. Source-only, headless: the look comes from each app's `globals.css` tokens. `apps/web` never imports it. See the carve-out under "Share duplicated patterns".
- `toolings/typescript/` — shared `tsconfig` presets.
- `toolings/lint/` — custom oxlint rules (`@raayti/lint`) that enforce the invariants stated here. See [`toolings/lint/README.md`](toolings/lint/README.md).

Scope-specific contracts (read these before authoring inside the scope):

- [`apps/web/AGENTS.md`](apps/web/AGENTS.md) — placeholder stub; read before adding anything to the empty storefront.
- [`apps/marketing/AGENTS.md`](apps/marketing/AGENTS.md) — raayti.com landing: static-only rendering, copied light tokens, violet scope, Persian typography rules, JS/CSS/HTML/DOM budgets.
- [`apps/admin/AGENTS.md`](apps/admin/AGENTS.md) — Next.js admin panel, dense design language, KPI tiles + data tables, locale switcher, locale-forwarding API client.
- [`apps/api/AGENTS.md`](apps/api/AGENTS.md) — AdonisJS layout, `#namespace/*` subpath imports, versioned routes, money in minor units, Accept-Language → i18n flow.
- [`packages/sdk/AGENTS.md`](packages/sdk/AGENTS.md) — framework-agnostic HTTP client, `BackendError` fallback chain, header sanitization, response envelopes (`Resource<T>` / `Paginated<T>`), locale forwarding.
- [`packages/shared/AGENTS.md`](packages/shared/AGENTS.md) — utilities only; no UI components.

## Spinning up a task

Two flavours, pick the right one:

```sh
# Worktree-based spin — fresh worktree + branch + dedicated containers. Use for any
# task that ships as its own PR (features, refactors, experiments).
pnpm spin <slug>
pnpm spin stop <slug>      # add --purge --remove to wipe the DB + worktree

# In-place spin — the stack against the CURRENT checkout. No worktree, no branch. Use
# when you want the stack on the branch you're already on: investigation, hotfixes, or
# a one-off "I just want everything running locally" loop.
just spin                  # equivalent to `pnpm spin local`
just spin-down             # add `--purge` to wipe volumes
just spin-status           # per-service health pills
```

**Spin never opens a PR.** It creates the worktree and the branch and stops there — pushing and opening the PR is a deliberate, separate step once the work is ready.

**Spins are lite by default.** A lite spin runs only what the product needs to serve a request — Postgres, Redis, Meilisearch, MinIO (the media bucket), Mailpit, the Caddy edge, and the datastore browsers (10 containers, plus a one-shot bucket init). The observability estate (Prometheus, Grafana, Loki, Promtail, Tempo, Alertmanager, Uptime Kuma) and GlitchTip are opt-in, because they double the container count and add minutes of health-gate waiting to every bring-up:

```sh
just spin                  # lite
just spin --full           # lite + observability + error tracking, from the start
just spin-upgrade          # promote a running lite spin in place (keeps data + ports)
just spin-downgrade        # drop back to lite, removing those containers
```

Reach for full only when the task is actually about dashboards, traces, alert rules, or error reporting. The raayti.com marketing site is opt-in the same way: `just spin --with-marketing` (or `pnpm spin <slug> --with-marketing`) adds it at `https://www.<slug>.raayti.localhost:<port>/`, and the MCP server for AI apps likewise: `just spin --with-mcp` serves it at `https://mcp.<slug>.raayti.localhost:<port>/mcp` with the API's OAuth endpoints on the same host. Every spin also runs Gotenberg, which prints invoice PDFs (business logic, never opt-in); a spin started before that gets it with `just spin-upgrade --with-pdf` (then restart the API). Anything that reads Grafana/Prometheus/GlitchTip (including the `just spin-metrics` / `just spin-alerts` recipes) needs a full spin.

Each spin gets a dedicated port block in the 13xxx range (deterministic per slug — `local` always lands on the same block), its own docker compose project, and its own `.env` files, so multiple spins (including a `local` alongside one or more worktrees) run side by side without clobbering each other. Nothing binds a default service port — no `5432`, no `6379` — so a spin cannot collide with, or accidentally connect to, an unrelated project's stack on the same machine.

The in-place spin **refuses to start** if `apps/api/.env` exists and wasn't generated by spin. Move it aside (`mv apps/api/.env apps/api/.env.before-spin`) or accept that spin will own the file. Same isolation guarantees as worktree spins.

Full operator guide: [`packages/spin/README.md`](packages/spin/README.md). Design rationale: [#21](https://github.com/calibra-org/calibra/issues/21).

### Agent-facing spin commands

When an agent (Codex, Claude Code, Cursor, …) is investigating a running spin, prefer the JSON / one-URL / one-path commands over grepping pretty tables:

```sh
just spin-status-json           # machine-readable health report — pipe into jq
just spin-list-json             # every spin (worktree + local) as JSON
just spin-url grafana           # → https://grafana.local.raayti.localhost:13xxx/  (just the URL)
just spin-url api               # → http://localhost:13xxx/  (api host port)
just spin-logs api.ndjson       # → absolute path; agent picks tail / jq / less
just spin-metrics               # raw /metrics body — pipe into grep
just spin-alerts                # Prometheus /api/v1/alerts JSON — pipe into jq
```

For worktree-based spins, the same commands accept a slug. Use `pnpm -s spin` (silent) for the
machine-readable ones so pnpm's run banner doesn't end up on stdout ahead of the JSON:

```sh
pnpm -s spin doctor <slug> --json
pnpm -s spin list --json
pnpm -s spin url <slug> grafana
pnpm -s spin logs <slug> api.ndjson
pnpm -s spin metrics <slug>
pnpm -s spin alerts <slug>
```

The exit code communicates state: **0** = success, **2** = scrape failed (api/prom down), **non-zero** for any other error. Agents can branch on the exit code instead of regex-matching stderr.

## Don't reinvent the wheel

Before generating code, search for existing solutions first. Rephrase the request as: "I am looking for code that does [requested functionality], is there existing code that can do this?" If existing code is close but doesn't fully meet the need, prefer extending it (a prop, a variant, a configuration) over reimplementing. Only generate new code when no suitable solution exists and extending is not feasible.

## Share duplicated patterns — carefully

When **logic** or **types** duplicate across `apps/web` and `apps/admin`, extract them to `packages/shared` (or `packages/sdk` if API-shaped).

When **UI components** look similar across `web` and `admin`, **do not** extract — the two surfaces deliberately use different design languages. The storefront is warm + marketing-grade; the admin is dense + data-first. Sharing a `Button` would force both into the lowest common denominator. Each app keeps its own components even at the cost of duplication.

**Carve-out — the two operator panels share base primitives via [`@raayti/panel-kit`](packages/panel-kit).** The rule above is about `web` ↔ `admin` (genuinely divergent design languages). It does **not** apply between the two shadcn operator panels, `apps/admin` and `apps/platform`: their base primitives (`Button`, `Input`, `Dialog`, `Table`, the icon registry, …) are headless and token-driven — appearance comes 100% from each app's `globals.css` token values (`bg-background`, `text-foreground`, `bg-primary`, `ring-ring`, …), never from hardcoded colors in the primitive. The *same* primitive therefore renders admin-styled in admin and platform-styled in platform. So you **share the primitive and diverge the tokens + the composed components** (`Sidebar`, `StatCard`, the screens). Rules:

- Panel-kit primitives stay **token-only** — never a hex/HSL literal in `packages/panel-kit`. The per-panel look lives in each app's `globals.css` + that app's composed components, not in a forked primitive.
- **`apps/web` and `apps/marketing` never import `@raayti/panel-kit`** — both are hand-written Tailwind (no shadcn) and stay out. The package is for the operator panels only. The marketing hero recreates the admin by copying its tokens and class strings, not by importing its primitives.
- Each consuming panel lists `@raayti/panel-kit` in `transpilePackages` (the package ships raw TS source; Tailwind v4 scans the compiled output — there is no `@source` directive).
- Admin-only heavy primitives that depend on app-local modules (`data-grid`, `date-picker`, `combobox`, `rich-text-editor`, …) stay in `apps/admin`; only the neutral intersection moves to panel-kit.

## Sub-agents: read-parallel, write-serial

Parallel sub-agents are **allowed** for codebase research, multi-file audits, and read-heavy analysis.

Parallel sub-agents are **forbidden** for writes that touch shared modules, shared types, or shared style files — sequential edits in the main thread only. Map-reduce writes across genuinely independent files are allowed.

## Dependencies

Never add a dependency to any workspace's `package.json` (`apps/web`, `apps/admin`, `apps/api`, `packages/sdk`, `packages/shared`, `toolings/*`) without explicit user confirmation first — even when the dep is already in the pnpm catalog or already hoisted into `node_modules`. The user wants final say on every package's surface.

Once a dep is approved, install it via the pnpm catalog:

1. Edit `pnpm-workspace.yaml` → `catalogs.default` and add `"pkg-name": "x.y.z"` (match the style used by neighbours — exact pins for most, `^` ranges for the handful that use them).
2. In the consuming `package.json`, reference it as `"pkg-name": "catalog:"`.
3. Run `pnpm install` at the repo root.

Exception: **AdonisJS app dependencies live directly in `apps/api/package.json` with explicit version pins**, not the catalog — they're consumed by only one app and Adonis pins move together. Add new Adonis-ecosystem deps inline there.

Doesn't apply to removing deps, version bumps already discussed, or peer-dep metadata tweaks that don't change the published surface.

This repo is **pnpm-only**. Never run `npm install` / `npm i` / `npm add` — they write a stray `package-lock.json` alongside `pnpm-lock.yaml`. Use the pnpm equivalent (`pnpm install`, `pnpm --filter <pkg> add …`) instead.

## i18n across the stack

- **Storefront + admin frontends** default to Persian (`fa`), with English as a secondary toggle. Locale list is shared via `@raayti/shared/i18n`; each app sets its own `defaultLocale` in its `routing.ts`. RTL flips automatically through `<html dir>` + Tailwind v4 logical utilities (`ms-*` / `me-*` / `text-start`).
- **API backend** (AdonisJS) reads the active locale from the `Accept-Language` request header (set by the SDK from `useLocale()`). Translation catalogs live in `apps/api/resources/lang/{en,fa}/messages.json`. Code, logs, and schema stay in English; only user-facing strings are translated.
- **The SDK** (`@raayti/sdk`) forwards the locale automatically when the consuming app passes `locale: useLocale()` to `createApiClient`. Server-side wrappers (e.g. `apps/admin/src/lib/api.ts`) do this already — use them instead of constructing the client manually.

## Settle-then-persist mutations

For inputs the operator manipulates conversationally — toggles, sliders, status dropdowns, anything where a click on the dot is a transient *thought*, not a *decision* — write through the **settle-then-persist** pattern instead of firing one request per interaction. Two layers cooperate:

**Frontend** — `apps/admin/src/lib/queries/use-settle-mutation.ts`:

```ts
const { pending, isDebouncing, isSaving, setPending, flush } = useSettleMutation({
    committedValue: prefs.emailOptIn,
    mutate: (next) => update.mutateAsync({ channel: "email", opt_in: next }),
});

<Switch checked={pending} onCheckedChange={() => setPending(!pending)} />
```

The hook keeps an optimistic `pending` value that renders instantly. Each `setPending` resets a 1200ms quiet-timer; the network call only fires when the operator stops fiddling **and** the final value differs from `committedValue`. Toggling on→off→on inside the window writes zero requests, not three.

**Backend** — same-value PATCH is a no-op (no history row, no audit row, returns 200 with the current resource). The reference implementation is `apps/api/app/controllers/admin/customer_marketing_controller.ts#update`: it loads the prefs row, compares against the incoming value, and returns early when they match before any side effect. Apply the same shape (`changed: boolean` from the transaction → conditional history + audit) anywhere a flip-back-to-original shouldn't pollute the timeline.

**When to use it**: toggles, switches, segment radios, status dropdowns, sliders, anything that touches `*_history` / audit tables and would be polluted by exploratory clicks. The reference UI is [`apps/admin/src/views/customers/detail/marketing-prefs-card.tsx`](apps/admin/src/views/customers/detail/marketing-prefs-card.tsx).

**When NOT to use it**: discrete commits (a "Save" button, a form submit, an explicit "Add note" / "Delete" action). Those should write immediately so the operator gets a clear acknowledgment. Mid-typing input fields don't need this either — `react-hook-form` + a save-on-blur pattern already debounces correctly without a stateful hook.

**Why both layers**: the frontend collapses noise within one operator's session; the backend collapses noise across separate requests (a second admin operator flipping the same toggle, a refetch that lands a stale value, an automated reconciliation job). Skipping either layer leaks rows.

## Commit messages

Follow Conventional Commits. Default every commit message to **subject-only**; a body must earn its place.

Add a body only when the WHY cannot fit in the subject (hidden constraint, subtle invariant, workaround for a specific bug), when a breaking change needs migration notes, or when a non-obvious consequence would otherwise be missed. Cap bodies at 2–4 short lines (or 1–3 bullets). Never include verification logs, CLI output, or full file lists — the diff shows that.

### Commit scopes match package names

Scopes must be one of the top-level package or app names — never a sub-route or feature folder:

- `apps/web` → `web`
- `apps/admin` → `admin`
- `apps/platform` → `platform`
- `apps/marketing` → `marketing`
- `apps/api` → `api`
- `apps/mcp` → `mcp`
- `packages/sdk` → `sdk`
- `packages/shared` → `ui`
- `packages/panel-kit` → `panel-kit`
- `packages/composer` → `composer`
- `packages/links` → `links`
- `packages/invoicing` → `invoicing`
- `toolings/lint` → `lint`
- `AGENTS.md` / `.claude/` → `agents`

A change to `apps/web/src/views/cart/...` is still `web`, not `cart`. Confirm by running `git log --oneline -20` if in doubt.

## Pull requests

The title is the commit subject — same Conventional Commits format, same scopes as above.

The body is dual-audience, in this order:

- `## Summary` — what shipped and what changed for the user, in PM voice. No file paths, type names, or backticked identifiers; name product surfaces in plain language. Keep it to a few sentences.
- `## Implementation` — the mechanism in one paragraph, then bullets for whatever a reviewer would otherwise have to reverse-engineer from the diff: rejected alternatives, edge cases, breaking-change boundaries. Backticks belong here. No commit-by-commit recap and no file-by-file walkthrough — GitHub already shows both.
- `## Preview` — screenshot or GIF, only when the change is visibly UI-facing.

Never paste the checks you ran (`pnpm lint`, `pnpm typecheck`, …) into the body; CI reports those already.

Apply exactly one label: `Type - Feature` for new capability, `Type - Bug` for corrected behavior, `Type - Refactor` for restructuring without behavior change. The label describes the *impact*, the title prefix describes the *file kind* — they are separate decisions. Leave a PR unlabeled when it genuinely has no behavior impact (dep bumps, typo fixes, CI tweaks); forcing a wrong label pollutes triage views.

## Linting and formatting

The toolchain is **oxc**: [`oxlint`](https://oxc.rs) for linting, `oxfmt` for formatting. There is no ESLint, no Prettier, and no Biome — `eslint` appears only as a devDependency of `toolings/lint`, where it supplies `RuleTester` for the custom rules' unit tests.

```sh
pnpm lint          # oxlint (incl. @raayti/lint rules) + sherif workspace lint + old-brand residue check
pnpm lint:fix      # oxlint --fix
pnpm format        # oxfmt --check
pnpm format:fix    # oxfmt
```

The residue check (`lint:brand`) runs `node scripts/rebrand-raayti.mjs --check` and fails on any leftover of the product's old name. Run the codemod itself (`node scripts/rebrand-raayti.mjs`) to fix a hit; see [`docs/rebrand-raayti.md`](docs/rebrand-raayti.md).

Configuration lives in [`.oxlintrc.json`](.oxlintrc.json) and [`.oxfmtrc.json`](.oxfmtrc.json). `oxfmt` also sorts imports, so there is no separate organize-imports step.

**Suppressions** use the oxlint pragma and must name a rule and a reason:

```ts
// oxlint-disable-next-line nextjs/no-img-element -- external CDN URL; next/image remote-patterns are overkill here
```

The line, block, and JSX (`{/* … */}`) comment forms all work. A suppression without a reason after `--` is not acceptable — the reason is the entire point, and review should reject one that only restates the rule name.

**Repo-specific rules** live in `toolings/lint` and are scoped per directory in `.oxlintrc.json` `overrides`. They encode invariants this file states in prose but that nothing else checks: semantic colour tokens, RTL-safe logical utilities, icons through the `#/icons` proxy, `apps/web` staying out of `@raayti/panel-kit`, and SDK clients being constructed only in `lib/api.ts`. Add a rule rather than a review checklist whenever an invariant fails silently at runtime — the README explains the shape.

Some rules ship at `warn` because existing call sites predate them. A warning is a backlog item, not a licence: do not add new violations of a warned rule.

## Code style (repo-wide)

- Never write inline `//` comments in code; use JSDoc (`/** … */`) blocks instead. Keep `TODO` / `FIXME` / `HACK` / `NOTE` tags and lint or TS pragmas as `//` — those are the exceptions.
- Don't write deeply-nested ternary chains. Two-level cascades (`a ? x : b ? y : z`) are fine inline. Three-level or deeper cascades go in a named helper with early-return `if`/`else` branches — the helper reads like a decision table and accepts new branches cleanly.
- **What text can be selected is one shared policy**, `packages/shared/src/styles/text-selection.css` (its header has the reasoning), imported by every front end: controls, their labels, navigation, popup lists and table headers never select; content and fields always do. It matches elements and roles, so use a real `<button>` / `<label>` / role and write nothing. Never add `select-none` to a control by hand. Only two utilities belong in code: `select-none` in the shared recipe that draws a link as a control, and `select-text` on data worth copying inside a control (an IBAN in a radio card, a phone in a cell that is a button).
- Frontend styling is **Tailwind v4** across both apps. No CSS-in-JS, no Stylex. Compose classes with `cn()` from `@raayti/shared`. `lucide-react` is allowed for icons.
- **Storefront (`apps/web`) stays pure Tailwind** — no shadcn, no Radix, no class-variance-authority. Components are written by hand.
- **The operator panels (`apps/admin`, `apps/platform`) use shadcn-style primitives built on Base UI** (`@base-ui/react`, through `@raayti/panel-kit`) plus class-variance-authority. **No Radix** (`@radix-ui/*`, `radix-ui`) anywhere: compose with Base UI's `render` prop (`<Button render={<Link href={…} />}>…</Button>`), never `asChild`. The admin and storefront are intentionally different design languages — this asymmetry is the rule, not a temporary state.

Scope-specific style rules live in each scope's own `AGENTS.md`. Read those before authoring inside the scope.
