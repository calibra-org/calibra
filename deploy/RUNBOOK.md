# Raayti production runbook

One VPS, one Docker Compose stack, everything self-hosted. Written for an Iranian host
(ArvanCloud, Pars Pack, Asiatech): assume Docker Hub, npm, GitHub, Let's Encrypt and foreign SaaS can
be slow, filtered or cut during disruptions, and plan so the running system needs none of them.

All commands run on the VPS from `/srv/raayti/deploy` (a checkout of this directory) unless noted.

## Contents

1. [One-shot setup (bootstrap.sh)](#one-shot-setup-bootstrapsh)
    - [Operating this as an agent](#operating-this-as-an-agent)
    - [Logs, summaries and diagnostics](#logs-summaries-and-diagnostics)
    - [Staging](#staging)
    - [GitHub staging environment](#github-staging-environment)
    - [Rehearse locally](#rehearse-locally)
    - [Iran network notes](#iran-network-notes)
2. [Architecture](#architecture)
    - [Storefront cache](#storefront-cache)
3. [First-time server setup](#first-time-server-setup)
4. [DNS](#dns)
5. [TLS](#tls)
6. [Environment file](#environment-file)
7. [Bootstrap sequence](#bootstrap-sequence)
8. [Routine deploy](#routine-deploy)
9. [Migrations](#migrations)
10. [Rollback](#rollback)
11. [Backups and restore](#backups-and-restore)
    - [Media object storage](#media-object-storage)
    - [PDF service](#pdf-service)
    - [Email](#email)
12. [Secrets rotation](#secrets-rotation)
13. [Observability and alerting](#observability-and-alerting)
    - [Infrastructure monitoring (console)](#infrastructure-monitoring-console)
14. [Custom shop domains](#custom-shop-domains)
15. [Opening signup](#opening-signup)
16. [MCP server](#mcp-server)
17. [Scaling notes](#scaling-notes)
18. [Incident checklist](#incident-checklist)
19. [Known gaps](#known-gaps)

## One-shot setup (bootstrap.sh)

`bootstrap.sh` turns a fresh Ubuntu 24.04 or 26.04 VPS into a running stack: it does everything in
[First-time server setup](#first-time-server-setup), [Environment file](#environment-file) and the
[Bootstrap sequence](#bootstrap-sequence), in that order. It is idempotent and resumable, so run it
again after fixing anything. Those manual sections stay as the reference for what it does.

You need: a VPS (root ssh with a key), the image tag the [Images workflow](#github-staging-environment)
pushed for this environment, and a registry the server can pull from.

From your machine (nothing on the server needs GitHub):

```sh
cat > deploy/staging.env <<'EOF'              # *.env in deploy/ is git-ignored
RAAYTI_ENV=staging
RAAYTI_DOMAIN=staging.raayti.com
RAAYTI_REGISTRY=registry.example.ir/raayti
RAAYTI_TAG=<sha>-staging
REGISTRY_USERNAME=<read-only user>
REGISTRY_PASSWORD=<read-only token>
CADDY_TLS_MODE=http
EOF
deploy/remote.sh root@<vps-ip> probe --registry registry.example.ir/raayti   # can the box reach everything?
deploy/remote.sh root@<vps-ip> plan --config deploy/staging.env              # what would change
deploy/remote.sh root@<vps-ip> bootstrap --yes --config deploy/staging.env   # do it
```

Or on the server itself, as root, from a copy of `deploy/`:

```sh
./bootstrap.sh --yes --env staging --domain staging.raayti.com \
  --registry registry.example.ir/raayti --tag <sha>-staging --registry-user <u> --registry-password-file /root/token
```

Without `--yes` and with a terminal, it asks for anything missing. Any `.env` key can go in the
`--config` file (SMTP, SMS, `MEDIA_S3_*`, …) or be passed as `--set KEY=VALUE`; everything else is
generated. `bootstrap.sh --help` lists every flag.

The steps, each recorded in `/var/lib/raayti/bootstrap.state`:

| Step | Does | Fails with |
|---|---|---|
| `preflight` | root, Ubuntu 24.04 or 26.04 (others refused unless `--allow-untested-os`), RAM/disk warnings, 80/443 free, curl present | 10 |
| `probe` | network table + mirror choice (see [Iran network notes](#iran-network-notes)) | 11 |
| `system` | apt mirror + timeouts, upgrade, base tools (jq, age, rclone, ufw…), UTC | 11 |
| `docker` | Docker CE from Docker's repo (or a mirror, or Ubuntu's `docker.io`), `daemon.json` merged, validated, backed up, rolled back if dockerd won't start | 12 |
| `harden` | `deploy` user in the docker group (gets root's ssh keys), ufw 22/80/443, unattended upgrades, swap file when RAM < 8 GB | 10 |
| `layout` | copies `deploy/` to `/srv/raayti/deploy` (or `--repo URL --ref REF`) | 13 |
| `env` | writes `.env` (0600) from the example: your values, generated secrets (never overwritten later), object storage | 13 |
| `registry` | registry reachable (with timeouts), `docker login` with a read-only token | 14 |
| `pull` | `docker compose pull` of everything but the [PDF service](#pdf-service), 3 attempts with a timeout, explains missing tags / auth / stalls | 14 |
| `datastores` → `roles` → `migrate` → `seed` | [Bootstrap sequence](#bootstrap-sequence) steps 1–4 | 15 |
| `operator` | first console operator, only if none exists; password → `/root/raayti-credentials/console-operator.txt` | 15 |
| `demo` | staging only by default: shop `demo-shop` with its owner login in `/root/raayti-credentials/demo-shop-owner.txt` | 15 |
| `release` | `./deploy.sh <tag>` (records the release for rollbacks) | 16 |
| `volta` | staging only, every run: seeds the test shop Volta (`electro`) when it is missing or the database was reset; owner login → `/root/raayti-credentials/volta-owner.txt` (see [Staging](#staging)) | 15 |
| `mail` | outbound port 25, PTR + A of `MAIL_HOSTNAME`, the DKIM key, SPF / DKIM / DMARC checked on 1.1.1.1 / 8.8.8.8; writes the records to create into `/var/lib/raayti/mail-dns.txt` (see [Email](#email)) | never (warnings + next actions) |
| `tls` | DNS vs public IP; waits for a trusted certificate and explains a failure from Caddy's log | 17 |
| `verify` | all services running; api, console, `dashboard.<domain>/` and the demo shop (`dashboard.<domain>/<slug>/`, the storefront) answer through Caddy | 16 |

Secrets are never printed. Generated passwords go to root-only files and the output names the file.

### Operating this as an agent

The scripts are built to be driven over ssh by an agent: non-interactive by default when stdin is not
a terminal, colours only on a terminal, a JSON summary, distinct exit codes, resumable steps.

1. `deploy/remote.sh <target> probe --json --registry <registry>`: check reachability first. Exit
   11 means apt or Docker Hub (and every mirror) or the registry is unreachable; the `note` field says
   which host stalled and how.
2. `deploy/remote.sh <target> plan --config <file>`: read what would change.
3. `deploy/remote.sh <target> bootstrap --yes --json --config <file>`: the last stdout line is the
   JSON summary (`status`, `exit_code`, per-step `status`/`duration_s`/`exit_code`, the chosen
   mirrors, URLs, `credential_files`, `next_actions`). The run log and summary are copied to
   `deploy/.runs/<host>/`.
4. On failure: read the exit code (table below) and the failing step in the summary; the log
   (`deploy/remote.sh <target> logs`, or the copy in `deploy/.runs/`) ends with a diagnostics report.
   Fix the cause, then re-run only what is needed: `bootstrap --yes --only <step>` or
   `--from <step>`. Completed steps are skipped unless `--force-step <step>`.
5. `deploy/remote.sh <target> status` and `deploy/remote.sh <target> diagnose [--json]` at any time;
   `deploy/remote.sh <target> logs <service> -n 300` for one container; `deploy/remote.sh <target>
   deploy <tag>` for later releases.
6. Mail: the summary's `mail` object holds `port25` (`ok` / `blocked`), the public IP and one entry
   per DNS record (`status`: `ok` / `missing` / `wrong`, `expected`, `found`); unmet ones are also in
   `next_actions`. After the owner creates the records (and the PTR), re-check with `bootstrap --yes
   --only mail --json`, then prove delivery with `deploy/remote.sh <target> mail-test --to <address>
   --json`: `status` is `sent` (the recipient's server accepted it), `deferred` or `bounced` with the
   receiver's `reason`, and the exit code is 0 only for `sent`. Ask the owner to check the inbox and
   the spam folder.

| Exit | Class | Typical fix |
|---|---|---|
| 0 | ok | |
| 2 | usage | wrong flag |
| 10 | preflight / hardening | not root, disk full, something else on 80/443 |
| 11 | network / mirror | `--ubuntu-mirror`, `--docker-hub-mirror`, `--mirrors iran` |
| 12 | Docker install | Docker apt repo blocked (it falls back to `docker.io`), bad `daemon.json` (restored automatically) |
| 13 | configuration | missing value, bad domain, `dns` mode without token, production without object storage |
| 14 | registry | tag not pushed for this environment, token, registry unreachable from the country |
| 15 | database | migration or seeder error (see the log) |
| 16 | release / health | `deploy.sh` health gate; `docker compose logs api` |
| 17 | TLS | no trusted certificate; the summary says why (see [TLS](#tls)) |
| 18 | ssh | `remote.sh` cannot reach the box, or the user has no passwordless sudo |
| 19 | mail (`mail-test` only) | not delivered: the JSON's `reason` names the receiver's answer or the block; see [Email](#email) |

### Logs, summaries and diagnostics

| Path (on the server) | What |
|---|---|
| `/var/log/raayti/bootstrap-<UTC>.log`, `bootstrap-latest.log` | every command bootstrap ran (redacted), its output, exit code and duration; a diagnostics report after a failure |
| `/var/log/raayti/deploy-<UTC>.log`, `deploy-latest.log` | every `deploy.sh` run, same treatment |
| `/var/log/raayti/latest.json` | last bootstrap summary |
| `/var/lib/raayti/bootstrap.state` | completed steps and the probe's mirror decisions |
| `/root/raayti-credentials/` | generated logins (0600) |
| `/var/lib/raayti/mail-dns.txt` | the mail DNS records (A, PTR, SPF, DKIM, DMARC) to create, from the last `mail` step |

Values of secret-looking `.env` keys and every generated password are masked as `********` in logs,
JSON and diagnostics; the whole log is swept once more when the run ends. `--verbose` adds bash
tracing to the log (also redacted). `bootstrap.sh diagnose` (or `remote.sh <target> diagnose`) prints
the report on demand: OS, CPU/RAM/disk/inodes, docker version/info/daemon.json, `compose ps`, the
last 200 lines of every unhealthy/exited service, listening ports, DNS of the configured hosts vs the
public IP, the probe table (including the outbound port-25 rows `smtp-out-25`), the mail section (PTR /
A / SPF / DKIM / DMARC status, the DKIM selector, the MTA queue and its last 60 log lines; never the
DKIM key), firewall, the `.env` keys with values masked, and the step state.

### Staging

Staging is the same stack with `RAAYTI_ENV=staging`:

- Every host answers with `X-Robots-Tag: noindex, nofollow` and a disallow-all `/robots.txt` (Caddy).
- A demo shop is provisioned (`--no-demo-shop` to skip).
- The test shop **Volta** (`electro`, `dashboard.<domain>/electro`, `electro.<shop domain>`) is
  always there: the `volta` step runs on every bootstrap and seeds it whenever it is missing (first
  run, or a database reset). It is the local `dev:demo-shop --slug=electro` shop (~500 Digikala
  electronics products with photos, reviews, orders, banners, deals, blog posts), allowed on staging only by
  the owner's call (2026-12-07): the photos and texts belong to Digikala and the brands, so
  production never carries it, and the `dev:demo-*` commands refuse a deployment without
  `RAAYTI_ENV=staging` + `DEMO_CONTENT_ON_STAGING=true` (the step passes the opt-in per run; `.env`
  never holds it). Fetched pages and photos live on the `raayti_demo_cache` volume, so a re-seed
  reads the cache. The owner login (`admin@electro.raayti.dev`, a generated password) is in
  `/root/raayti-credentials/volta-owner.txt`. `--no-volta` skips it; rehearsals set
  `STAGING_VOLTA=none`. Re-seed from scratch: archive the shop in the console, then
  `bootstrap.sh --only volta`.
- Without `MEDIA_S3_*`, media goes to an on-box MinIO (compose profile `objectstore`, public reads at
  `https://media.<domain>/raayti-media`, needs a `media.<domain>` DNS record). Production refuses
  this unless you pass `--objectstore minio`.
- Its own image set: the admin/web/marketing images bake the staging domains in, so build them
  through the `staging` GitHub environment and deploy `<sha>-staging`. The staging apex
  (`staging.raayti.com`) serves the landing with `noindex`, as staging should.
- Mail goes out through the on-box MTA from `no-reply@<staging domain>` (its own SPF / DKIM / DMARC,
  separate from production's), HELO `mail.<staging domain>`. A staging server needs its own PTR
  like production; until then expect spam folders. SMS stays the `log` driver until you add `SMS_*`;
  signup can be tried before that ([Opening signup](#opening-signup)).

### GitHub staging environment

Create it once; the Images workflow then builds a staging set on demand. Nothing here is created
automatically.

```sh
gh api -X PUT repos/calibra-org/calibra/environments/staging
gh variable set RAAYTI_DOMAIN      --env staging --body staging.raayti.com
gh variable delete RAAYTI_SHOP_DOMAIN --env staging 2>/dev/null || true   # one apex: shops follow RAAYTI_DOMAIN
gh variable set IMAGE_REGISTRY     --env staging --body registry.example.ir/raayti   # omit for ghcr.io/<owner>
gh variable set MEDIA_PUBLIC_URL   --env staging --body https://media.staging.raayti.com   # + /raayti-media with the on-box MinIO
gh secret   set REGISTRY_USERNAME  --env staging          # push credentials (omit both for GHCR)
gh secret   set REGISTRY_PASSWORD  --env staging
# only for CADDY_TLS_MODE=dns; raayti.com's zone is on Cloudflare (DNS only, proxy off):
gh variable set CADDY_DNS_MODULE   --env staging --body github.com/caddy-dns/cloudflare

gh workflow run images.yml --ref main -f environment=staging
gh run watch
```

Images from a non-production environment are tagged `<sha>-staging` and `main-staging`, so a shared
registry never mixes them with production's `<sha>` / `main`. `NODE_IMAGE` / `NPM_REGISTRY` are not
needed: GitHub's runners build outside Iran. The server only needs a **read-only** token for the
registry (`REGISTRY_USERNAME` / `REGISTRY_PASSWORD` in the bootstrap config).
`deploy/registry-token.sh --config <file>` makes that one for private GHCR images: it opens the
token page with only `read:packages` ticked, verifies the token can pull every image, and writes
both keys into the config (0600).

### Rehearse locally

`just staging-rehearsal` runs the whole thing against a container that plays the VPS:

- `raayti-rehearsal-vps`: Ubuntu 24.04 with systemd and sshd, privileged, no Docker preinstalled.
  `deploy/remote.sh` reaches it over real ssh (127.0.0.1:14022, a throwaway key in
  `deploy/rehearsal/.state/`) and runs the real `bootstrap.sh`, which installs Docker from Docker's
  apt repo, writes `daemon.json` and brings the stack up inside it.
- `raayti-rehearsal-registry` (registry:2 on 127.0.0.1:14500): the five images are built once with
  the staging domain (`staging.raayti.localhost`, one apex like `staging.raayti.com`: shops at
  `<slug>.staging.raayti.localhost` beside `api.` / `console.`) and pushed
  there; the VPS pulls them like the real server pulls from the real registry.
- `raayti-rehearsal-mirror`: a Docker Hub pull-through cache standing in for an in-country mirror.
- `raayti-rehearsal-fakemirror` (HTML 200 for every path) and `raayti-rehearsal-stall` (accepts TCP,
  never speaks): the probe test asserts both are rejected, with the right note.
- `raayti-rehearsal-mx` (Mailpit, API on 127.0.0.1:14825): the "MX" of the test domain
  `example.test`. Bootstrap routes that domain to it (`MAIL_TRANSPORT_MAP`), so the VPS's MTA delivers
  over SMTP like it would to Gmail. Outbound port 25 is "blocked" on purpose (`SMTP_PROBE_HOSTS` is a
  black-holed TEST-NET address): `rehearsal.sh mail-assert` checks that the `mail` step reports it, and
  the missing PTR, as next actions while the bootstrap still exits 0. The smoke test then runs
  `bootstrap.sh mail-test` through the api (STARTTLS to the MTA, certificate pinned) and `--direct`,
  and checks on arrival: status `sent`, a DKIM signature that verifies against the published key
  (`deploy/rehearsal/dkim-verify.mjs`), `d=` the From domain, the From address and the HELO name; plus
  that the storefront container cannot reach the MTA and that no SMTP port is published.
- Flow: build (if missing) → up → probe test → bootstrap → mail assertions → second bootstrap (must
  converge) → `deploy/rehearsal/smoke.sh` → down. Edge on 127.0.0.1:14080 / 14443 (TLS `internal`).

```sh
just staging-rehearsal                 # everything; KEEP=1 just staging-rehearsal leaves it running
deploy/rehearsal/rehearsal.sh ssh      # shell on the "VPS"
deploy/rehearsal/rehearsal.sh smoke    # smoke test only
just staging-rehearsal-down            # remove containers + VPS volumes, keep the built images
just staging-rehearsal-down --purge    # also the registry/mirror volumes and images
just staging-rehearsal-build --rebuild # rebuild the images after code changes
deploy/rehearsal/rehearsal.sh build --rebuild api   # only the api image
```

Only resources named `raayti-rehearsal*` are touched. Skipped in the container: ufw and swap (they
would act on the host). The first build takes the longest (four Next/Adonis images, one at a time,
after waiting for any other busy build or test run; about 4–5 minutes with a warm BuildKit cache on a
8-core box); later rehearsals reuse them. A rehearsal then takes about 3.5 minutes, and the "VPS"
peaks around 2 GB of RAM. A failed bootstrap copies `/var/log/raayti` out to
`deploy/rehearsal/.state/logs/`; `remote.sh` also saves the run log in `deploy/.runs/127.0.0.1/`.

Not covered by the rehearsal: real DNS, ACME/Let's Encrypt (TLS is `internal`), inbound filtering,
the real registry's auth, RAM limits as the VPS sees them (`/proc/meminfo` shows the host), and real
mail delivery: a real MX lookup, a real PTR, SPF / DMARC evaluation by Gmail or Outlook, and the
inbox-or-spam verdict (`mail-test` against a real mailbox on the server covers those).

### Iran network notes

Field measurements from an ArvanCloud Tehran Ubuntu 24.04 server, 2026-08-16 and 2026-09-06 (another
project's `IRAN-MIRRORS.md`). **Re-measure: mirrors decay.** `bootstrap.sh probe` does that for you.

- **Docker Hub** is very slow or blocked; `docker.arvancloud.ir` (digests match upstream) and
  `docker-mirror.liara.ir` work as `registry-mirrors`. Liara's own docs publish invalid
  `daemon.json`; bootstrap validates the file with `dockerd --validate`, keeps a backup and restores
  it if dockerd does not come back.
- **Ubuntu apt**: `https://mirror.arvancloud.ir/ubuntu` (Release byte-identical, `-security`
  included), fallback `http://ir.archive.ubuntu.com/ubuntu`. Docker's own apt repo is untested from
  Iran: bootstrap probes it and falls back to Ubuntu's `docker.io` + `docker-compose-v2`.
- **Alpine** `mirror.arvancloud.ir/alpine`, **npm** `https://package-mirror.liara.ir/repository/npm/`
  (image builds only; CI builds outside Iran). GitHub and PyPI are fine upstream.
- **Stalls, not refusals**: some hosts complete TCP and then hang on the TLS ClientHello. Every
  network call here has a connect and a total timeout plus retries, and the probe reports
  "accepted TCP then stalled on the TLS handshake" by host.
- **False 200s and stale mirrors**: Liara's PECL path answers an HTML page for every path;
  `mirror.0-1.ir` was ~6 months stale. The probe fetches a real artifact (an apt `Release` file, its
  `Date:`, a registry `/v2/` header and an image manifest) instead of trusting the status code.
  Never use: `mirror.0-1.ir`, Liara's `/pecl`, `mirror.iranserver.com`, `*.iranrepo.ir` (wrong
  certificate), `mirror.liara.ir`, `registry.docker.ir` (35× slower), `hub.hamdocker.ir`.
- **Mirror choice** (`--mirrors`): `auto` uses a mirror only when upstream fails or is slower than
  3 s on the probe; `iran` forces mirrors; `none` never uses them. `--ubuntu-mirror`,
  `--docker-apt-mirror`, `--docker-hub-mirror` override per ecosystem (still content-checked). The
  decision is logged and saved in the state file.
- **Image registry**: GHCR can be slow or blocked from Iran. Prefer an in-country registry
  (`vars.IMAGE_REGISTRY` in the GitHub environment); `probe` checks the configured one.
- **Let's Encrypt HTTP-01 depends on the host**: it failed on one Arvan server ("Timeout after
  connect": inbound filtering) and worked first time on another. Bootstrap's default `http` TLS mode
  tries it; on failure the `tls` step prints which case it is and the fallbacks: DNS-01 through the
  ArvanCloud DNS API (`github.com/caddy-dns/arvancloud`), ArvanCloud CDN in front, or an uploaded
  certificate. A bare IP or nip.io/sslip.io name cannot get a certificate.
- **ArvanCloud CDN** in front truncates uploads above its body-size limit: raise it to at least
  25 MB (imports, media) before enabling it.

## Architecture

| Host | Service | Notes |
|---|---|---|
| `<domain>` (the apex) | `marketing` (Next, :3003) | raayti.com, the landing: CSP, `X-Frame-Options: DENY`, pages cached 5 min (+5 stale) |
| `www.<domain>`, `<shop-domain>`, `www.<shop-domain>` | Caddy | 301 to `https://<domain>` |
| `api.<domain>` | `api` (AdonisJS, :3333) | `/metrics`, `/health/ready`, `/internal/*` refused at the edge; so is `/api/v1/signup` (only the marketing server calls them, over `http://api:3333`). The access log redacts sales-invoice link tokens |
| `console.<domain>` | `platform` (Next, :3002) | Agency control plane |
| `dashboard.<domain>` | `admin` (Next, :3001) | Shop admin: one host for every shop, the shop in the path (`dashboard.<domain>/<slug>/…`), one sign-in per person. The app sets a nonce CSP; the access log redacts invitation paths and `token` / `code` / `request` / `next` values |
| `mcp.<domain>` | `mcp` (Node, :3004) + `api` | The MCP server for AI apps ([MCP server](#mcp-server)): `/mcp` and its resource metadata from `mcp`; the OAuth metadata and `/oauth/*` rewritten to the api's `/api/v1/oauth/*` (which `api.<domain>` refuses). The access log redacts `request` / `code` values |
| `<slug>.<shop-domain>` | `web` (Next, :3000) | Storefront, one wildcard. The access log redacts sales-invoice link tokens (`/i/<token>`, the PDF path, `t` values) |
| any other host | `web` | Custom shop domains, on-demand TLS; the same access log |

`<domain>` is the apex (`RAAYTI_DOMAIN`): `raayti.com` in production, `staging.raayti.com` on
staging. `<shop-domain>` is the same apex unless `RAAYTI_SHOP_DOMAIN` names a separate one. The apex
serves the marketing landing (`apps/marketing`), and `www.` (plus, with two apexes, the shop apex and
its `www.`) 301 to it; `media.<domain>` serves the media bucket read-only (`MEDIA_ORIGIN`).

The marketing image bakes its origin in at build time: only `NEXT_PUBLIC_SITE_URL=https://raayti.com`
builds an indexable site. Build production's marketing image from the production environment and
never retag a staging one for production: it would answer 200 everywhere while serving `noindex`, a
disallow-all `robots.txt` and staging canonicals. `deploy.sh` checks this on production
(`marketing_origin`: the apex `robots.txt` must not disallow `/`, the home canonical must be
`https://<domain>`) and, when it fails, rolls the landing alone back to its previous image.

On one apex the shop wildcard `*.<domain>` also matches `api.`, `console.`, `media.`, `mail.`, …
They are kept apart in three layers:

1. **Caddy** routes an exact site before a wildcard, and the shop wildcard answers a bare 404 for every
   reserved platform label (`@platform_label` in the Caddyfile), so `grafana.<domain>` or
   `staging.raayti.com`'s parent labels never reach a storefront.
2. **The API** never resolves a tenant for a platform host and the on-demand TLS gate refuses one
   (`isPlatformHost`: either apex, any reserved label, anything deeper than one label), and a custom
   domain on either apex is refused (`E_DOMAIN_RESERVED`).
3. **Shop slugs** cannot take a reserved label: `apps/api/app/services/platform/reserved_slugs.ts`
   (mail/DNS names, environments, ops UIs, product words), enforced when a shop is created (console and
   `tenant:create`); slugs cannot be renamed. Its spec fails when the Caddyfile or compose gains a host
   the list lacks. An existing shop whose slug became reserved is logged at api boot
   (`reserved_slug_check`): rename it in the database and tell the owner.

`deploy/rehearsal/edge-layouts.sh` runs the real Caddyfile against stub apps in both layouts (one
apex, two apexes) and asserts where every host lands.

Session cookies are host-only and `__Host-` prefixed in production (`__Host-admin_session`,
`__Host-platform_session`, `__Host-raayti_session`, …): a shop page on `<slug>.<domain>` cannot set a
cookie for `.<domain>` that shadows them (cookie tossing). Changing the names logs everyone out once.
The admin session is one per person on `dashboard.<domain>` (it carries no shop; every request names its
shop in the path).

Mail: `mail` is the stack's own send-only MTA (Postfix + OpenDKIM, built on the server from
`deploy/mail/`). The api, the workers and GlitchTip hand it mail on the internal `mail` network; it
signs with DKIM and delivers to the recipients' MX servers. See [Email](#email).

PDFs: `gotenberg` (headless Chromium) prints sales invoices for the api, alone with it on the internal
`pdf` network. See [PDF service](#pdf-service).

Background processes (same image as `api`):

- `worker` runs `node ace queue:work --queue=default,imports,exports,messages`, one replica by default. It
  registers the cron schedules (billing renew 01:00, dunning 09:00, usage rollup 00:30, domain
  recheck 03:00, health compute hourly, all Asia/Tehran) and consumes `mail.sendLater`.
- `scheduler` runs busybox crond for `cart:purge` (nightly) and `payments:reconcile` (every 5 min).
  See `cron/crontab`.

Data: `postgres` (17, volume `postgres_data`), `redis` (password, AOF, volume `redis_data`),
`api_storage` volume mounted at `/app/storage` in api + worker (import/export files; media lives in
the bucket, see "Media object storage").
Postgres and Redis sit on the internal `data` network, which has no egress and no published ports.

All three Next apps call the API **server-side** on the internal network (`http://api:3333`):
the storefront through `WEB_API_BASE_URL`, the admin and the console through `PANEL_API_BASE_URL`
(their `API_BASE_URL`). No call pays for a TLS handshake or a Caddy hop. Browsers still use
`https://api.<domain>`, baked into the images as `NEXT_PUBLIC_API_BASE_URL`. Each app hands the API
the browser's IP from Caddy's `X-Real-IP` as `X-Forwarded-For`, and the API trusts that header only
from Caddy and the apps' edge addresses (`TRUST_PROXY`), so per-IP limits count visitors, not
containers.

**Caddy compresses, the apps do not.** The Next apps run with `compress: false`, so every response
is encoded once, at the edge, as zstd when the browser accepts it (else gzip), and a streamed page
is flushed as it arrives. Do not turn Next's compression back on: Caddy passes an encoded body
through as is, so browsers would get Next's per-chunk gzip again.

### Storefront cache

Shop pages are prerendered shells cached per shop and URL (see `apps/web/docs/performance.md` §8).

- `web` keeps its page/data cache in a dedicated `cache-redis` (`volatile-lru`, no persistence,
  `CACHE_REDIS_MAXMEMORY`, `requirepass CACHE_REDIS_PASSWORD`). The two share their own internal `cache`
  network; `web` is NOT on `data` (no Postgres, api Redis, Meilisearch or docker socket proxy). It is
  never the api's `redis`: page shells are large, and under pressure they must evict each other, not
  the api's keys. Every entry has a TTL, so eviction never touches the tag ledger (no TTL); if the
  ledger is lost anyway (flush, misconfigured policy) a new ledger epoch makes every older entry a
  miss. Not-found renders never reach Redis, and each shop may write at most `CACHE_SHOP_QUOTA_MB`
  (default 64) of entries an hour. Every `web` replica shares it, so a page one replica rendered is
  served by all of them.
- After every write the api busts what it changed: a signed POST to `http://web:3000/internal/revalidate`
  (`STOREFRONT_REVALIDATE_SECRET`, same value on api and web). One tag ledger in `cache-redis` carries the
  bust to every replica. Caddy answers 404 for `/internal*` on every public host. Without the secret
  pages refresh only on the 5-minute safety TTL.
- `cache-redis` down is not an outage: each replica falls back to its own memory (slower first renders,
  busts reach only the replica that got the webhook until it returns). The webhook answers 503 then, so
  the api retries it.
- Cart, checkout, account and the Composer editor are never cached (the editor runs in Next's Draft
  Mode; Caddy appends `Vary: Cookie` for both the editor and the Draft Mode cookie).
- Optimized images live on the `web_next_cache` volume.

## First-time server setup

Target: Ubuntu 24.04 or 26.04 LTS (apt suites follow the detected release; Docker CE's repo answers 403 from Iran, so Ubuntu's docker.io packages are used there), 4 vCPU / 8 GB RAM / 80 GB SSD or more, a public IPv4 address.
`bootstrap.sh` does all of this (steps `system`, `docker`, `harden`, `layout`, `registry`); the list
is the manual reference.

1. **OS basics**: `apt update && apt -y upgrade`, set the timezone to UTC (`timedatectl set-timezone UTC`),
   create a sudo user, turn off SSH password login, set up unattended-upgrades.
2. **Docker Engine + compose plugin**. If `download.docker.com` is unreachable, use an in-country
   mirror of the Docker apt repo (ArvanCloud and other providers publish one) or your host's image
   with Docker preinstalled.
3. **`/etc/docker/daemon.json`**, then `systemctl restart docker`:

   ```json
   {
     "registry-mirrors": ["https://<in-country Docker Hub mirror>"],
     "log-driver": "json-file",
     "log-opts": { "max-size": "20m", "max-file": "5" },
     "live-restore": true,
     "userland-proxy": false
   }
   ```

   The mirror only covers public base images (postgres, redis, caddy). Raayti's own images come
   from `RAAYTI_REGISTRY`. `userland-proxy: false` keeps real client IPs on published ports.
4. **Firewall** (ufw): allow `22/tcp`, `80/tcp`, `443/tcp` and `443/udp`, deny everything else.
   Only Caddy publishes ports. Never publish Postgres, Redis or the app ports.
5. **Checkout**: `git clone` (or `rsync`) this repo's `deploy/` directory to `/srv/raayti/deploy`.
   Nothing else from the repo is needed on the box.
6. **Registry login**: `docker login <registry>` with a **read-only** pull token.
7. **Backup tooling**: `apt install -y age rclone rsync`. See [Backups and restore](#backups-and-restore).

## DNS

Point all of these at the VPS IP (A records, plus AAAA if you have IPv6):

Production (`raayti.com`):

```
raayti.com                   A  <prod-ip>     apex → the marketing landing
www.raayti.com               A  <prod-ip>     → 301 to raayti.com
raayti.com                   TXT "google-site-verification=…"   Search Console (domain property), once
api.raayti.com               A  <prod-ip>
console.raayti.com           A  <prod-ip>
dashboard.raayti.com         A  <prod-ip>     the shop admin, dashboard.raayti.com/<slug>
mcp.raayti.com               A  <prod-ip>     the MCP server (AI apps); *.raayti.com covers it too
*.raayti.com                 A  <prod-ip>     <slug>.raayti.com, storefronts
media.raayti.com             A  <prod-ip>     media (Caddy in front of the bucket)
mail.raayti.com              A  <prod-ip>     HELO name of the MTA (+ PTR at the server host, see Email)
```

Staging (`staging.raayti.com`, in the same zone or a delegated one):

```
staging.raayti.com           A  <staging-ip>
www.staging.raayti.com       A  <staging-ip>
api.staging.raayti.com       A  <staging-ip>
console.staging.raayti.com   A  <staging-ip>
dashboard.staging.raayti.com A  <staging-ip>
mcp.staging.raayti.com       A  <staging-ip>
*.staging.raayti.com         A  <staging-ip>
media.staging.raayti.com     A  <staging-ip>
mail.staging.raayti.com      A  <staging-ip>
```

`bootstrap.sh` prints this list for the server it sets up. With a separate `RAAYTI_SHOP_DOMAIN`,
add `<shop-domain>`, `www.<shop-domain>` and `*.<shop-domain>` instead of the shop wildcard above.

Wildcard notes:

- A DNS wildcard covers **one** label: `*.raayti.com` answers `aurora.raayti.com`, not
  `x.staging.raayti.com` (hence `*.staging.raayti.com`). Neither wildcard ever points at the wrong
  server. `*.<domain>` covers `dashboard.<domain>` and `mcp.<domain>`, but list them explicitly
  anyway; `bootstrap.sh` does and its `tls` step checks they resolve.
- An explicit record wins over the wildcard, and a name that exists at any depth blocks the wildcard
  for itself: once `staging.raayti.com` or `*.staging.raayti.com` exists, `staging.raayti.com` is no
  longer covered by `*.raayti.com`. So production's wildcard never leaks into staging.
- A wildcard certificate has the same one-label rule. `*.raayti.com` covers `dashboard.raayti.com`
  (one label), but Caddy asks for an exact `dashboard.raayti.com` certificate for its exact site anyway.
- Company mail on the same apex (an MX at a mailbox provider, its SPF) does not collide: shops can
  never be called `mail`, `smtp`, `mx`, `autodiscover`, …; `mail.raayti.com` above is this server's
  sending name, so a mailbox provider's own host names go under another label (`mx.`, `imap.`).

Optional: a `CAA` record that allows only the CA(s) you use.

Mail needs its own records (`mail.<domain>` A, the server IP's PTR, SPF, DKIM, DMARC): the
bootstrap `mail` step prints them with their exact values. See [Email](#email).

Leave CDN proxying (ArvanCloud "cloud" mode) **off** for `api.` at first. SSE streams and large
uploads behave best when they hit the origin directly. If you put the CDN in front later, set
`CADDY_TRUSTED_PROXIES` to the CDN's edge ranges and use `CADDY_TLS_MODE=files` with an origin
certificate.

## TLS

`CADDY_TLS_MODE` in `.env` picks the mode. A wildcard certificate (`*.<shop-domain>`) needs **DNS-01** or an uploaded certificate; HTTP-01 cannot issue wildcards, so
the `http` mode issues one certificate per host instead. `dashboard.<domain>` is an exact site in every
mode: it gets its own certificate at start-up (`http`, `dns`) or is covered by the uploaded
`*.<domain>` SAN (`files`).

### A0. `http`: ACME HTTP-01 per host (bootstrap's default; try it first)

Stock Caddy, no DNS API. `api.`, `console.`, `dashboard.`, `mcp.` and the apexes get a certificate
at start-up; each shop (`<slug>.<shop-domain>`) gets one on its first visit (on-demand TLS). The ask
goes to a loopback Caddy site that asks the api, which approves only live, active shops, so a stranger cannot make Caddy
burn rate limits on random subdomains. The first visit to a new shop takes a few seconds longer.

It needs Let's Encrypt to reach the server on :80/:443 from abroad. Some Iranian hosts filter that
(TCP is accepted, then the HTTP fetch stalls: `urn:ietf:params:acme:error:connection … Timeout after
connect`). `bootstrap.sh`'s `tls` step detects it in Caddy's log and exits 17; switch to A (DNS-01
through the ArvanCloud DNS API), B behind the ArvanCloud CDN, or B with a bought certificate.
`bootstrap.sh --only tls` re-checks after a change.

### A. `dns`: ACME DNS-01 (recommended)

Caddy proves domain control by writing a TXT record through your DNS provider's API. It needs no
inbound traffic from the CA, which is what you want when international inbound traffic is filtered.

1. Find a caddy-dns module for wherever the zone is hosted (<https://github.com/caddy-dns>). If
   the zone sits with a provider that has no module (check ArvanCloud's current status before you
   choose), use **acme-dns** instead:
   - Run acme-dns (<https://github.com/joohoi/acme-dns>) on a small second host, or use any
     acme-dns endpoint you trust.
   - Add one-time CNAMEs: `_acme-challenge.<domain>` and
     `_acme-challenge.<shop-domain>` → `<id>.<acme-dns-host>`.
   - Module: `github.com/caddy-dns/acmedns`. Its Caddyfile config is a block, so edit the
     `(tls-dns)` snippet in `caddy/Caddyfile` to match the module's README.
   - Zone hosted at **Cloudflare** (raayti.com, DNS only, every record unproxied so shoppers reach
     the Iranian origin directly): module `github.com/caddy-dns/cloudflare`
     (`CADDY_DNS_PROVIDER=cloudflare`, `CADDY_DNS_API_TOKEN=<token>`, an "Edit zone DNS" token scoped
     to the one zone). Cloudflare may suspend accounts it ties to Iran; the fallback is pointing the
     nameservers back at the registrar (ParsPack) and switching to `http` mode.
   - Zone hosted at **ArvanCloud DNS**: module `github.com/caddy-dns/arvancloud`
     (`CADDY_DNS_PROVIDER=arvancloud`, `CADDY_DNS_API_TOKEN=<API key>`, single-argument form as in
     `(tls-dns)`). Its README warns the free plan allows one IP per A record.
2. Build the Caddy image with that module: set the repo variable `CADDY_DNS_MODULE`, and the
   Images workflow pushes `raayti-caddy:<sha>`. Or build it by hand with `caddy/Dockerfile` on a
   machine that can reach the Go proxy. Set `CADDY_IMAGE` to that image.
3. Set `CADDY_DNS_PROVIDER` and `CADDY_DNS_API_TOKEN`. Point `CADDY_DNS_RESOLVERS` at resolvers the
   VPS can reach; Caddy uses them to wait for the TXT records to propagate.
4. If Let's Encrypt itself is unreachable, set `CADDY_ACME_CA` to another ACME CA (ZeroSSL, or
   your own step-ca for an internal-only staging box).

### B. `files`: an uploaded certificate

Use this when DNS-01 is impossible or you put ArvanCloud CDN in front (the CDN serves its own edge
certificate, and you install the origin certificate here). Get one certificate whose SANs cover
`<domain>`, `*.<domain>`, `<shop-domain>` and `*.<shop-domain>`. Then:

```sh
install -m 600 fullchain.pem privkey.pem caddy/certs/
docker compose restart caddy
```

Renewal is manual: put a reminder 30 days before expiry, plus an Uptime Kuma certificate-expiry
monitor.

### C. `internal`: Caddy's own CA

For staging or smoke tests only. Browsers will show warnings.

Certificates and ACME accounts live in the `caddy_data` volume, so back it up with the rest of
`/var/lib/docker/volumes` snapshots or just let it re-issue. Certificates renew about 30 days
before expiry, which means a short outage of the CA does not take the site down.

## Environment file

```sh
cp .env.production.example .env && chmod 600 .env
```

Fill every value marked REQUIRED. compose refuses to start while one is empty. The file lists
**every** variable the stack reads, with comments. How the pieces fit:

- `RAAYTI_DOMAIN` (the apex, raayti.com) derives the api, console, `dashboard.` and `mcp.` hosts, the API's `ADMIN_DOMAIN_SUFFIX` (the admin host; every admin link the API builds
  is `https://dashboard.<domain>/<slug>/…`), the console/admin `ALLOWED_ORIGINS` and, unless `RAAYTI_SHOP_DOMAIN` names
  a separate shop apex, the `<slug>.raayti.com` storefront hosts, `SHOP_DOMAIN_SUFFIX` and the
  storefront origins. The admin/web images must be **built** for the same domain: CI variable
  `RAAYTI_DOMAIN` (and the optional `RAAYTI_SHOP_DOMAIN`) feeds `NEXT_PUBLIC_API_BASE_URL`,
  `NEXT_PUBLIC_ADMIN_ROOT`, `NEXT_PUBLIC_SHOPS_ROOT` and `NEXT_PUBLIC_CONSOLE_URL`. If they disagree,
  storefront hosts resolve to "unknown shop" and admin links point at the wrong host. The wildcard
  (`*.raayti.com`) needs
  DNS at a provider the Caddy DNS module supports for DNS-01 (see [DNS](#dns)).
- The API refuses to boot in production without `ALLOWED_ORIGINS`. compose sets it for you.
- `TRUST_PROXY` is Caddy's fixed IP (`CADDY_IP`) plus the apps' dynamic edge range (`EDGE_IP_RANGE`).
  That makes `request.protocol()` / `host()` / `ip()` reflect the real client, so media URLs come out
  as `https://` and rate limits key on the client instead of on Caddy or a Next container.
- `SMS_DRIVER=log` accepts every SMS and delivers nothing (it logs metadata only, never the body).
  Fine for an operator-only pilot, **not** for real shoppers: set `SMS_DRIVER=kavenegar|smsir|ghasedak`
  + `SMS_API_KEY` + `SMS_FROM` (required for smsir / ghasedak) + `SMS_TEMPLATE_OTP`. Before go-live,
  prove the key with `SMS_LIVE_CHECK=true node ace sms:provider-check <driver>` (credit check; add
  `--to=09… --template=…` for one real send) and, for Kavenegar, paste
  `https://<api>/api/v1/webhooks/sms/kavenegar?token=$SMS_WEBHOOK_TOKEN` as the line's status callback.
- Shops may bring their own SMS account (admin → Settings → Notifications → SMS). Their API key is
  encrypted with `APP_KEY`: **rotating `APP_KEY` silently disconnects every shop-owned SMS account**
  (sends fall back to the platform account until the shop re-enters its key) and changes the per-shop
  delivery-report URLs. The worker must run the `messages` queue and the cron schedules
  (`messages-sweep` re-dispatches overdue/quiet-hours-held SMS every 10 minutes).
- Quiet hours (default 22:00–08:00 Tehran, per shop) hold order-update SMS until morning; OTP and
  password resets are never held. A queue of "held" SMS in the morning is expected, not an incident.
- Mail defaults to the on-box MTA (`SMTP_HOST=mail`, port 25, STARTTLS with its certificate pinned by
  `SMTP_TLS_CA_FILE`). A provider instead: STARTTLS is required in production (`SMTP_PORT=587`),
  `SMTP_SECURE=true` for implicit TLS on 465. See [Email](#email).
- `MEDIA_S3_*`, `MEDIA_ORIGIN` and `MEDIA_PUBLIC_URL` are required — see [Media object storage](#media-object-storage).
- `STOREFRONT_REVALIDATE_SECRET` (`openssl rand -hex 32`) turns on instant storefront cache busts; the
  web image's build also needs `RAAYTI_TAG` (CI passes the git sha) for skew protection between
  replicas during a deploy. See [Storefront cache](#storefront-cache).

Secrets never go into git or into images. Keep an offline copy of `.env` in your password manager.
The backup scripts do not copy it.

## Bootstrap sequence

`bootstrap.sh` runs exactly this (steps `datastores` to `release`); kept here as the manual reference.
First deploy on an empty server, after DNS, TLS and `.env` are in place. `<sha>` is the commit the
Images workflow pushed.

```sh
sed -i "s/^RAAYTI_TAG=.*/RAAYTI_TAG=<sha>/" .env
docker compose pull

# 1. Datastores
docker compose up -d postgres redis

# 2. Database roles: raayti_app (NOBYPASSRLS, runtime) + raayti_admin (BYPASSRLS, migrations/worker).
#    Needs the Postgres superuser, so it goes through the `ops` service. Idempotent.
docker compose run --rm ops node ace db:bootstrap-roles

# 3. Schema, on the admin connection. --force is required in production.
docker compose run --rm api node ace migration:run --connection=postgres_admin --force

# 4. SYSTEM reference data only: currencies, plans, regions. Never `db:seed` in production
#    (that adds demo tenants/users).
docker compose run --rm api node ace db:seed:system

# 5. First console operator. Prints a generated password once; store it in the password manager.
docker compose run --rm api node ace platform:operator:create --email=ops@<domain> --name="Ops" --generate

# 6. Everything up (records the release for rollbacks)
./deploy.sh <sha>
```

> `db:seed:system` and `platform:operator:create` arrive with the branch
> `refactor/seeders-system-vs-dev`. Until it is merged, an image built from `main` does not have
> them. Deploy an image that includes that branch.

7. **Provision the customer's shop**: log in at `https://console.<domain>` → Shops → New shop
   (slug, plan, owner email/phone). The console shows the owner's temporary password and the
   admin URL `https://dashboard.<domain>/<slug>` (an owner who already has an account is added to it
   and keeps their own password).
8. **Smoke test**:
   - `curl -fsS https://api.<domain>/health/live` returns `{"status":"ok"}`.
   - `curl -s -o /dev/null -w '%{http_code}' https://api.<domain>/metrics` returns `404`, because the edge blocks it.
   - `docker compose exec api node -e "fetch('http://127.0.0.1:3333/health/ready').then(r=>r.json()).then(console.log)"` is all `ok`.
   - The console login works and the shop is listed.
   - `https://dashboard.<domain>/`: log in as the owner (it lands on the shop), upload a product image,
     and check that the image URL starts with the media host.
   - `deploy/rehearsal/smoke.sh` with `DOMAIN=<domain>` runs these and the rest of the edge checks.
   - `https://<slug>.<shop-domain>` renders the storefront.
   - Start a product import on a small CSV and watch it complete. That shows the worker consumes the
     `imports` queue and SSE progress streams through Caddy.
   - `docker compose logs worker | grep "Starting worker for queues: default, imports, exports, messages"`
   - `docker compose exec postgres psql -U raayti -d raayti -c "select id, cron from queue_schedules"`
     lists the five schedules.

## Routine deploy

1. Merge to `main`. The **Images** workflow pushes `raayti-{api,admin,platform,web,marketing}:<sha>` and `:main`.
2. Deploy that sha:

   ```sh
   ssh deploy@<vps> 'cd /srv/raayti/deploy && git pull --ff-only && ./deploy.sh <sha>'
   ```

`deploy.sh` does the following:

1. Pins `RAAYTI_TAG` and pulls the images.
2. Runs migrations on `postgres_admin`. If they fail, it stops before anything restarts.
3. Runs `db:seed:system`, which is idempotent.
4. Rolls the web-facing services without downtime (see [Zero-downtime releases](#zero-downtime-releases)),
   recreates the workers and scheduler, and reloads the edge.
5. Health-gates the commerce release: API readiness (DB + Redis) and edge liveness for api and console.
6. Records `.release` / `.release.previous`.
7. Warms the storefront: page shells are keyed by the build, so the new image renders every active
   shop's home and listing once from inside `web` (best effort; a skipped warm-up only means slower
   first visits).
8. Gates the landing on its own: the apex `/api/health`, and on production its origin
   (`marketing_origin`: `robots.txt` allows the site and the home canonical is `https://<domain>`).
9. If the commerce gate fails, it rolls everything back to the previous tag automatically.

The landing has its own tag, `RAAYTI_MARKETING_TAG` in `.env` (empty = `RAAYTI_TAG`; `deploy.sh`
pins it). It is the least critical surface, so it never vetoes the commerce release, by design:

- A broken landing (step 8) rolls back alone to the image it ran before. api, panels and shops stay
  on the new tag, and the run exits non-zero with the landing named in the log.
- A tag whose `raayti-marketing` image is missing from the registry still rolls api, panels and shops
  forward. The apex keeps its current landing, and the run exits non-zero.

Deploy outside the shops' busy hours. The worker drains in-flight jobs on SIGTERM (2 min grace).

### Zero-downtime releases

One VPS with compose, so there is no blue/green: `deploy.sh` rolls each web-facing service in turn
(api, mcp, admin, platform, web, marketing).

1. Compose starts a new container beside the old one (`--scale svc=2 --no-recreate`).
2. The script waits for its health check. One that never gets healthy is removed, the old container
   keeps serving, and the release rolls back.
3. Caddy finds every container of a service through Docker DNS (`dynamic a`, refreshed each second,
   the `app-upstream` snippet in the Caddyfile) and retries a failed dial on another one for up to
   10 s. The new container takes traffic, the old one is stopped with SIGTERM (30 s) and removed.

A service whose config did not change is left alone. The edge is recreated only when its binary or
compose config changed; otherwise the bind-mounted Caddyfile is applied with `caddy reload`, which
keeps connections open. Datastores, `cache-redis`, the workers and the scheduler are recreated as
before; they carry no user requests.

What this asks of a release:

- **Migrations stay backward compatible.** They run before the roll, so the old api serves the new
  schema for a minute: add columns and tables first, drop or rename them in a later release
  (expand, then contract).
- **The box needs headroom for a second container** of the biggest service during its swap
  (about 300–500 MB for api or a Next.js app).
- A request still running on an old Next.js container when its 30 s stop grace ends is cut.
  Long-lived streams (SSE) reconnect on their own.

## Migrations

- Migrations always run as `raayti_admin`: `--connection=postgres_admin --force`.
- **Forward-only and backward-compatible.** A rollback restarts old images on the *new* schema.
  Use expand → deploy → contract: add the column or table in release N, start using it in N, and
  drop the old one in N+1.
- Long migrations on big tables: run them by hand in a quiet window with
  `docker compose run --rm api node ace migration:run --connection=postgres_admin --force`
  before `./deploy.sh`. Take a fresh backup first (`backup/backup.sh`).
- Never `migration:rollback` in production. Write a new migration instead.

## Rollback

```sh
./deploy.sh --rollback          # previous recorded tag (its images are kept; older ones are removed by every deploy)
./deploy.sh <older-sha>         # or any earlier tag still in the registry
```

Rolling back to a tag from before the marketing service existed (no `raayti-marketing:<tag>`) brings
api, panels and shops back on that tag and keeps the landing on the image it runs now: `deploy.sh`
pulls the landing separately, leaves `RAAYTI_MARKETING_TAG` on the current landing when the pull
fails, and gates the apex on its own. The same holds for the automatic rollback after a failed first
release with a landing. Only a box that has never had a landing image has no apex: the run then
says so, exits non-zero, and the apex answers 502 until a tag with a marketing image is deployed.
`deploy/rehearsal/deploy-rollback.sh` (`rehearsal.sh deploy-rollback`, seconds, no docker) rehearses
each of these paths.

The MCP server follows `RAAYTI_TAG` without a tag of its own. A rollback target from before it (no
`raayti-mcp:<tag>`) still rolls back: `deploy.sh` removes the `mcp` container instead of keeping an
MCP server built for a newer api, and `mcp.<domain>` answers 502 until a tag with the image is deployed.

Data rollback means a point-in-time restore from backup (below). It is a last resort, because it
loses every order since that backup.

## Backups and restore

`backup/backup.sh` (host cron, nightly) writes `BACKUP_DIR/daily/<stamp>/`:

- `db.dump`: `pg_dump --format=custom --compress=6` of the whole database, checked with `pg_restore --list`.
  The rows of derived recommendation tables (`backup/derived_tables.sh`: `product_stats`,
  `rec_shop_state`, `product_neighbors`) are left out; they are rebuilt from source data after a restore.
- `storage.tar.gz`: the `api_storage` volume (imports, exports), checked with `tar -t`.
- `SHA256SUMS`.
- Encryption, **required**: `BACKUP_AGE_RECIPIENT` (age, preferred) or `BACKUP_GPG_RECIPIENT`.
- Retention: 7 daily, 4 weekly (Sundays), 6 monthly (the 1st), all configurable.
- Off-box copy, **required**: `BACKUP_RCLONE_REMOTE` for S3-compatible storage (ArvanCloud Object
  Storage, MinIO, any S3 API) and/or `BACKUP_RSYNC_TARGET` for a second host over ssh. A backup that
  only lives on the VPS is not a backup. `backup.sh` and bootstrap's `backups` step refuse to run
  without encryption and an off-box target; `BACKUP_ALLOW_UNSAFE=1` is the escape for rehearsal hosts.
- Media: `BACKUP_MEDIA_REMOTE` (e.g. `arvan:raayti-backups/media`) mirrors the media bucket (product
  images, read with the app's own `MEDIA_S3_*` settings; the on-box MinIO is reached through its
  container address). Images the sync would delete or overwrite move to
  `<remote:bucket>/media-trash/<stamp>/` and are kept `BACKUP_MEDIA_TRASH_DAYS` (30) days.
- The status file records `encrypted`, `offbox` and `media`, so the console shows what a run covered.

Setup (bootstrap's `backups` step does the cron, logrotate and first run; it fails with exit 20
until encryption and an off-box target are configured):

```sh
age-keygen -o raayti-<env>.agekey           # on YOUR machine, never the VPS: the private key goes to
                                            # the password manager; only the public "age1…" line goes
                                            # in BACKUP_AGE_RECIPIENT
# On the VPS: /root/.config/rclone/rclone.conf (0600), remote "arvan": type s3, provider Other,
# endpoint s3.ir-central1.arvanstorage.ir, region ir-thr-at1, no_check_bucket = true (rclone would
# otherwise send ir-central1 as a location constraint and Arvan rejects it), the access keys. Turn on
# versioning on the backup bucket.
bootstrap.sh --only backups                 # installs /etc/cron.d/raayti-backup + logrotate, runs one
```

Restore media (after a lost or wiped bucket): `rclone sync arvan:raayti-backups/media
<media remote>:<bucket>`; a single deleted image is under `media-trash/<stamp>/` for 30 days.

Restore:

```sh
# Drill (monthly): restore into a scratch DB next to live and compare row counts
backup/restore.sh --from /var/backups/raayti/daily/<stamp> --db raayti_drill --verify-against raayti
docker compose exec postgres dropdb -U raayti raayti_drill

# Disaster recovery on the same or a new server (after bootstrap steps 1–2 so the roles exist)
docker compose stop api worker recs-worker scheduler platform admin web
BACKUP_AGE_IDENTITY=/root/raayti-backup.agekey \
  backup/restore.sh --from <dir> --db raayti --replace --storage
./deploy.sh <sha>
# Rebuild the derived recommendation tables (best-seller ranks, shop tiers, neighbour lists). Until it
# runs, the "best selling" sort falls back to review count, then id, and related-item widgets fall back
# to "same category by popularity", so nothing breaks.
docker compose exec recs-worker node ace recs:run
```

`--verify-against` compares exact row counts of every table (except the derived ones above) and fails on any difference.
On 2026-11-29 the round trip was tested against a seeded database: 120 tables, 33,721 rows, parity
OK, both plain and age-encrypted, plus the storage archive.

## Media object storage

Product images never live on the server: uploads are compressed to WebP and written to an
S3-compatible bucket (ArvanCloud Object Storage). One bucket serves every shop; keys are
`tenants/<tenantId>/media/…`.

1. Create the bucket in the Arvan panel, in the same region as the server.
2. Allow anonymous **`s3:GetObject` on `arn:aws:s3:::<bucket>/*` only** — no `s3:ListBucket`, so
   nobody can enumerate files. (Or set `MEDIA_S3_SUPPORTS_ACL=true` and keep the bucket private.)
3. Create an access key limited to Put/Get/Delete/Head on that bucket and fill `MEDIA_S3_*`.
4. Set `MEDIA_ORIGIN` to the bucket's public URL (`https://<bucket>.s3.ir-central1.arvanstorage.ir`)
   and `MEDIA_PUBLIC_URL` to `https://media.<domain>` (bootstrap's default), and the same value in the
   GitHub environment's `MEDIA_PUBLIC_URL` variable (baked into the web image for next/image).
   Caddy serves the bucket read-only on `media.<domain>` and retries a stalled fetch: the bucket's
   endpoint stalls or fails a DNS answer now and then, and next/image, which fetches every original
   once with a fixed 7 s timeout, used to turn each stall into a broken image. Never point
   `MEDIA_PUBLIC_URL` straight at the bucket. Objects carry `Cache-Control: public, max-age=31536000,
   immutable`, so a CDN in front of `media.<domain>` is optional.
5. CORS is not needed for `<img>` tags.

Media is **not** in the nightly `storage.tar.gz` — protect it with the bucket's own versioning /
replication, or mirror it with `rclone sync` to a second bucket.

## Storefront search

Shop search runs on Meilisearch when `MEILISEARCH_HOST` is set (apps/api/AGENTS.md §Storefront
search); without it every search uses Postgres. Bootstrap's `--search auto|on|off` decides: `auto`
turns the on-box server (compose profile `search`, volume `meili_data`) on for staging and leaves
production as configured. `MEILI_MASTER_KEY` is generated once and doubles as the api's key;
`MEILI_MAX_INDEXING_MEMORY` (512Mb) and `MEILI_MAX_INDEXING_THREADS` (1) keep indexing off a small
box's RAM. The first release with search on runs `node ace search:reindex` for every shop
(state `search.built`); later, `node ace search:reindex --tenant=<slug> [--drop]` rebuilds one shop.
A shop whose index is missing or incomplete searches Postgres and queues its own rebuild, so a lost
volume degrades search speed, not results. The index is derived data: it is not backed up.

## PDF service

`gotenberg` turns a sales invoice's HTML into a PDF when somebody opens or downloads one
(`docs/invoices.md` §8). Only the api calls it, over the internal `pdf` network that holds just the two
of them: no egress, no published port, not behind Caddy. It stores nothing, so it needs no backup and
can be restarted at any time.

It is optional by design. Without it invoices, links, payments and SMS work as usual; only the PDF
answers 503 (`E_PDF_UNAVAILABLE`). `deploy.sh` starts it after the release is live and recorded, so its
pull (about 700 MB, the first time only) can fail or time out (`PDF_PULL_TIMEOUT`, 600 s) with nothing
but a warning; the next deploy, or the first command below, tries again. Bootstrap leaves the image out of
its `pull` step for the same reason, so a first install gets it from `deploy.sh` too.

```sh
docker compose up -d --wait gotenberg      # start it, or apply a changed config
docker compose restart gotenberg           # stuck or failing renders
docker compose logs --since 30m gotenberg  # each line carries the api's request id as the trace
# the api's view of it (200 = reachable; a green health check does not prove that rendering works)
docker compose exec api node -e "fetch('http://gotenberg:3000/health').then(r=>console.log(r.status))"
```

**When PDFs fail.** `raayti_pdf_render_total{result}` on the api's `/metrics` says why: `timeout` (40 s,
`GOTENBERG_TIMEOUT_MS`), `error` (the service is down or crashed), `busy` (more waiting than the api
queues), `rejected` (it refused one document: a bug, open the logs), `breaker_open`. After 3 failures in
a row an api process stops asking for 60 s, so allow a minute after a restart. The Prometheus rule
`PdfRendersFailing` fires on sustained failures.

**Memory.** The container is capped at 512 MB: a few MB idle, 150 to 450 MB once Chromium has started
with the first render. Chromium restarts itself every 50 renders. Watch it in the console
(Infrastructure → Containers) or with `docker stats --no-stream`. Staying near the cap, or a growing
restart count (`docker inspect -f '{{.RestartCount}} {{.State.OOMKilled}}' $(docker compose ps -q gotenberg)`),
means it runs out of memory: restart it, and if it comes back raise `mem_limit` in `compose.yaml` only
when the box has the RAM.

**Turning it off.** `GOTENBERG_URL=` (empty) in `.env`, then `docker compose up -d api` and
`docker compose rm -sf gotenberg`. The storefront hides its PDF button.

**Updating the image.** It is pinned by digest in `deploy/compose.yaml` and
`docker/pdf/docker-compose.gotenberg.yml`; change both, then run the live render test
(`GOTENBERG_LIVE_URL=… node ace test unit --files tests/unit/sales_invoices/pdf_live.spec.ts`) against
it. It comes from Docker Hub, through the mirrors bootstrap chose; `GOTENBERG_IMAGE` names a copy in
an in-country registry.

## Email

The stack sends its own mail. The `mail` service is a **send-only MTA**: Postfix + OpenDKIM on
Alpine, built on the server from `deploy/mail/` (`deploy.sh` builds it before every release; it
needs no registry). It signs every message with DKIM, hands it to the recipient's MX server itself
(opportunistic TLS), retries deferrals for 2 days and logs every delivery to `docker compose logs
mail`. It has no mailboxes and accepts nothing from the internet.

Why self-hosted: foreign senders (Resend, Postmark, SES, SendGrid, Mailgun) cannot be bought from
Iran and may close an Iranian account. In-country SMTP services remain the alternative (below), and
switching is configuration only.

Who sends through it: the api, worker, recs-worker and scheduler (`SMTP_HOST=mail`, port 25,
STARTTLS required in production as for any relay, verified against the MTA's own certificate, which
is pinned with `SMTP_TLS_CA_FILE`: the internal hop needs no plaintext or no-verify exception),
GlitchTip (`smtp://mail:25`) and Uptime Kuma (host `mail`, port 25). They all reach it over the
internal `mail` network; the MTA accepts mail only from that network's subnet (`MAIL_SUBNET`), refuses
any other client, relays for nobody else, publishes no port, and leaves the box through its own
`mail-egress` network.

What operators get: shop team invitations, shop-created notices, password resets, owner order alerts, billing, error and
uptime alerts. SMS stays the primary channel for shoppers. `MAIL_NOTIFICATIONS_ENABLED=false` turns
email off; the console then reports an invite as not sent instead of claiming delivery.

### The four prerequisites

Receivers trust a new sending server only when all four hold. Bootstrap's `mail` step checks each one
and prints what to fix; it never fails the run.

1. **Outbound port 25.** Many hosts block it for new servers. The probe dials Gmail's and Outlook's
   MX servers (`smtp-out-25` rows; `SMTP_PROBE_HOSTS` overrides). Blocked → ask the host by ticket to
   open outbound TCP 25 for the server, or relay through a provider (`MAIL_RELAYHOST`, below). Until
   then mail waits in the queue (`deferred`, retried for 2 days).
2. **Reverse DNS (PTR).** The server IP's PTR must be exactly `MAIL_HOSTNAME` (default
   `mail.<domain>`), and that name's A record must point back at the IP (forward-confirmed rDNS).
   The PTR is set at the server host, not at your DNS host: the provider's panel → the server →
   network → the IP → reverse DNS / rDNS, or a ticket. Outlook and Gmail reject or spam mail without it.
3. **SPF, DKIM, DMARC** on the domain of `MAIL_FROM_ADDRESS` (staging: its own subdomain). The step
   writes the exact records to `/var/lib/raayti/mail-dns.txt`, for example:

   ```
   A     mail.raayti.com                      <server ip>
   PTR   <server ip>                          mail.raayti.com         (at the server host)
   TXT   raayti.com                           v=spf1 ip4:<server ip> -all
   TXT   mail.raayti.com                      v=spf1 a -all           (SPF for the HELO name)
   TXT   raayti._domainkey.raayti.com         v=DKIM1; k=rsa; p=<public key>
   TXT   _dmarc.raayti.com                    v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:<MAIL_DMARC_RUA or ACME_EMAIL>
   ```

   Production sends from `no-reply@raayti.com`, staging from `no-reply@staging.raayti.com`: separate
   SPF / DKIM / DMARC names, so staging's reputation never touches production's.

   A domain can have only one SPF record. `raayti.com` likely has one already (the company's mailbox
   provider): the step reads the current record and prints it **merged** (`v=spf1 include:<provider>
   ip4:<server ip> -all`), so replace that record, never add a second. An existing DMARC record is
   printed as is (the owner's policy wins); only a missing one gets the suggested `p=quarantine`. DMARC starts at `quarantine`; move it to
   `p=reject` after a few weeks of clean aggregate reports. A `rua` address on another domain needs that
   domain's permission record (`<from domain>._report._dmarc.<rua domain> TXT "v=DMARC1"`).
   The DKIM key (2048-bit) is generated once by the MTA on its `mail_state` volume and never leaves
   it; only the public half is printed. A new `MAIL_DKIM_SELECTOR` generates a new key: publish its
   record before switching.
4. **No open relay, no inbound.** Built in (see above); nothing to configure.

Re-check after creating the records (DNS can take a while to propagate):
`bootstrap.sh --only mail` (or `remote.sh <target> bootstrap --yes --only mail --json`).

### Test delivery

```sh
bootstrap.sh mail-test --to you@gmail.com            # through the api's mailer (the real path)
bootstrap.sh mail-test --to you@gmail.com --direct   # straight into the MTA
deploy/remote.sh <target> mail-test --to you@gmail.com --json
```

It follows the message through the MTA log and reports `sent` (with the receiver's answer),
`deferred` or `bounced` (with its reason, e.g. a block list or "PTR missing"), exit 0 only for `sent`.
Then check the inbox **and** spam, and in Gmail "Show original": SPF, DKIM and DMARC should all say
PASS. `docker compose exec mail postqueue -p` lists what is waiting; `docker compose logs mail`
has one line per attempt (`status=sent|deferred|bounced (…)`).

Bounces come back to `MAIL_FROM_ADDRESS`; the MTA forwards them to `MAIL_BOUNCE_ADDRESS`, or discards
them with a log line when it is empty.

### What to expect

- **Warm-up.** A new IP has no reputation. The first messages may land in spam, Outlook / Hotmail
  most of all, even with every record right. Low-volume transactional mail with correct PTR, SPF,
  DKIM and DMARC usually settles within a few weeks. Ask early recipients to mark it "not spam".
  Iranian IP ranges start from a weaker reputation than most; that is the reason the provider
  alternative stays one setting away.
- **Shared IP.** The MTA shares the web server's IP. Send-only and locked down, it adds little risk:
  it cannot be abused as a relay, and transactional volume is small. If mail becomes critical (or the
  IP lands on a block list because of something else on it), move mail to a small separate VPS later
  with the same image, or relay through a provider.
- **Watch it.** A growing `postqueue -p`, or `deferred` lines naming a block list, are the early signs.
  Check the IP on a block-list checker after go-live.

### Switching to an SMTP provider

Use an in-country service paid in rials, for example Liara's email service, Mailerino or Pakat
(examples only: pricing and deliverability not verified here). Two ways:

- **Relay through the MTA (recommended).** In `.env`: `MAIL_RELAYHOST=[smtp.provider.ir]:587`,
  `MAIL_RELAYHOST_USERNAME`, `MAIL_RELAYHOST_PASSWORD`, then `docker compose up -d mail`. Everything
  (api, GlitchTip, Uptime Kuma) follows; TLS becomes mandatory on that hop; mail is still DKIM-signed
  with your key, so DMARC stays aligned. Set SPF to the provider's `include:` instead of `ip4:`
  (`bootstrap.sh --only mail` reprints the records). Port 25 and the PTR no longer matter.
- **Bypass the MTA (api only).** `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USERNAME`, `SMTP_PASSWORD`
  (production requires STARTTLS; `SMTP_SECURE=true` for 465), then `./deploy.sh <tag>`. Add the
  provider's SPF / DKIM records. GlitchTip and Uptime Kuma keep using the MTA unless relayed too.

## Secrets rotation

| Secret | Steps |
|---|---|
| `DB_APP_PASSWORD` / `DB_ADMIN_PASSWORD` | Edit `.env`, run `docker compose run --rm ops node ace db:bootstrap-roles` (it sets passwords on existing roles), then `docker compose up -d api worker scheduler` |
| `POSTGRES_PASSWORD` | `docker compose exec postgres psql -U raayti -c "ALTER ROLE raayti PASSWORD '<new>'"`, then edit `.env` |
| `REDIS_PASSWORD` | Edit `.env`, then `docker compose up -d redis api worker scheduler` (brief SSE and cache blip) |
| `APP_KEY` | Invalidates signed cookies, export download links and anything else encrypted with it. Rotate only on suspected leak; plan for everyone to log in again |
| Operator password | `docker compose run --rm api node ace platform:operator:create --email=<e> --reset` (revokes their console tokens) |
| `CADDY_DNS_API_TOKEN` | Issue a new token scoped to the zone, edit `.env`, `docker compose up -d caddy`, revoke the old token |
| Registry pull token | `docker login` again on the VPS; revoke the old token |
| GlitchTip DSN | Create a new DSN in GlitchTip, edit `.env`, `docker compose up -d api` |
| `MCP_SERVICE_SECRET` / `MCP_ASSERTION_KEY` / `MCP_REQUEST_STATE_KEY` | Together: [MCP server → Secrets](#secrets) |

After any leak, also check `platform_audit_log` and recent `auth_access_tokens`.

## Observability and alerting

The baseline is always on: `docker compose logs -f api worker` (JSON lines, rotated by Docker) and
the healthchecks (`docker compose ps`).

The opt-in profile adds error tracking and probes:

```sh
# one-time: GlitchTip database (if the postgres volume already existed before GLITCHTIP_DB_PASSWORD was set)
docker compose exec postgres psql -U raayti -v pw="$GLITCHTIP_DB_PASSWORD" \
  -c "CREATE ROLE glitchtip LOGIN PASSWORD :'pw'" -c "CREATE DATABASE glitchtip OWNER glitchtip"
cp caddy/sites/observability.caddy.example caddy/sites/observability.caddy
docker compose --profile observability up -d && docker compose restart caddy
docker compose exec glitchtip ./manage.py createsuperuser
```

Add DNS records for `errors.<domain>` and `status.<domain>`. In GlitchTip, create an org and
project, put its DSN in `GLITCHTIP_DSN`, then run `docker compose up -d api`. Today only the HTTP
api process reports exceptions; the worker logs them.

Uptime Kuma monitors to create (`status.<domain>`):

- HTTP `https://api.<domain>/health/live`, `https://console.<domain>/api/health`, `https://<slug>.<shop-domain>/`
- HTTP `https://mcp.<domain>/.well-known/oauth-protected-resource/mcp` (200 with JSON; the MCP server)
- HTTP `https://<domain>/` (the marketing apex): add it by hand once the landing is live. Kuma keeps
  its monitors in the `uptime_kuma_data` volume, not in this repo, so this step is the record of it.
  Keyword monitor on `رایتی` so a blank page or an error page does not read as up
- HTTP `http://api:3333/health/ready` (Kuma is on the internal network): DB + Redis readiness
- Certificate expiry on each hostname (needed in `files` mode)
- Docker container checks for `worker` and `scheduler` (mount the docker socket read-only if you want these)

**Alert channels.** Telegram is filtered, so don't rely on it. Use:

- **Email** through the on-box MTA. GlitchTip uses it by default (`EMAIL_URL=smtp://mail:25`); in
  Uptime Kuma add an SMTP notification with host `mail`, port 25, security "None", no login, and
  `MAIL_FROM_ADDRESS` as the From. Both are on the internal `mail` network, the hop never leaves the box.
- **SMS** through an Iranian gateway's HTTP API (Kavenegar, SMS.ir, Ghasedak), set up as an Uptime
  Kuma **Webhook** notification with a POST to the provider's send endpoint and your API key.
- **Bale** (or Eitaa/Soroush): Bale exposes a Telegram-style Bot API. Point an Uptime Kuma webhook at
  its `sendMessage` endpoint with the bot token and chat id.
- Send at least two independent channels to the on-call phone.

Prometheus metrics (`/metrics`) are reachable only on the private network (`http://api:3333/metrics`).
To graph them, add a Prometheus container to the `edge` network. The dashboards in
`docker/observability/grafana/` work unchanged, and so do the alert rules in
`docker/observability/prometheus/rules/alerts.yml` (the MCP ones: [MCP server → Security alerts](#security-alerts)).

### Infrastructure monitoring (console)

The console (`console.<domain>` → Infrastructure, founders only) shows the box without SSH: host CPU /
load / memory / disks, every stack container, Postgres, Redis, queues + workers + schedules, media
storage per shop, the last backup and the running build, with 7 days of charts. Everything is
read-only; nothing in it can restart, stop or change a service.

| Panel | Source | Notes |
| --- | --- | --- |
| Host | `/proc/{stat,loadavg,meminfo,uptime}` + cgroup v2 files + `statfs` inside the api container | `/proc` is not namespaced by Docker, so CPU / load / memory / uptime are the **whole VPS**, no bind mount needed. `cgroup` is the api container's own ceiling. Disks are whatever `INFRA_DISK_PATHS` points at: `/app/storage` (named volume → the Docker data filesystem, which also holds `postgres_data`) and `/run/raayti/backup` (→ the `BACKUP_DIR` filesystem). The host's `/` is only covered when Docker's data root is on it (the default). |
| Containers | `docker-socket-proxy` → `GET /containers/json`, `/containers/{id}/json`, `/containers/{id}/stats?stream=false` | Filtered to `INFRA_COMPOSE_PROJECT`. CPU % is the share of the whole host. |
| Postgres | `pg_stat_activity`, `pg_stat_database`, `pg_locks`, `pg_class`, `pg_stat_user_tables`, optional `pg_stat_statements` on `postgres_admin` | 2s `statement_timeout`, bounded lists. Query text has literals replaced with `?`. |
| Redis | one `INFO` | 1s timeout. |
| Queues | `queue_jobs`, `queue_schedules`, worker heartbeat + cron-run rows in `infra_samples` | Completed jobs are kept 1h, failed jobs 7 days (`config/queue.ts`). |
| Storage | `media` table (bytes of originals + variant count) | No bucket listing. |
| Backups | `BACKUP_DIR/status/last-success.json`, written by `backup/backup.sh` | Warning after 26h, critical after 50h. Bind-mounted read-only; the dumps themselves are never visible to the api. |
| App | `RAAYTI_VERSION` (baked by the images workflow), process stats, the api's in-process request window | Other services' versions come from their image tag / `org.opencontainers.image.revision` label. |
| Shops (per-shop usage) | `tenant_usage_samples`: 5-minute traffic windows (requests, 5xx, latency sum, slow) written by **every** api replica, plus an hourly usage snapshot from the sampler | DB size per shop is an estimate: the 8 largest `tenant_id` tables split by row share. Messages / jobs / payments are rolling 24h counts. At most 200 shops per window per replica keep their own row; the rest fold into `tenant_id = 0`. |
| Incidents | `check.level` rows in `infra_samples`, written only when a health check changes level | Re-seeded from the table after a restart, so a deploy never re-opens an incident. |

**Docker access is read-only by construction.** The `docker-socket-proxy` service (haproxy,
`tecnativa/docker-socket-proxy`, pinned by digest) mounts the socket read-only and allows `GET
/containers/*` only: `CONTAINERS=1`, `POST=0`, every other section `0`. It is on the internal `data`
network, publishes no port, and the api never mounts the socket itself. Check it from the box:

```sh
docker compose exec api node -e "fetch('http://docker-socket-proxy:2375/containers/json').then(r=>console.log(r.status))"   # 200
docker compose exec api node -e "fetch('http://docker-socket-proxy:2375/images/json').then(r=>console.log(r.status))"      # 403
docker compose exec api node -e "fetch('http://docker-socket-proxy:2375/containers/x/restart',{method:'POST'}).then(r=>console.log(r.status))"  # 403
```

Residual exposure: `CONTAINERS=1` also allows `GET /containers/{id}/json` (which includes each
container's environment) and `/containers/{id}/logs`. The api picks a fixed set of fields
(restart count, start time, health) and drops the rest at parse time, so env values never reach a
response, a log or the database; a compromised api process could still read them, but it already
holds the same secrets. Set `INFRA_DOCKER_URL=` (empty) and drop the service to opt out.

**Cost.** The sampler runs in the api every 60s, one replica at a time (Postgres advisory lock + a
"claimed in the last 50s" check, both in a millisecond-long transaction; no connection is held while
probing): `/proc` reads, catalog-view queries, one Redis `INFO`, one grouped count over `queue_jobs`,
the Docker proxy for the stack's containers (`stats?stream=false&one-shot=true`, in parallel, 2.5s
timeout each), then one batched INSERT of ~35 rows into `infra_samples` (indexes: `(key, ts)` b-tree +
BRIN on `ts`). `pg_database_size` runs every 5th tick, the media aggregate every 60th; per-table sizes
only when someone opens the Database tab (15-minute memo). Each tick stores its own wall and CPU time
as `sampler.tick_ms` / `sampler.cpu_ms`. Expect ~50k rows/day and ~10 MB/day (≈70 MB at the 7-day
steady state) with a dozen containers. `InfraSamplesPurgeJob` deletes rows
older than 7 days every hour. Console responses are memoised for 5–10s and shared by every viewer;
the console stops polling while its tab is hidden. `INFRA_SAMPLER=false` turns the sampler off.

Every chart band (warning / critical lines, the coloured stretches, the incident levels) comes from
`app/services/infrastructure/thresholds.ts`, the same module the header pills use. The per-shop
usage snapshot adds ~100 ms to one tick an hour (`sampler.usage_ms`); level transitions add one
cached overview read per tick. Each replica's traffic flush is one multi-row INSERT every 5 minutes.
`tenant_usage_samples` is ~250 KB per active shop per week and is purged with `infra_samples`.
To force warning / critical states on a dev box, set `INFRA_THRESHOLDS_OVERRIDE` (JSON bands,
ignored in production).

**Enabling `pg_stat_statements`** (top-queries table; ~1–2% overhead, off by default because it needs
a Postgres restart). Add two lines to the `postgres` command in `compose.yaml`, then:

```sh
#   - -c
#   - shared_preload_libraries=pg_stat_statements
docker compose up -d postgres            # restarts Postgres (brief outage)
docker compose exec postgres psql -U raayti -d raayti -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements"
```

`db:bootstrap-roles` grants `pg_monitor` to the admin role, which the console needs to see other
roles' query text; re-run it once (`docker compose run --rm ops node ace db:bootstrap-roles`) on an
existing server.

## Custom shop domains

1. The shop owner adds a `CNAME` from `shop.example.com` to `<slug>.<shop-domain>`.
2. An operator attaches the domain in the console (Shop → Domains), which writes a `tenant_domains`
   row. The nightly recheck job probes DNS and the certificate.
3. On the first HTTPS request, Caddy asks `http://api:3333/internal/tls/ask?domain=…`. The API
   answers 200 only for a domain mapped to a live, **active** shop, and only to direct callers on
   the private network. The edge refuses `/internal/*` publicly. Caddy then obtains the
   certificate over HTTP-01/TLS-ALPN-01.

The CA must reach the VPS on :80 or :443 for these. During an international disruption, new custom
domains will not get certificates. Existing ones keep working until close to expiry. Resolution is
cached for 60 s, so a just-attached domain may need a minute.

## Opening signup

`https://<domain>/signup` makes a shop: phone, texted code, name, address, and the person lands in the
new shop's admin. It ships **closed**. Four settings in `.env` decide what a visitor gets; they are read
at runtime, so no image is rebuilt.

| Setting | Values |
|---|---|
| `SIGNUP_MODE` | `closed` (default): the page says signing up is paused. `review`: the shop is made, its storefront stays closed until an operator approves it. `open`: live at once |
| `SMS_DRIVER` | `log` (default) delivers nothing, so signup answers "we could not send the code" to everybody but a test phone |
| `SIGNUP_TEST_PHONES` | staging only: `phone:code` pairs that are never texted |
| `ADMIN_PHONE_LOGIN` | `true` by default. Owners who sign up have a phone and no password: this tab is their way back in, so never open signup with it off |

After any change: `docker compose up -d api worker scheduler admin` (compose recreates only what changed).

### On staging, with test phones

No SMS provider needed. In staging's `.env`:

```sh
RAAYTI_ENV=staging
SIGNUP_MODE=open            # or review, to try the approval queue
SIGNUP_TEST_PHONES=09120000001:11111,09120000002:22222
ADMIN_PHONE_LOGIN=true
```

An `.env` older than this section may still say `ADMIN_PHONE_LOGIN=false`: change it. Then:

1. Open `https://<staging domain>/signup`, enter `09120000001` and the code `11111`, and make a shop.
2. Sign out and sign in again at `https://dashboard.<staging domain>/login` with the same phone. The
   dashboard's codes have six digits: type the test code with zeros in front, **`011111`**. The same goes
   for "confirm it is you" and for changing the phone.
3. Back at `/signup`, the same phone and `11111` offer the shops it already belongs to.

- Use numbers that belong to nobody on the team. A test code is a public password for its phone: never
  list the phone of an account that owns a shop you care about (Volta's owner, an operator), not even
  one that is on the account but not yet verified.
- Any other phone gets "we could not send the code": right while `SMS_DRIVER=log`.
- Limits hold for test phones too: one code a minute, 3 in 10 minutes and 6 a day per phone; 40 codes
  and 20 shops an hour (60 shops a day) per IP; 5 shops per account (`ACCOUNT_MAX_SHOPS`, or one
  account's own number in the console). List a few phones instead of waiting.
- Production ignores `SIGNUP_TEST_PHONES` whatever it says.

Check from the server (the public `api.` host answers 404 for these on purpose):

```sh
docker compose exec api printenv RAAYTI_ENV SIGNUP_MODE SIGNUP_TEST_PHONES
docker compose exec api node -e 'fetch("http://127.0.0.1:3333/api/v1/signup/slug-check?slug=golab").then(async r=>console.log(r.status, await r.text()))'
```

200 with `available` = signup is on; 503 `E_SIGNUP_PAUSED` = still closed.

### With a real SMS provider

1. Set `SMS_DRIVER`, `SMS_API_KEY`, `SMS_FROM` and `SMS_TEMPLATE_OTP` (see [Environment file](#environment-file)).
   One approved template serves both codes: five digits at signup, six in the dashboard. End its text
   with the line `@<domain> #<code>`, or phones do not offer to fill the code in.
2. Prove it with one real text:
   `docker compose exec -e SMS_LIVE_CHECK=true api node ace sms:provider-check <driver> --to=09… --template=<template>`.
3. Set where operators hear about new shops: `OPS_BALE_BOT_TOKEN` + `OPS_BALE_CHAT_ID`, or `OPS_SMS_TO`.
4. Start with `SIGNUP_MODE=review` and make a shop with your own phone. It waits in the console: Shops →
   Awaiting review → the shop → **Approve and open**. Its owner can set the shop up meanwhile.
5. Switch to `SIGNUP_MODE=open` when you no longer want to look at each shop first.
6. On staging, empty `SIGNUP_TEST_PHONES` if you want its phones texted for real.

Watch `raayti_signup_otp_total`, `raayti_signup_total` (by result) and
`raayti_rate_limit_throttled_total`. `SIGNUP_SMS_HOURLY_CAP` (300) stops codes for 30 minutes when the
whole platform passes it: the page then says signing up is paused. If that was a campaign and not an
attack, raise it.

**Stop at once:** `SIGNUP_MODE=closed`, then `docker compose up -d api`. Existing shops and sign-ins are
untouched. If only the provider is down, nothing needs switching: signup and phone sign-in say that the
code could not be sent, and email sign-in keeps working.

## MCP server

AI apps (Claude Code, claude.ai and Claude Desktop connectors, Codex, Cursor, VS Code) manage one shop
per connection through `https://mcp.<domain>/mcp`. The design is [`docs/mcp.md`](../docs/mcp.md); this
section is the operator's part of it.

### Hosts and services

- `mcp.<domain>` is the only public name. Caddy sends `/mcp` and
  `/.well-known/oauth-protected-resource*` to the `mcp` service (`apps/mcp`, :3004, stateless, no
  database), and `/.well-known/oauth-authorization-server` and `/oauth/*` to the api, rewritten to
  `/api/v1/oauth/metadata` and `/api/v1/oauth/*`. `api.<domain>/api/v1/oauth/*` answers 404: one
  issuer, one host. `mcp.<domain>/metrics`, `/health/ready` and `/internal/*` answer 404.
- `mcp` reaches the api on the internal `mcp_internal` network (`http://api-mcp:3333`, subnet
  `MCP_SUBNET`, default `10.203.2.0/24`), which only `api` and `mcp` join. The api accepts a grant
  request (an AI app acting for a member) only from that subnet, with the service secret and a 60 s
  assertion; `MCP_INTERNAL_CIDR` and `TRUST_PROXY` carry the subnet (compose sets both). Change
  `MCP_SUBNET` only on an address clash, then `docker compose up -d api mcp`.
- Every public site drops any `X-Raayti-Mcp-*` request header at the edge, so the internet can never
  send the internal ones.
- DNS: nothing new on one apex (`*.<domain>` covers `mcp.`); with a separate shop apex add an A record
  for `mcp.<domain>`. `mcp` is a reserved shop slug, and the shop wildcard answers 404 for it.

### Switching it on

MCP ships off. `.env`:

```sh
MCP_ENABLED=true            # the platform kill switch (below)
OAUTH_DCR_ENABLED=true      # dynamic client registration, the fallback for apps without a metadata document
```

then `docker compose up -d api worker scheduler mcp`. Check:

```sh
curl -fsS https://mcp.<domain>/.well-known/oauth-protected-resource/mcp     # apps/mcp: resource, authorization_servers
curl -fsS https://mcp.<domain>/.well-known/oauth-authorization-server       # api: issuer https://mcp.<domain>
curl -sS -o /dev/null -w '%{http_code}\n' -X POST https://mcp.<domain>/mcp  # 401 with WWW-Authenticate (sign-in starts)
```

A 200 HTML page instead of JSON means the request reached the storefront (`mcp.` fell through to the
shop wildcard): the Caddyfile on the box is older than the `mcp.` site.

### Secrets

`bootstrap.sh` generates three on its first run (32 random bytes, base64url; never overwritten):

| Secret | Held by | Role |
|---|---|---|
| `MCP_SERVICE_SECRET` | `api` and `mcp` | Sent by `mcp` on every internal call (introspection, admin routes) |
| `MCP_ASSERTION_KEY` | `api` only | HMAC key of the 60 s grant assertion `mga_…` |
| `MCP_REQUEST_STATE_KEY` | `mcp` only | Seals the request state of multi-round tool calls |

Rotate them together: write three new values
(`openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n'`) to `.env`, then restart the api first and
the MCP server second:

```sh
docker compose up -d api && docker compose up -d mcp
```

Between the two restarts the old MCP server's calls are refused, so AI apps see errors for a few
seconds and retry. Connections (OAuth grants and personal tokens) survive a rotation: none of these
secrets signs a client token. A value shorter than 32 bytes counts as unset, and MCP is then off.

### Kill switches

| Switch | Who | Effect |
|---|---|---|
| `MCP_ENABLED=false` in `.env`, then `docker compose up -d api worker scheduler` | operator | Every token introspects inactive and `/oauth/authorize` answers `temporarily_unavailable`; connections are kept and work again when it is switched back on |
| Block one client: `UPDATE oauth_clients SET blocked_at = now() WHERE client_id = '<id>'` (`docker compose exec postgres psql -U raayti`) | operator | That app cannot authorize or refresh and its tokens introspect inactive at once; the next `ai-sweep` revokes its grants (`client_blocked`) |
| The shop's AI policy (dashboard → AI → Policy: off, staff mode) | shop owner | Every request of that shop's connections answers `E_AI_DISABLED`; no new connection |
| Disconnect one or all connections (dashboard → AI) | member / owner | Revoked at once: there is no introspection cache, the next request is refused |

To stop the MCP server itself (for example during an incident): `docker compose stop mcp`
(`mcp.<domain>` answers 502; the dashboard and the shops are unaffected).

### Security alerts

Prometheus rules (`raayti_mcp` group in `docker/observability/prometheus/rules/alerts.yml`), on the
api's counters; each event is also a row in `oauth_security_events` (global table, 180 days):

| Alert | Fires when | What to do |
|---|---|---|
| `McpAssertionFailures` (page) | more than 5 grant assertions refused in 5 min | Someone is calling the api's admin routes with a forged or replayed assertion, or `MCP_SERVICE_SECRET` / `MCP_ASSERTION_KEY` differ between processes after a half-done rotation. Check the reasons (`bad_mac`, `expired`, …) and the source: `select occurred_at, reason, ip, detail from oauth_security_events where event = 'assertion_rejected' order by occurred_at desc limit 50`. A peer outside `MCP_SUBNET` means something else on the box is trying; rotate the secrets |
| `OAuthTokenReuse` (page) | a refresh token or authorization code was replayed (the grant is revoked automatically) | A token was likely stolen from the app's side. `select occurred_at, event, tenant_id, grant_id, client_id, ip from oauth_security_events where event in ('refresh_reuse','code_reuse','refresh_grace_reuse') order by occurred_at desc`. Many from one client: block it (above) and tell its shops |
| `McpIntrospectionInactiveRatioHigh` (warn) | over half of more than 100 token checks in 10 min are inactive | Token guessing, an app stuck retrying a revoked token, or MCP switched off. Reasons: `raayti_mcp_introspection_total` by `reason`; rows with `event = 'introspection_rejected'` |

### Reachability from AI hosts

Hosted apps (claude.ai, ChatGPT) call `mcp.<domain>` from their own cloud, so the box must be
reachable from abroad (it is: no geo or IP filtering, `docs/mcp.md` §2.8; Google Cloud ranges are
not). Proof for a release, and after any network or CDN change:

1. In claude.ai, add a custom connector with the URL `https://mcp.<domain>/mcp` and connect it to a
   test shop (sign in on the dashboard and allow read access).
2. Look for Anthropic's egress range (`160.79.104.0/23`) in the edge log:

    ```sh
    docker compose logs --no-log-prefix --since 30m caddy \
      | jq -r 'select(.request.host? == "mcp.<domain>") | .request.client_ip + " " + .request.uri' \
      | grep -E '^160\.79\.10[45]\.'
    ```

    At least one line (the connector's `/mcp` or `/oauth/token` call) proves claude.ai reaches the
    box. None while the connector reports a timeout means the path from Anthropic is filtered.

Tried 2026-12-07 and **not** a fix: a TCP relay abroad (HAProxy on an ArvanCloud Germany VM,
passthrough to the box). It worked for about three minutes, then data between the relay's IP and the
box stopped in both directions (TCP handshakes still completed; staging's replies left its NIC and
never arrived), while both hosts reached everything else. Any relay must cross the same border
leg, so a new IP is likely to end the same way. Open: a CDN with an approved route into Iran
(ArvanCloud CDN on `mcp.<domain>` only, uncached, long timeouts; it terminates TLS and sees tokens),
asked of Arvan support the same day.

Claude Code and other local apps connect from the operator's own machine and need nothing beyond the
same DNS name.

## Scaling notes

- **Vertical first.** Raise `PG_SHARED_BUFFERS` (about 25 % of RAM), `PG_EFFECTIVE_CACHE_SIZE` (50–75 %)
  and `REDIS_MAXMEMORY` with the VPS size.
- **API horizontally on one box**: `docker compose up -d --scale api=2`. Caddy round-robins the
  replicas automatically. The api is stateless (sessions are bearer tokens; cache, limiter and SSE
  bus are in Redis; media is in the bucket; import/export files are on the shared volume).
- **Storefront horizontally**: `docker compose up -d --scale web=2`. Replicas share page shells, cached
  data and cache busts through `cache-redis`; raise `CACHE_REDIS_MAXMEMORY` with the number of shops
  (a page shell is about 150–300 KB compressed).
- **CDN (ArvanCloud) in front of the shops**: cache only `/_next/static/*` (immutable, hashed),
  `/_next/image*` (with the full query string as the key) and the media bucket. Bypass the CDN cache
  for everything else: shop HTML is per shopper where it matters (cart, session holes) and is already
  answered `private, no-store`; caching it at the edge would serve one shopper's page to another.
- **Worker**: one container by default. For more throughput raise `worker.concurrency` in
  `apps/api/config/queue.ts` first. Running more workers (`--scale worker=2`) is safe for schedules:
  registration upserts by stable id, and `@boringnode/queue` claims each due schedule with
  `SELECT … FOR UPDATE SKIP LOCKED`, so a run fires exactly once.
- **Postgres connections**: every process has two pools (app + admin), each up to `DB_POOL_MAX`
  connections, opened only under load. The api uses 20 (the default); `worker` 6, `recs-worker` 4,
  and each scheduler job 4 (set in `compose.yaml`). Worst case with one api replica: 40 + 12 + 8 +
  8 per running cron job, plus GlitchTip and ad-hoc `ops`/`psql` sessions, against
  `PG_MAX_CONNECTIONS=200`. Each extra api replica adds 40; keep the worst case under the limit.
  Add PgBouncer (transaction mode is safe: tenant context uses `SET LOCAL` and every advisory lock
  is transaction-scoped) before you need more than about 300.
- **Second server**: move Postgres to a managed or dedicated host first (point `DB_HOST` at it),
  then the apps. Import and export files need shared storage before the API runs on two hosts;
  media is already in the bucket.

## Incident checklist

1. **Scope**: is it one shop, every shop, the console only, or the edge? Check
   `docker compose ps` and `curl -I https://api.<domain>/health/live`.
2. **Recent change?** Check `cat .release .release.previous`. If the incident started with a
   deploy, run `./deploy.sh --rollback`.
3. **Logs**: `docker compose logs --since 30m api worker caddy | less`. Look for exceptions in
   GlitchTip, if enabled.
4. **Dependencies**: run the readiness check
   (`docker compose exec api node -e "fetch('http://127.0.0.1:3333/health/ready').then(r=>r.text()).then(console.log)"`).
   Check disk (`df -h`, `docker system df`) and memory (`free -m`, `docker stats --no-stream`).
5. **Postgres**: `docker compose exec postgres psql -U raayti -c "select pid, state, wait_event, now()-query_start, left(query,80) from pg_stat_activity where state <> 'idle' order by 4 desc"`.
6. **Queue stuck?** `select queue, status, count(*) from queue_jobs group by 1,2` and restart the
   worker with `docker compose restart worker`.
7. **Payments**: check `docker compose logs scheduler | grep -i stranded`. Stranded orders need a
   manual verify in the PSP panel.
8. **TLS**: `docker compose logs caddy | grep -i -E "obtain|renew|error"`. Fall back to
   `CADDY_TLS_MODE=files` with a manually issued certificate if the CA is unreachable.
9. **Communicate**: put affected shops into maintenance from the console if needed, and tell the
   customer.
10. **Afterwards**: write a short postmortem and add the missing alert or runbook line.

## Known gaps

- **SMS providers.** Kavenegar, SMS.ir and Ghasedak are implemented from their official docs and
  unit-tested against doc fixtures, but only the invalid-key error shapes were checked live — run
  `sms:provider-check` with a real (or SMS.ir sandbox) key before relying on one. SMS.ir and Ghasedak
  have no push delivery reports; the worker's `messages-sweep` polls their recent `sent` rows
  (≤200 per 10 minutes, 48h window), so a large volume will lag.
- **GlitchTip** only receives exceptions from the HTTP process, not the worker.
- **CSV import/export files are on local disk** (`api_storage`). Product media is in object storage;
  the import/export disks still need moving before scaling across hosts.
