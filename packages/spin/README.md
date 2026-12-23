# @raayti/spin

The developer-local stack orchestrator. One `pnpm spin <slug>` brings the whole Raayti stack up in an isolated, per-slug sandbox — datastores in Docker, the apps (api / queue / admin / web / platform) as host HMR processes — fronted by Caddy with local TLS, plus a web panel and an Ink terminal dashboard.

Spins never touch GitHub: a worktree spin creates a worktree and a branch, and stops there. Opening a PR is yours to do when the work is ready.

This package replaces the legacy `scripts/spin/*.mjs` + `scripts/spin-agent.mjs`. `pnpm spin` and every `just spin*` recipe route through it unchanged.

## Commands

```sh
pnpm spin <slug>                 # worktree spin: fresh worktree + branch + dedicated stack
pnpm spin <slug> --no-web        # skip the storefront (it starts by default)
pnpm spin <slug> --full          # start with observability + error tracking too
pnpm spin <slug> --with-marketing   # also run the raayti.com landing (off by default)
pnpm spin <slug> --with-mcp      # also run the MCP server for AI apps (off by default)
pnpm spin upgrade <slug>         # add observability to a running lite spin (keeps data + ports)
pnpm spin downgrade <slug>       # remove it again, back to lite
pnpm spin stop <slug>            # stop containers + host processes (volumes survive)
pnpm spin stop <slug> --purge --remove   # wipe volumes + drop the worktree/branch

just spin                        # in-place spin against the CURRENT checkout (slug = local)
just spin --with-marketing       # … plus the marketing site at https://www.local.raayti.localhost:<caddy>
just spin --with-mcp             # … plus the MCP server at https://mcp.local.raayti.localhost:<caddy>/mcp
just spin-upgrade --with-pdf     # add the PDF service to a spin started without it, restarting nothing
just spin-upgrade                # promote the in-place spin to full
just spin-downgrade              # drop it back to lite
just spin-down                   # tear the in-place spin down (--purge to wipe volumes)

pnpm spin list --json            # every spin + status (starting/running/stopped/failed)
pnpm spin doctor <slug> --json   # probe every service + each tenant (exit 2 if any down)
pnpm spin status <slug>          # concise status
pnpm spin url <slug> [service]   # one URL to stdout (dashboard, grafana, smtp, …)
pnpm spin logs <slug> [stream]   # print a log path, or stream with -f
pnpm spin metrics <slug>         # api /metrics to stdout (exit 2 if down)
pnpm spin alerts <slug>          # Prometheus alerts via Caddy (exit 2 if down)
pnpm spin seed <slug>            # re-run the demo-tenant seeder
pnpm spin term [slug]            # interactive Ink terminal dashboard
pnpm spin trust [--install]      # trust Caddy's local CA so https://*.raayti.localhost is green
just trust                       # the same thing, the short way (run once per machine)
```

Exit-code contract for agents: **0** ok, **2** down/scrape-failed (`doctor`/`status`/`metrics`/`alerts`), non-zero for command errors.

> For machine-readable output, use **`pnpm -s spin … --json`** (or the `just spin-*-json` recipes). Without `-s`, pnpm prints its run banner to stdout ahead of the JSON. Run from the package directly — `node packages/spin/dist/cli.js … --json` — is also clean.


## Profiles: lite (default) and full

A spin is **lite** unless you ask for more. Lite runs only what the product itself needs to serve a
request, so a bring-up is fast and a spin sitting idle in the background costs little:

| | lite (default) | full (`--full` / `spin upgrade`) |
| --- | --- | --- |
| Datastores | Postgres, Redis, Meilisearch, MinIO (media bucket) | same |
| Mail + edge | Mailpit, Caddy | same |
| Browsers | pgAdmin, Adminer, RedisInsight | same |
| Observability | — | Prometheus, Grafana, Loki, Promtail, Tempo, Alertmanager, Uptime Kuma |
| Error tracking | — | GlitchTip (+ worker) |
| Containers | 10 (+ a one-shot bucket init) | 19 |

Full roughly doubles the container count, and GlitchTip's health gate alone can hold a cold
bring-up for three minutes — which is the whole reason lite is the default. Reach for full when you
are actually working on dashboards, traces, alert rules, or error reporting.

