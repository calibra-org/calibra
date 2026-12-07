#!/usr/bin/env node
/**
 * The perf stack: a private COPY of the spin database, env files that point this checkout's apps at
 * it, and this checkout's own API in production mode. Nothing here writes to the spin's database.
 *
 *   node scripts/perf/stack.mjs up        --out <dir>   # db-up + fixtures + env
 *   node scripts/perf/stack.mjs api-up    --out <dir> [--build]
 *   node scripts/perf/stack.mjs api-cold  --out <dir>   # empty the API's caches (its Redis keys + a restart)
 *   node scripts/perf/stack.mjs pgss-reset --out <dir>
 *   node scripts/perf/stack.mjs pgss-top  --out <dir> --label <name> [--limit 25]
 *   node scripts/perf/stack.mjs api-down  --out <dir>
 *   node scripts/perf/stack.mjs down      --out <dir>   # api-down + db-down
 *
 * The database copy is its own database (`--db`, else `PERF_DB`, default `raayti_perf`) in the shared CI
 * Postgres (`--pg-container`, default {@link DEFAULT_PG_CONTAINER}, published on `--pg-port`, default 5432),
 * restored from `pg_dump -Fc` of `--source` (default {@link DEFAULT_SOURCE}, read only). Only the two runtime
 * roles (`raayti_app`, `raayti_admin`) are copied over from `pg_dumpall --roles-only`, with the
 * spin's password hashes, so the API logs in with the spin's credentials; existing roles are never
 * altered. `down` drops the database (the two roles stay; they own nothing).
 *
 * Statement statistics: `pg_stat_statements` needs `shared_preload_libraries`, i.e. a restart of the
 * shared container, so instead the copy (and only the copy) gets `log_min_duration_statement = 0`
 * via `ALTER DATABASE`, and `pgss-top` aggregates the server log since `pgss-reset` into the same
 * shape: calls, total / mean / max execution time per normalized statement. Knex sends parameterized
 * statements (`$1`), so the logged text is already normalized; literals are folded to `?` as well.
 *
 * Secrets (Meilisearch key, media keys, the revalidation secret) are copied from the source spin's
 * env files (`--spin-root`, default: the main checkout); URLs, ports, Redis and the database are
 * replaced. Redis is the shared CI Redis (`--redis`, default 127.0.0.1:6379) under the key prefix
 * `raayti-api-perf:` (`APP_NAME`), so the copy never touches the spin's cache. Meilisearch and MinIO
 * stay the spin's, read only.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { APP_DIR, HOSTS, PORTS, ROOT, SHOP, outDir, parseArgs, readJson, sleep, waitForHttp, writeJson } from "./lib.mjs";

const args = parseArgs();
const cmd = args._[0];
const out = outDir(args);
const stateFile = path.join(out, "stack.json");
const state = readJson(stateFile) ?? {};
const save = () => writeJson(stateFile, state);

/**
 * The machine's existing containers and the CI cluster's superuser still carry their pre-rename names;
 * the harness only ever reads them (and creates its own database in the CI cluster).
 */
/** rebrand-raayti:keep-next-line — the CI Postgres container's real name. */
const DEFAULT_PG_CONTAINER = "calibra-ci-pg";
/** rebrand-raayti:keep-next-line — the CI Postgres cluster's real superuser. */
const DEFAULT_PG_SUPERUSER = "calibra";
/** rebrand-raayti:keep-next-line — the in-place spin's database container. */
const DEFAULT_SOURCE = "calibra-spin-local-db-1";
/** rebrand-raayti:keep-next-line — the CI Redis container's real name. */
const DEFAULT_REDIS_CONTAINER = "calibra-ci-redis";

const PG_CONTAINER = args["pg-container"] ?? state.db?.container ?? DEFAULT_PG_CONTAINER;
const PG_PORT = Number(args["pg-port"] ?? state.db?.port ?? 5432);
const PG_SUPERUSER = args["pg-superuser"] ?? state.db?.superuser ?? DEFAULT_PG_SUPERUSER;
const SOURCE = args.source ?? DEFAULT_SOURCE;
/** Two agents measuring at once each pass their own `PERF_DB` (and `PERF_PORT_BASE`), so neither drops the other's copy. */
const DB_NAME = args.db ?? state.db?.database ?? process.env.PERF_DB ?? "raayti_perf";
/** The API's Redis key prefix (`APP_NAME`): one per database copy, so `api-cold` only empties this stack's keys. */
const API_APP_NAME = DB_NAME === "raayti_perf" ? "raayti-api-perf" : `raayti-api-${DB_NAME.replaceAll("_", "-")}`;

