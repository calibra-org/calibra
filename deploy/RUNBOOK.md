# Raayti production runbook

One VPS, one Docker Compose stack, everything self-hosted. Written for an Iranian host
(ArvanCloud, Pars Pack, Asiatech): assume Docker Hub, npm, GitHub, Let's Encrypt and foreign SaaS can
be slow, filtered or cut during disruptions, and plan so the running system needs none of them.

All commands run on the VPS from `/srv/raayti/deploy` (a checkout of this directory) unless noted.

## Contents

1. [Architecture](#architecture)
    - [Storefront cache](#storefront-cache)
2. [First-time server setup](#first-time-server-setup)
3. [DNS](#dns)
4. [TLS](#tls)
5. [Environment file](#environment-file)
6. [Bootstrap sequence](#bootstrap-sequence)
7. [Routine deploy](#routine-deploy)
8. [Migrations](#migrations)
9. [Rollback](#rollback)
10. [Backups and restore](#backups-and-restore)
    - [Media object storage](#media-object-storage)
11. [Secrets rotation](#secrets-rotation)
12. [Observability and alerting](#observability-and-alerting)
    - [Infrastructure monitoring (console)](#infrastructure-monitoring-console)
13. [Custom shop domains](#custom-shop-domains)
14. [Scaling notes](#scaling-notes)
15. [Incident checklist](#incident-checklist)
16. [Known gaps](#known-gaps)

## Architecture

| Host | Service | Notes |
|---|---|---|
| `api.<domain>` | `api` (AdonisJS, :3333) | `/metrics`, `/health/ready`, `/internal/*` refused at the edge |
| `console.<domain>` | `platform` (Next, :3002) | Agency control plane |
| `<slug>.admin.<domain>` | `admin` (Next, :3001) | Shop admin, one wildcard |
| `<slug>.<shop-domain>` | `web` (Next, :3000) | Storefront, one wildcard |
| any other host | `web` | Custom shop domains, on-demand TLS |

`<domain>` is the platform apex (`RAAYTI_DOMAIN`, raayti.ir); `<shop-domain>` is the shop apex
(`RAAYTI_SHOP_DOMAIN`, raayti.com).

Background processes (same image as `api`):

- `worker` runs `node ace queue:work --queue=default,imports,exports,messages`, one replica by default. It
  registers the cron schedules (billing renew 01:00, dunning 09:00, usage rollup 00:30, domain
  recheck 03:00, health compute hourly, all Asia/Tehran) and consumes `mail.sendLater`.
- `scheduler` runs busybox crond for `cart:purge` (nightly) and `payments:reconcile` (every 5 min).
  See `cron/crontab`.

Data: `postgres` (17, volume `postgres_data`), `redis` (password, AOF, volume `redis_data`),
`api_storage` volume mounted at `/app/storage` in api + worker (uploads, import/export files).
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

Target: Ubuntu 24.04 LTS, 4 vCPU / 8 GB RAM / 80 GB SSD or more, a public IPv4 address.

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

```
<domain>             A  <vps-ip>
www.<domain>         A  <vps-ip>
api.<domain>         A  <vps-ip>
console.<domain>     A  <vps-ip>
*.admin.<domain>     A  <vps-ip>
<shop-domain>        A  <vps-ip>
www.<shop-domain>    A  <vps-ip>
*.<shop-domain>      A  <vps-ip>
```

Optional: a `CAA` record that allows only the CA(s) you use.

Leave CDN proxying (ArvanCloud "cloud" mode) **off** for `api.` at first. SSE streams and large
uploads behave best when they hit the origin directly. If you put the CDN in front later, set
`CADDY_TRUSTED_PROXIES` to the CDN's edge ranges and use `CADDY_TLS_MODE=files` with an origin
certificate.

## TLS

`CADDY_TLS_MODE` in `.env` picks the mode. The wildcards (`*.admin.<domain>`, `*.<shop-domain>`) need **DNS-01** or
an uploaded certificate. HTTP-01 cannot issue wildcards.

### A. `dns`: ACME DNS-01 (recommended)

Caddy proves domain control by writing a TXT record through your DNS provider's API. It needs no
inbound traffic from the CA, which is what you want when international inbound traffic is filtered.

1. Find a caddy-dns module for wherever the zone is hosted (<https://github.com/caddy-dns>). If
   the zone sits with a provider that has no module (check ArvanCloud's current status before you
   choose), use **acme-dns** instead:
   - Run acme-dns (<https://github.com/joohoi/acme-dns>) on a small second host, or use any
     acme-dns endpoint you trust.
   - Add one-time CNAMEs: `_acme-challenge.<domain>`, `_acme-challenge.admin.<domain>` and
     `_acme-challenge.<shop-domain>` → `<id>.<acme-dns-host>`.
   - Module: `github.com/caddy-dns/acmedns`. Its Caddyfile config is a block, so edit the
     `(tls-dns)` snippet in `caddy/Caddyfile` to match the module's README.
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
`<domain>`, `*.<domain>`, `*.admin.<domain>`, `<shop-domain>` and `*.<shop-domain>`. Then:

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

- `RAAYTI_DOMAIN` (the platform apex, raayti.ir) derives the api, console and `*.admin` hosts, the
  API's `ADMIN_DOMAIN_SUFFIX` and the console/admin `ALLOWED_ORIGINS`. `RAAYTI_SHOP_DOMAIN` (the
  shop apex, raayti.com) derives the `<slug>.raayti.com` storefront hosts, `SHOP_DOMAIN_SUFFIX` and
  the storefront origins. The admin/web images must be **built** for the same domains: CI variables
  `RAAYTI_DOMAIN` and `RAAYTI_SHOP_DOMAIN` feed `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_ADMIN_ROOT`,
  `NEXT_PUBLIC_SHOPS_ROOT` and `NEXT_PUBLIC_CONSOLE_URL`. If they disagree, tenant hosts
  resolve to "unknown shop". Both apexes need wildcard DNS (`*.admin.raayti.ir`, `*.raayti.com`)
  at a provider the Caddy DNS module supports.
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
- Mail requires STARTTLS in production (`SMTP_PORT=587`); `SMTP_SECURE=true` for implicit TLS on 465.
- `MEDIA_S3_*` + `MEDIA_PUBLIC_URL` are required — see [Media object storage](#media-object-storage).
- `STOREFRONT_REVALIDATE_SECRET` (`openssl rand -hex 32`) turns on instant storefront cache busts; the
  web image's build also needs `RAAYTI_TAG` (CI passes the git sha) for skew protection between
  replicas during a deploy. See [Storefront cache](#storefront-cache).

Secrets never go into git or into images. Keep an offline copy of `.env` in your password manager.
The backup scripts do not copy it.

## Bootstrap sequence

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
   admin URL `https://<slug>.admin.<domain>`.
8. **Smoke test**:
   - `curl -fsS https://api.<domain>/health/live` returns `{"status":"ok"}`.
   - `curl -s -o /dev/null -w '%{http_code}' https://api.<domain>/metrics` returns `404`, because the edge blocks it.
   - `docker compose exec api node -e "fetch('http://127.0.0.1:3333/health/ready').then(r=>r.json()).then(console.log)"` is all `ok`.
   - The console login works and the shop is listed.
   - `https://<slug>.admin.<domain>`: log in as the owner, upload a product image, and check that the
     image URL starts with `https://api.<domain>/uploads/t…`.
   - `https://<slug>.<shop-domain>` renders the storefront.
   - Start a product import on a small CSV and watch it complete. That shows the worker consumes the
     `imports` queue and SSE progress streams through Caddy.
   - `docker compose logs worker | grep "Starting worker for queues: default, imports, exports, messages"`
   - `docker compose exec postgres psql -U raayti -d raayti -c "select id, cron from queue_schedules"`
     lists the five schedules.

## Routine deploy

1. Merge to `main`. The **Images** workflow pushes `raayti-{api,admin,platform,web}:<sha>` and `:main`.
2. Deploy that sha:

   ```sh
   ssh deploy@<vps> 'cd /srv/raayti/deploy && git pull --ff-only && ./deploy.sh <sha>'
   ```

`deploy.sh` does the following:

1. Pins `RAAYTI_TAG` and pulls the images.
2. Runs migrations on `postgres_admin`. If they fail, it stops before anything restarts.
3. Runs `db:seed:system`, which is idempotent.
4. Restarts api, worker, scheduler, apps, `cache-redis` and edge.
5. Health-gates: API readiness (DB + Redis) and edge liveness for api + console.
6. Records `.release` / `.release.previous`.
7. Warms the storefront: page shells are keyed by the build, so the new image renders every active
   shop's home and listing once from inside `web` (best effort; a skipped warm-up only means slower
   first visits).
8. If the health gate fails, it rolls back to the previous tag automatically.

Deploy outside the shops' busy hours. The worker drains in-flight jobs on SIGTERM (2 min grace).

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
./deploy.sh --rollback          # previous recorded tag
./deploy.sh <older-sha>         # or any earlier tag still in the registry
```

Data rollback means a point-in-time restore from backup (below). It is a last resort, because it
loses every order since that backup.

## Backups and restore

`backup/backup.sh` (host cron, nightly) writes `BACKUP_DIR/daily/<stamp>/`:

- `db.dump`: `pg_dump --format=custom --compress=6` of the whole database, checked with `pg_restore --list`.
  The rows of derived recommendation tables (`backup/derived_tables.sh`: `product_stats`,
  `rec_shop_state`, `product_neighbors`) are left out; they are rebuilt from source data after a restore.
- `storage.tar.gz`: the `api_storage` volume (uploads, imports, exports), checked with `tar -t`.
- `SHA256SUMS`.
- Optional encryption: `BACKUP_AGE_RECIPIENT` (age, preferred) or `BACKUP_GPG_RECIPIENT`.
- Retention: 7 daily, 4 weekly (Sundays), 6 monthly (the 1st), all configurable.
- Off-box copy: `BACKUP_RCLONE_REMOTE` for S3-compatible storage (ArvanCloud Object Storage, MinIO,
  any S3 API) and/or `BACKUP_RSYNC_TARGET` for a second host over ssh. **Configure at least one.**
  A backup that only lives on the VPS is not a backup.

Setup:

```sh
age-keygen -o /root/raayti-backup.agekey   # keep the PRIVATE key OFF the VPS (password manager); put
                                            # only the public "age1…" line in BACKUP_AGE_RECIPIENT
rclone config                               # remote "arvan": type s3, provider Other/Arvan, endpoint
                                            # s3.ir-thr-at1.arvanstorage.ir (or your region), keys
echo '45 22 * * * root /srv/raayti/deploy/backup/backup.sh >>/var/log/raayti-backup.log 2>&1' \
  > /etc/cron.d/raayti-backup
```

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
4. Optional: put Arvan CDN in front and set `MEDIA_PUBLIC_URL` to the CDN domain. Objects already carry
   `Cache-Control: public, max-age=31536000, immutable`.
5. CORS is not needed for `<img>` tags.

Media is **not** in the nightly `storage.tar.gz` — protect it with the bucket's own versioning /
replication, or mirror it with `rclone sync` to a second bucket. Moving an existing install off local
disk: `node ace media:migrate-to-object-storage --dry-run`, then without `--dry-run`, then
`--delete-local` once the new URLs are confirmed.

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
- HTTP `http://api:3333/health/ready` (Kuma is on the internal network): DB + Redis readiness
- Certificate expiry on each hostname (needed in `files` mode)
- Docker container checks for `worker` and `scheduler` (mount the docker socket read-only if you want these)

**Alert channels.** Telegram is filtered, so don't rely on it. Use:

- **Email** through the same SMTP relay (Uptime Kuma SMTP notification and GlitchTip's email).
- **SMS** through an Iranian gateway's HTTP API (Kavenegar, SMS.ir, Ghasedak), set up as an Uptime
  Kuma **Webhook** notification with a POST to the provider's send endpoint and your API key.
- **Bale** (or Eitaa/Soroush): Bale exposes a Telegram-style Bot API. Point an Uptime Kuma webhook at
  its `sendMessage` endpoint with the bot token and chat id.
- Send at least two independent channels to the on-call phone.

Prometheus metrics (`/metrics`) are reachable only on the private network (`http://api:3333/metrics`).
To graph them, add a Prometheus container to the `edge` network. The dashboards in
`docker/observability/grafana/` work unchanged.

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

## Scaling notes

- **Vertical first.** Raise `PG_SHARED_BUFFERS` (about 25 % of RAM), `PG_EFFECTIVE_CACHE_SIZE` (50–75 %)
  and `REDIS_MAXMEMORY` with the VPS size.
- **API horizontally on one box**: `docker compose up -d --scale api=2`. Caddy round-robins the
  replicas automatically. The api is stateless (sessions are bearer tokens; cache, limiter and SSE
  bus are in Redis; uploads are on the shared volume).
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
- **Postgres connections**: each api replica pools up to the Lucid default per connection
  (app + admin). Stay well under `PG_MAX_CONNECTIONS`. Add PgBouncer (transaction mode is safe;
  tenant context uses `SET LOCAL`) before you raise it past about 300.
- **Second server**: move Postgres to a managed or dedicated host first (point `DB_HOST` at it),
  then the apps. Uploads need shared storage before the API runs on two hosts. The media service
  writes to local disk today.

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