Upgrading is in-place and non-destructive — the database, the seeded tenants and the allocated ports
all survive, because `upgrade` just flips the persisted profile and re-runs the (idempotent)
pipeline: the extra compose files come into scope, only the missing containers get created, and the
api restarts with its OTLP exporter switched on.

```sh
just spin              # lite, ~10 containers
just spin-upgrade      # → full, same data, same ports
just spin-downgrade    # → lite again, observability containers + volumes removed
```

The split is driven by `category: "observability"` in `src/core/catalog.ts`, so adding a service
there automatically keeps it out of lite spins — the compose file set, the Caddyfile routes, the
health gates, and the status/doctor output all read from the same table.

Metas written before profiles existed migrate to **full**, not lite: they were already running the
whole estate, and silently demoting them would strand those containers outside the compose file set
where nothing could clean them up. Run `spin downgrade` to move one to lite deliberately.

## Heap cap for the Next dev servers

Spin starts every `next dev` with `NODE_OPTIONS=--max-old-space-size=4096`. Without it, `next dev`
gives its server half the machine's RAM as V8 heap (24 GB on a 48 GB machine), so a long session can
grow far past what the machine can spare. With the cap, Next's own safety net (it restarts its server
once the heap is 80% full) and the memory guard below both fire at a sane size. Set
`SPIN_NEXT_DEV_HEAP_MB` to change the cap; a `--max-old-space-size` already in your `NODE_OPTIONS` wins.
Most of a dev server's RSS above the heap is Turbopack's native memory, which the cap does not bound;
that is what the memory guard is for.

## Memory guard for the Next dev servers

Turbopack's `next dev` grows over a long session — an admin dev server was measured at 12.7 GB RSS
after 13.5 hours, and past a few GB every request pays for it in GC pauses. The spin agent (the
panel server, which every spin already runs) checks the `admin`, `web` and `platform` dev servers
every 30 s. When one's process group is over the threshold **and idle**, it restarts that one
service the same way the panel's restart button does. The disk cache survives, so the next page
load is warm.

- **Idle** means the service's log (`.spin/logs/<service>.log`) has been silent for the idle window.
  `next dev` logs every request and compile, so a server someone is using is left alone and gets
  restarted at the next quiet moment.
- A service is never restarted within 10 minutes of its last start, so a server whose baseline is
  over the threshold can't loop.
- Each restart is logged to `.spin/logs/agent.log`, for example
  `memory guard: restarting admin — RSS 6380 MB > 6144 MB, idle 214s (pid 12345)`.

| Setting | Default | Env (wins) | Meta (`.claude/spin/<slug>.json`) |
| --- | --- | --- | --- |
| On / off | on | `SPIN_MEMORY_GUARD=off` | `"memoryGuard": { "enabled": false }` |
| Threshold | 6144 MB | `SPIN_MEMORY_GUARD_MAX_RSS_MB` | `"memoryGuard": { "maxRssMb": 8192 }` |
| Idle window | 120 s | `SPIN_MEMORY_GUARD_IDLE_SECONDS` | `"memoryGuard": { "idleSeconds": 300 }` |

The env is read by the agent when it starts, so set it on the `pnpm spin` / `just spin` command
line. Meta edits apply at the next check. A spin started before the guard existed picks it up once
its agent process restarts (`spin stop` then start it again).

## Media object storage (MinIO)

Product images and uploads never touch the server disk — the api writes them to an S3-compatible
bucket (ArvanCloud Object Storage in production). Every spin runs its own MinIO so dev exercises the
exact same S3 code path: the S3 API is published on the spin's `minio` port, the console is at
`https://storage.<slug>.raayti.localhost` (login `raayti` / `raayti-minio-secret`), and the
one-shot `minio-init` container creates the `raayti-media` bucket with an anonymous GetObject-only
policy (objects are readable by URL, the bucket is not listable). The `MEDIA_*` vars in
`apps/api/.env` are rendered by spin; `--purge` drops the bucket volume with the rest.

The port role was appended at offset 22 (`PORTS_PER_SLOT` 22 → 23). Older metas backfill it as
`base + 22`; if that collides with a neighbouring spin, `pnpm spin stop <slug> --purge --remove` and
re-spin to get a fresh block.

## Marketing site (opt-in)