function sh(file, argv, opts = {}) {
    return execFileSync(file, argv, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...opts });
}

/** Runs SQL on the copy as the container's superuser (local socket) and returns rows as arrays of strings. */
function psql(sql, db = DB_NAME) {
    const text = sh("docker", [
        "exec",
        "-i",
        PG_CONTAINER,
        "psql",
        "-U",
        PG_SUPERUSER,
        "-d",
        db,
        "-AtF",
        "\t",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        sql,
    ]);
    return text
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split("\t"));
}

function mainCheckout() {
    const list = sh("git", ["worktree", "list", "--porcelain"], { cwd: ROOT });
    return /^worktree (.+)$/m.exec(list)?.[1] ?? ROOT;
}

function readEnvFile(file) {
    if (!existsSync(file)) return {};
    const env = {};
    for (const line of readFileSync(file, "utf8").split("\n")) {
        const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
        if (m) env[m[1]] = m[2];
    }
    return env;
}

function writeEnvFile(file, env) {
    const marker = "# Generated by scripts/perf/stack.mjs";
    if (existsSync(file) && !readFileSync(file, "utf8").startsWith(marker) && !args.force) {
        throw new Error(`${file} exists and was not written by the perf stack; move it aside or pass --force`);
    }
    const body = Object.entries(env)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${k}=${v}`)
        .join("\n");
    writeFileSync(file, `${marker}. Points this checkout at the perf stack; re-running overwrites.\n${body}\n`);
    console.log(`wrote ${path.relative(ROOT, file)}`);
}

function dbUp() {
    const exists = psql(`select 1 from pg_database where datname = '${DB_NAME}'`, "postgres").length > 0;
    if (exists) psql(`drop database ${DB_NAME} with (force)`, "postgres");
    /** Only the runtime roles, and only when missing: `CREATE ROLE` + `ALTER ROLE … PASSWORD` for those two names. */
    const have = new Set(psql("select rolname from pg_roles", "postgres").map((r) => r[0]));
    const roleSql = sh("docker", ["exec", SOURCE, "pg_dumpall", "-U", "raayti", "--roles-only"])
        .split("\n")
        .filter((line) => /^(CREATE|ALTER) ROLE (raayti_app|raayti_admin)\b/.test(line))
        .filter((line) => !have.has(/ROLE (\w+)/.exec(line)[1]))
        .join("\n");
    if (roleSql) psql(roleSql, "postgres");
    psql(`create database ${DB_NAME} owner raayti`, "postgres");
    const t0 = Date.now();
    execFileSync(
        "sh",
        [
            "-c",
            `docker exec ${SOURCE} pg_dump -U raayti -d raayti -Fc | docker exec -i ${PG_CONTAINER} pg_restore -U ${PG_SUPERUSER} -d ${DB_NAME} --exit-on-error`,
        ],
        { stdio: "inherit" },
    );
    psql(`alter database ${DB_NAME} set log_min_duration_statement = 0`);
    psql(`alter database ${DB_NAME} set log_parameter_max_length = 0`);
    psql("analyze");
    state.db = {
        container: PG_CONTAINER,
        port: PG_PORT,
        host: "127.0.0.1",
        superuser: PG_SUPERUSER,
        database: DB_NAME,
        source: SOURCE,
        copiedAt: new Date().toISOString(),
        copyMs: Date.now() - t0,
    };
    state.db.size = psql(`select pg_size_pretty(pg_database_size('${DB_NAME}'))`)[0][0];
    save();
    console.log(`db copy ${DB_NAME} on 127.0.0.1:${PG_PORT} (${state.db.size})`);
}

function dbDown() {
    psql(`drop database if exists ${DB_NAME} with (force)`, "postgres");
    delete state.db;
    save();
    console.log(`db copy ${DB_NAME} dropped`);
}

/** Ids and slugs the crawls visit, read from the copy (the shop under test). */
function fixtures() {
    const tenant = psql(`select id from tenants where slug = '${SHOP}'`)[0][0];
    const col = (sql) => psql(sql).map((r) => r[0]);
    const one = (sql) => col(sql)[0] ?? null;
    const t = `tenant_id = ${tenant}`;
    state.fixtures = {
        tenantId: Number(tenant),
        tenantIds: col("select id from tenants order by id").map(Number),
        productId: one(`select id from products where ${t} and status = 'publish' order by id limit 1`),
        productIds: col(`select id from products where ${t} and status = 'publish' order by id limit 5`),
        productSlugs: col(
            `select pt.slug from products p join product_translations pt on pt.product_id = p.id and pt.locale = 'fa' where p.${t} and p.status = 'publish' and p.type <> 'variation' order by p.id limit 10`,
        ),
        categorySlugs: col(
            `select ct.slug from product_categories c join product_category_translations ct on ct.category_id = c.id and ct.locale = 'fa' where c.${t} and c.parent_id is null order by c.menu_order, c.id limit 10`,
        ),
        collectionSlugs: col(`select slug from collections where ${t} and is_public order by id limit 3`),
        orderId: one(`select id from orders where ${t} order by id desc limit 1`),
        customerId: one(`select id from customers where ${t} order by id desc limit 1`),
        couponId: one(`select id from coupons where ${t} order by id limit 1`),
        mediaId: one(`select id from media where ${t} order by id desc limit 1`),
        collectionId: one(`select id from collections where ${t} order by id limit 1`),
        attributeId: one(`select id from product_attributes where ${t} order by id limit 1`),
        pageId: one(`select id from shop_pages where ${t} and deleted_at is null order by id limit 1`),
        returnId: one(`select id from return_requests where ${t} order by id desc limit 1`),
        paymentCode: one(`select code from payment_gateways where ${t} order by code limit 1`),
        invoiceId: one("select id from invoices order by id desc limit 1"),
    };
    save();
    console.log(JSON.stringify(state.fixtures));
}

function env() {
    const spin = args["spin-root"] ?? mainCheckout();
    const [redisHost, redisPort] = String(args.redis ?? "127.0.0.1:6379").split(":");
    if (!state.db) throw new Error("run `stack.mjs up` (db-up) first");
    const api = `http://localhost:${PORTS.api}`;
    const apiSrc = readEnvFile(path.join(spin, "apps/api/.env"));
    const accessLog = path.join(out, "api-access.ndjson");
    writeEnvFile(path.join(APP_DIR("api"), ".env"), {
        ...apiSrc,
        NODE_ENV: "production",
        PORT: PORTS.api,
        HOST: "127.0.0.1",
        APP_NAME: API_APP_NAME,
        LOG_LEVEL: "warn",
        DB_HOST: state.db.host,
        DB_PORT: state.db.port,
        DB_DATABASE: state.db.database,
        /** Bootstrap-only; the CI cluster's superuser password differs from the spin's. */
        DB_SUPERUSER_USER: undefined,
        DB_SUPERUSER_PASSWORD: undefined,
        REDIS_HOST: redisHost,
        REDIS_PORT: redisPort,
        ALLOWED_ORIGINS: [
            `http://${HOSTS.web}`,
            `http://${HOSTS.admin}`,
            `http://${HOSTS.platform}`,
            `http://localhost:${PORTS.admin}`,
        ].join(","),
        /** The one admin host (`admin.localhost:<port>/<shop>/…`); a spin's old per-shop template is dropped. */
        ADMIN_ORIGIN: `http://${HOSTS.admin}`,
        ADMIN_URL_TEMPLATE: undefined,
        SHOP_URL_TEMPLATE: `http://{slug}.shops.localhost:${PORTS.web}`,
        STOREFRONT_INTERNAL_URL: `http://localhost:${PORTS.web}`,
        DEV_OBSERVABILITY: "false",
        SPIN_API_LOG_PATH: undefined,
        API_ACCESS_LOG_FILE: accessLog,
    });
    const appEnv = (app, extra) => {
        const src = readEnvFile(path.join(spin, `apps/${app}/.env.local`));
        writeEnvFile(path.join(APP_DIR(app), ".env.local"), {
            ...src,
            NEXT_PUBLIC_API_BASE_URL: api,
            API_BASE_URL: api,
            NEXT_PUBLIC_SITE_URL: `http://localhost:${PORTS[app]}`,
            NEXT_PUBLIC_DEFAULT_LOCALE: "fa",
            ...extra,
        });
    };
    appEnv("web", { NEXT_PUBLIC_SHOPS_ROOT: "shops.localhost" });
    appEnv("admin", { NEXT_PUBLIC_ADMIN_ROOT: "admin.localhost", NEXT_PUBLIC_CONSOLE_URL: `http://${HOSTS.platform}` });
    appEnv("platform", {});
    state.env = { spinRoot: spin, redis: `${redisHost}:${redisPort}`, accessLog };
    save();
}

