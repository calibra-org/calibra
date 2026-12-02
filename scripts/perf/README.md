# Performance harness

Measures the three Next apps (storefront `web`, shop admin `admin`, platform console `platform`) and the API, the same way every time, so each optimization has a before and an after. Node built-ins plus the repo's existing `@playwright/test` and the storefront's `web-vitals`; no extra dependency.

Results are JSON plus one `summary.md`, written to `--out <dir>` (keep it outside the repo). Nothing here writes to the spin's database.

## Quick start

```sh
OUT=/path/outside/the/repo/perf-baseline
node scripts/perf/run-all.mjs --out $OUT                  # everything, one step at a time (~60 min)
node scripts/perf/summarize.mjs --out $OUT --compare $BEFORE   # before → after tables
node scripts/perf/stack.mjs down --out $OUT               # stop the API, drop the database copy
```

`run-all.mjs` takes `--apps admin,platform,web` and `--steps build,runtime,dev` to run a subset.

## The perf stack (`stack.mjs`)

| command | does |
|---|---|
| `up` | copies the spin database (`pg_dump` of `calibra-spin-local-db-1`, read only) into its own database `raayti_perf` in the CI Postgres (`calibra-ci-pg`), reads fixtures (ids and slugs of the shop `electro`) and writes this checkout's `apps/*/.env*` to point at the perf ports |
| `api-up [--build]` | `node ace build`, then this checkout's API in production mode on `:14501` (Redis: the CI Redis under the `raayti-api-perf:` prefix; Meilisearch and MinIO: the spin's, read only) |
| `api-cold` | deletes the `raayti-api-perf:*` keys (only those) and restarts the API, so its caches are empty; both runtime scripts start with it unless `--warm-api` |
| `pgss-reset` / `pgss-top --label x` | statement statistics of the copy between the two calls (see below) |
| `api-down`, `db-down`, `down` | stop / drop |

Ports: API 14501, web 14502, admin 14503, platform 14504 (`PERF_PORT_BASE` shifts them). Hosts: `electro.shops.localhost`, `electro.admin.localhost`, `localhost` (Chromium resolves `*.localhost` to loopback). The env files carry a marker line; `stack.mjs env` refuses to overwrite env files it did not write unless `--force`.

**Statement statistics.** `pg_stat_statements` needs `shared_preload_libraries`, which means restarting the shared CI container, so the copy (and only the copy) gets `log_min_duration_statement = 0` through `ALTER DATABASE`, and `pgss-top` folds the server log into the same shape (calls, total / mean / max execution time per normalized statement).

## Steps

| script | measures |
|---|---|
| `build.mjs --app X [--runs 3]` | cold `next build` (`.next` removed) wall time, compile / typecheck split, peak RSS, medians over `--runs`; per-route first-load JS (raw / gzip / brotli) from `.next/diagnostics/route-bundle-stats.json`, shared JS, total client JS |
| `runtime-panel.mjs --app admin\|platform` | `next start`: 30-page hard-load crawl, 8-page client-navigation loop (first visit and revisit), time to first data row on list pages, HTML and RSC payloads, top-15 GET endpoints' p50 / p95 straight to the API and through the BFF |
| `runtime-web.mjs` | `next start`: server-cold TTFB, a 30-page crawl (API calls and DB statements), Web Vitals (TTFB, FCP, LCP, CLS, INP from `web-vitals`) on desktop and on a throttled Pixel 7 (150 ms RTT, 1.6 Mbps, 4× CPU), HTML and RSC payloads |
| `dev-loop.mjs --app X` | `next dev`: cold start, cold and warm load of 6 routes, HMR edit and revert time, RSS and chunk count after a 30-page crawl, the dev log's `next.js` / `generate-params` / app split, then a restart with the disk cache |
| `summarize.mjs` | `summary.md`, with `--compare <dir>` for before → after |

Routes per app live in `routes.mjs`.

## Rules the scripts follow

- One server at a time; a build never runs next to a server. Each Next process runs with `NODE_OPTIONS=--max-old-space-size=4096` (`PERF_NODE_OPTIONS` overrides it) and is killed with its whole process group at the end.
- `dev-loop.mjs` removes only `.next/dev`, so a production build in `.next` survives it.
- The HMR step edits one line (a `data-perf-hmr` attribute) and always restores the file, also on Ctrl-C.
- `runtime-web.mjs` forces `images.dangerouslyAllowLocalIP` on in `next.config.ts` while `next start` runs (the media come from the spin's MinIO on localhost) and restores the file afterwards; the build is not affected.
- Numbers from a loaded machine are noisy: every result records the load average and free memory it ran with.