`--with-marketing` on `local`, `start` and `upgrade` also runs `apps/marketing` (raayti.com) as a
`next dev` host process at `https://www.<slug>.raayti.localhost:<caddy-https>` (`www.` because the
bare `<slug>.raayti.localhost` is this panel). It is off by default because every `next dev` costs
RAM; without the flag no marketing process starts, even on a spin that ran it before. Its
`apps/marketing/.env.local` is rendered once the spin has a marketing port (site URL = that Caddy
host, `API_BASE_URL` = this spin's API), so an operator's own file is only replaced
after the first `--with-marketing`. Without a spin, `pnpm dev:marketing` on :3003 still works.

Signing up works in every spin: the API runs with `SIGNUP_MODE=open` and the `mock` SMS driver, so the
code a sign-up or a phone sign-in asks for is on the API's own page, `$(just spin-url api)__mock/sms`,
and nothing is texted. The admin gets the phone sign-in tab and, once the spin has the marketing site,
a link to its `/signup` (`MARKETING_URL`).

The role was appended at offset 23 and the slot stride grew 23 → 24 (`TOTAL_SLOTS` 43 → 41, so
41 × 24 = 984 still fits 13xxx). Unlike earlier roles, `marketing` is **not** backfilled from
`base + 23`: on a meta allocated with stride 23 that is the next slot's `db` port. Such a meta keeps
all 23 ports and gets its marketing port, the first time it opts in, from the overflow range
13989–13999, which no slot layout of either stride uses; the choice is persisted. New allocations
also skip any slot that overlaps a port another meta stores, since a stopped stride-23 spin's block
straddles two stride-24 slots. `test/meta.test.ts` pins the stride-23 case.

## MCP server (opt-in)

`--with-mcp` on `local`, `start` and `upgrade` also runs `apps/mcp` (`docs/mcp.md`) as a host process
(`pnpm --filter @raayti/mcp dev`: `tsdown --watch`, restarting `node dist/server.js` on each rebuild)
behind `https://mcp.<slug>.raayti.localhost:<caddy-https>`. That host is shaped like production's
`mcp.<domain>`: `/.well-known/oauth-authorization-server` and `/oauth/*` go to this spin's API
(rewritten to `/api/v1/oauth/*`), everything else to the MCP server, unbuffered. `just spin-url mcp`
prints the host and `just spin-logs mcp` its log.

Once the spin has an MCP port it renders `apps/mcp/.env.local` (public URL = that Caddy host, the API
over loopback, the service secret and request-state key) and turns MCP on in `apps/api/.env`
(`MCP_ENABLED`, `MCP_PUBLIC_URL`, the service secret, the assertion key, and
`MCP_INTERNAL_CIDR=127.0.0.1/32,::1/128`, because both run on the host). The three secrets are derived
from the spin's app key, so they stay the same across re-renders.

`mcp` has no slot offset at all (`OVERFLOW_ROLES` in `core/ports.ts`): growing the stride again would
push the layout past 13xxx. Every spin takes its MCP port from the overflow range the first time it
opts in, and the meta keeps it.

## PDF service (always on)

Every spin runs [Gotenberg](https://gotenberg.dev), the container that prints sales invoices as PDFs
(`docs/invoices.md` §8), from `docker/pdf/docker-compose.gotenberg.yml`. Invoice PDFs are business
logic, so a spin without them is not the product (owner's call, 2026-12-22). It is a headless Chromium:
a ~700 MB image, then 150 to 450 MB of RAM (capped at 512 MB). A checkout from before the service (an
old worktree branch) starts without it and says so.

`spin upgrade <slug> --with-pdf` adds it to a spin that is running without it and touches nothing else:
the profile stays, no other container is recreated and no host process restarts. It writes
`GOTENBERG_URL` to `apps/api/.env`; **restart the API** (the panel's restart button) so it reads it.
The next start does all of this on its own.

`withPdf` in the meta records that the spin runs it, so `spin stop` keeps naming its compose file. The
port comes from the overflow range, like `mcp`'s, and is published on `127.0.0.1` only.

## Trusting the local CA

Caddy mints a root CA on first boot and the compose file mounts `~/.raayti/caddy-ca` into its `pki/authorities/local`, so **one root signs every spin on the host**. Trust it once and every current and future spin is covered; it also survives `spin stop --purge`, which only drops per-spin volumes.

```sh
just trust          # the whole thing
just trust-linux    # additionally add it to the Linux system store (sudo)
```

**On WSL the Windows store is the one that matters.** The stack runs in WSL but the browser is a Windows process reading the Windows certificate store, so trusting the CA inside WSL alone leaves Chrome and Edge at `ERR_CERT_AUTHORITY_INVALID`. `just trust` imports into `Cert:\CurrentUser\Root`, which needs no elevation, verifies the import by SHA-1 thumbprint, and no-ops when the cert is already there. Restart the browser afterwards — it caches the store.

Two details worth knowing if it ever misbehaves:

- Caddy writes the CA as root *inside the container*, so on the host it is `-rw------- root` and a plain read fails with `EACCES`. `trust` reads it back through a throwaway container that mounts the same directory, which is why it needs no `sudo`.
- `wslpath -w` yields a `\\wsl.localhost\…` UNC path that `certutil` frequently cannot read, so the cert is staged into the Windows `%TEMP%` before importing.

## Surfaces

- **CLI** — `commander`, with a `pnpm spin <slug>` → `start` bare-slug alias.
- **Web panel** — served at `https://<slug>.raayti.localhost` (the dashboard). React 19 is **bundled** into `dist/agent/client.js` (no CDN — works under sanctioned-cloud / offline networks). Shows the service grid, per-tenant shop cards, live SSE logs, and confirm-gated actions (restart / reseed / migrate). Bound to `127.0.0.1`.
- **TUI** — `pnpm spin term`, an Ink (k9s-style) dashboard: sandbox picker → services + tenants + live log pane; `r` restart, `l` logs, `o` open URL, `?` help.

All three render the **same** `buildSnapshot()` contract.

## Multi-tenant

The admin is **one host for every shop**, with the shop in the path (`docs/multi-workspace.md` §2.1); storefronts stay per shop. The canonical operator URLs are on the Caddy-TLS scheme:

```
https://admin.<slug>.raayti.localhost          (admin: sign in once, pick a shop)
https://admin.<slug>.raayti.localhost/aurora   (shop "aurora"'s admin)
https://aurora.web.<slug>.raayti.localhost     (storefront for shop "aurora")
https://console.<slug>.raayti.localhost        (platform control plane)
```

Sign in as `team@raayti.dev` (owner of aurora, admin of mehr, staff of kasra) to exercise the switcher and the role gates, or as a shop's owner (`admin@bulk.raayti.dev` for aurora); every dev password is `Passw0rd1!`. The spin writes `ADMIN_ORIGIN` for the API (every admin link it builds starts there) and `NEXT_PUBLIC_ADMIN_ROOT=admin.<slug>.raayti.localhost` for the admin, and no per-shop `ADMIN_URL_TEMPLATE` for the API. With `--with-marketing` the landing gets `ADMIN_URL_TEMPLATE=<admin origin>/{slug}`, so its signup handoff and sign-in links land on this spin's admin. The panel's Logins card lists the team account next to the shop owners.

The bare `web.<slug>` apex is the platform "unknown shop" page by design. Seeded shops (`aurora`, `mehr`, `kasra`) get explicit Caddy blocks; ad-hoc tenants are issued on-demand certs (authorized by the panel's `/api/caddy/ask`). Run `just trust` once per machine so the local CA is trusted (untrusted TLS is the usual cause of "multi-tenant looks broken"). `doctor` probes each shop through Caddy (its path on the admin host, its storefront host), so a broken shop route fails loudly.

## Isolation

Each spin gets a deterministic 23-role port block in 13xxx (`sha256(slug)` → slot), its own `raayti-spin-<slug>` compose project, its own `.env` files, and per-spin secrets. State lives **in-repo** at `.claude/spin/<slug>.json` (survives `--remove`; readable from any worktree). The role/offset table is **append-only** — never reorder it (see `ports.test.ts`).

## Develop

```sh
pnpm --filter @raayti/spin build       # tsdown two-build (node CLI/TUI/server + browser panel)
pnpm --filter @raayti/spin dev         # tsdown --watch
pnpm --filter @raayti/spin typecheck
pnpm --filter @raayti/spin test        # vitest
```

`prepare` builds `dist/` on `pnpm install`, so a fresh clone runs `pnpm spin` with no manual build.