async function apiUp() {
    const dir = APP_DIR("api");
    if (args.build || !existsSync(path.join(dir, "build/bin/server.js"))) {
        const t0 = Date.now();
        execFileSync("node", ["ace", "build"], { cwd: dir, stdio: "inherit" });
        state.apiBuildMs = Date.now() - t0;
    }
    await apiDown(true);
    const log = openSync(path.join(out, "api.log"), "a");
    /** `build/` resolves dependencies from `apps/api/node_modules` (Node walks up), so no `pnpm i --prod` is needed. */
    const child = spawn("node", ["bin/server.js"], {
        cwd: path.join(dir, "build"),
        env: { ...process.env, ...readEnvFile(path.join(dir, ".env")) },
        detached: true,
        stdio: ["ignore", log, log],
    });
    child.unref();
    state.api = { pid: child.pid, port: PORTS.api, startedAt: new Date().toISOString() };
    save();
    await waitForHttp(`http://127.0.0.1:${PORTS.api}/health/live`, { timeoutMs: 60_000 });
    console.log(`api up on :${PORTS.api} (pid ${child.pid})`);
}

async function apiDown(quiet = false) {
    const pid = state.api?.pid;
    if (!pid) return;
    try {
        process.kill(-pid, "SIGTERM");
        for (let i = 0; i < 40; i += 1) {
            process.kill(-pid, 0);
            await sleep(250);
        }
        process.kill(-pid, "SIGKILL");
    } catch {
        /** Exited. */
    }
    delete state.api;
    save();
    if (!quiet) console.log("api stopped");
}

/**
 * Empties the API's caches: deletes the `<APP_NAME>:*` keys (only those) from the Redis the
 * stack uses and restarts the API, which drops its in-process L1. Runtime runs start from here so
 * the crawl's API and database cost is the same on every run.
 */
async function apiCold() {
    const [host, port] = String(state.env?.redis ?? "127.0.0.1:6379").split(":");
    const container = args["redis-container"] ?? DEFAULT_REDIS_CONTAINER;
    if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`api-cold only knows the local CI Redis, not ${host}`);
    const prefix = `${API_APP_NAME}:`;
    const keys = sh("docker", ["exec", container, "redis-cli", "-p", "6379", "--scan", "--pattern", `${prefix}*`])
        .split("\n")
        .filter((k) => k.startsWith(prefix));
    for (let i = 0; i < keys.length; i += 500)
        sh("docker", ["exec", container, "redis-cli", "-p", "6379", "del", ...keys.slice(i, i + 500)]);
    console.log(`flushed ${keys.length} ${prefix}* keys (port ${port} on the host)`);
    await apiUp();
}

function pgssReset() {
    state.pgssSince = new Date().toISOString();
    save();
    console.log(`statement stats window starts ${state.pgssSince}`);
}

/** Folds literals so statements that differ only in constants aggregate together. */
function normalize(query) {
    return query
        .replace(/\s+/g, " ")
        .replace(/'(?:[^']|'')*'/g, "?")
        .replace(/\b\d+(\.\d+)?\b/g, "?")
        .replace(/\(\s*\?(\s*,\s*\?)+\s*\)/g, "(?…)")
        .trim();
}

/**
 * Aggregates the copy's statement log since `pgss-reset` into `pgss-<label>.json`: top statements by
 * total execution time and by calls. `execute` / simple `statement` lines are execution; `parse` and
 * `bind` lines (extended protocol) are reported as protocol overhead.
 */
function pgssTop() {
    const since = state.pgssSince;
    if (!since) throw new Error("run pgss-reset first");
    /** Postgres logs to stderr, which `docker logs` replays on stderr. */
    const logs = spawnSync("docker", ["logs", "--since", since, PG_CONTAINER], {
        encoding: "utf8",
        maxBuffer: 1024 * 1024 * 1024,
    });
    const raw = `${logs.stdout}\n${logs.stderr}`;
    const records = [];
    for (const line of raw.split("\n")) {
        if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(line)) records.push(line);
        else if (records.length && line.startsWith("\t")) records[records.length - 1] += ` ${line.trim()}`;
    }
    const byQuery = new Map();
    let overheadMs = 0;
    let execCalls = 0;
    let execMs = 0;
    for (const rec of records) {
        const m = /LOG:\s+duration: ([\d.]+) ms\s+(statement|execute [^:]*|parse [^:]*|bind [^:]*): (.*)$/.exec(rec);
        if (!m) continue;
        const ms = Number(m[1]);
        const kind = m[2].split(" ")[0];
        if (kind === "parse" || kind === "bind") {
            overheadMs += ms;
            continue;
        }
        const query = normalize(m[3]);
        if (/^(BEGIN|COMMIT|ROLLBACK|SET|SELECT set_config)/i.test(query)) {
            const key = query.slice(0, 40);
            const row = byQuery.get(key) ?? { calls: 0, totalMs: 0, maxMs: 0, query: key };
            row.calls += 1;
            row.totalMs += ms;
            row.maxMs = Math.max(row.maxMs, ms);
            byQuery.set(key, row);
        } else {
            const row = byQuery.get(query) ?? { calls: 0, totalMs: 0, maxMs: 0, query };
            row.calls += 1;
            row.totalMs += ms;
            row.maxMs = Math.max(row.maxMs, ms);
            byQuery.set(query, row);
        }
        execCalls += 1;
        execMs += ms;
    }
    const rows = [...byQuery.values()].map((r) => ({
        calls: r.calls,
        totalMs: Math.round(r.totalMs * 10) / 10,
        meanMs: Math.round((r.totalMs / r.calls) * 1000) / 1000,
        maxMs: Math.round(r.maxMs * 10) / 10,
        query: r.query.length > 600 ? `${r.query.slice(0, 600)}…` : r.query,
    }));
    const limit = Number(args.limit ?? 25);
    writeJson(path.join(out, `pgss-${args.label ?? "run"}.json`), {
        label: args.label ?? "run",
        source: "server log (log_min_duration_statement = 0 on the copy only)",
        since,
        at: new Date().toISOString(),
        statements: rows.length,
        calls: execCalls,
        totalMs: Math.round(execMs),
        parseBindMs: Math.round(overheadMs),
        topByTotalTime: [...rows].sort((a, b) => b.totalMs - a.totalMs).slice(0, limit),
        topByCalls: [...rows].sort((a, b) => b.calls - a.calls).slice(0, 15),
        topByMean: rows
            .filter((r) => r.calls >= 3)
            .sort((a, b) => b.meanMs - a.meanMs)
            .slice(0, 10),
    });
}

switch (cmd) {
    case "up":
        dbUp();
        fixtures();
        env();
        break;
    case "db-up":
        dbUp();
        break;
    case "fixtures":
        fixtures();
        break;
    case "env":
        env();
        break;
    case "api-up":
        await apiUp();
        break;
    case "api-cold":
        await apiCold();
        break;
    case "api-down":
        await apiDown();
        break;
    case "pgss-reset":
        pgssReset();
        break;
    case "pgss-top":
        pgssTop();
        break;
    case "db-down":
        dbDown();
        break;
    case "down":
        await apiDown();
        dbDown();
        break;
    default:
        console.error(
            "usage: stack.mjs up|db-up|fixtures|env|api-up|api-cold|api-down|pgss-reset|pgss-top|db-down|down --out <dir>",
        );
        process.exit(2);
}
