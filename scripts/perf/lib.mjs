/**
 * Shared helpers for the performance harness (`scripts/perf/*`): argument parsing, the perf stack's
 * ports and hosts, process-group spawning and teardown, process-group RSS, timing statistics, the
 * Playwright sign-in flows and JSON output. Node built-ins only; Playwright resolves from the repo
 * root (`@playwright/test`, already a root devDependency).
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { gzipSync } from "node:zlib";

export const ROOT = path.resolve(import.meta.dirname, "../..");

export function parseArgs(argv = process.argv.slice(2)) {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (!arg.startsWith("--")) {
            out._.push(arg);
            continue;
        }
        const [key, inline] = arg.slice(2).split("=", 2);
        if (inline !== undefined) out[key] = inline;
        else if (argv[i + 1] === undefined || argv[i + 1].startsWith("--")) out[key] = true;
        else {
            out[key] = argv[i + 1];
            i += 1;
        }
    }
    return out;
}

/** Where results go: `--out`, else `PERF_OUT`, else `<repo>/perf-out`. */
export function outDir(args) {
    const dir = path.resolve(args.out ?? process.env.PERF_OUT ?? path.join(ROOT, "perf-out"));
    mkdirSync(dir, { recursive: true });
    return dir;
}

/** The perf stack's ports. `PERF_PORT_BASE` (default 14500) shifts the whole block. */
const base = Number(process.env.PERF_PORT_BASE ?? 14500);
export const PORTS = { api: base + 1, web: base + 2, admin: base + 3, platform: base + 4, marketing: base + 5 };

/**
 * The shop every measurement runs against, and the hosts each app is reached on (Chromium resolves
 * `*.localhost` to loopback). The admin is one host with the shop in the path
 * (`admin.localhost:<port>/<shop>/…`, `docs/multi-workspace.md`); the storefront stays per shop.
 */
export const SHOP = process.env.PERF_SHOP ?? "electro";
export const HOSTS = {
    web: `${SHOP}.shops.localhost:${PORTS.web}`,
    admin: `admin.localhost:${PORTS.admin}`,
    platform: `localhost:${PORTS.platform}`,
    marketing: `localhost:${PORTS.marketing}`,
};
export const baseUrl = (app) => `http://${HOSTS[app]}`;

/**
 * A page path as the app serves it: the admin's shop pages live under `/<shop>` on the one admin
 * host (account pages such as `/login` and `/account` stay at the root); other apps take it as is.
 */
export const shopPath = (app, route) => (app === "admin" ? `/${SHOP}${route}` : route);

/** The admin BFF's prefix for the shop under test (`/api/admin/<shop>/…`); the console's is `/api/platform/`. */
export const bffPrefixFor = (app) => (app === "admin" ? `/api/admin/${SHOP}/` : "/api/platform/");

export const LOGINS = {
    admin: {
        email: process.env.PERF_ADMIN_EMAIL ?? `admin@${SHOP}.raayti.dev`,
        password: process.env.PERF_PASSWORD ?? "Passw0rd1!",
    },
    platform: {
        email: process.env.PERF_PLATFORM_EMAIL ?? "platform@raayti.dev",
        password: process.env.PERF_PASSWORD ?? "Passw0rd1!",
    },
};

export const APP_DIR = (app) => path.join(ROOT, "apps", app);

/** The stack state written by `stack.mjs` (database endpoint, fixtures). */
export function readState(args) {
    const file = path.join(outDir(args), "stack.json");
    if (!existsSync(file)) throw new Error(`no ${file}: run \`node scripts/perf/stack.mjs up --out <dir>\` first`);
    return JSON.parse(readFileSync(file, "utf8"));
}

export function writeJson(file, data) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`wrote ${file}`);
}

export function readJson(file) {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

/** Machine context recorded with every result: a busy machine skews compile and build times. */
export function machine() {
    const load = readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).map(Number);
    const mem = Object.fromEntries(
        readFileSync("/proc/meminfo", "utf8")
            .split("\n")
            .filter(Boolean)
            .map((line) => {
                const [k, v] = line.split(":");
                return [k, Number.parseInt(v, 10)];
            }),
    );
    let gitHead = null;
    try {
        gitHead = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT }).toString().trim();
    } catch {
        gitHead = null;
    }
    return {
        at: new Date().toISOString(),
        node: process.version,
        gitHead,
        loadavg: load,
        memAvailableMb: Math.round(mem.MemAvailable / 1024),
        cpus: readFileSync("/proc/cpuinfo", "utf8")
            .split("\n")
            .filter((l) => l.startsWith("processor")).length,
    };
}

export function quantile(values, q) {
    const sorted = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return round(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
}
export const median = (values) => quantile(values, 0.5);
export const round = (n, d = 1) => (n === null || n === undefined ? null : Math.round(n * 10 ** d) / 10 ** d);
export const stats = (values) => ({
    n: values.length,
    p50: quantile(values, 0.5),
    p95: quantile(values, 0.95),
    min: quantile(values, 0),
    max: quantile(values, 1),
});

export const gzipSize = (buf) => gzipSync(buf).length;

/** Every live pid whose process group is `pgid`. */
function groupPids(pgid) {
    const pids = [];
    for (const name of readdirSync("/proc")) {
        if (!/^\d+$/.test(name)) continue;
        try {
            const stat = readFileSync(`/proc/${name}/stat`, "utf8");
            const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
            if (Number(fields[2]) === pgid) pids.push(Number(name));
        } catch {
            /** The process exited between readdir and read. */
        }
    }
    return pids;
}

/** RSS of a whole process group in MB (the `next dev` launcher, `next-server`, Turbopack's PostCSS workers), plus the largest member. */
export function groupRss(pgid) {
    let total = 0;
    let largest = 0;
    const members = [];
    for (const pid of groupPids(pgid)) {
        try {
            const status = readFileSync(`/proc/${pid}/status`, "utf8");
            const kb = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0);
            const name = /Name:\s+(.+)/.exec(status)?.[1] ?? "?";
            total += kb;
            largest = Math.max(largest, kb);
            members.push({ pid, name, mb: Math.round(kb / 1024) });
        } catch {
            /** Gone. */
        }
    }
    return { totalMb: Math.round(total / 1024), largestMb: Math.round(largest / 1024), members };
}

/**
 * Spawns a server in its own process group so every child (next-server, workers) can be measured
 * and killed together. Resolves `ready` when `readyPattern` shows up on stdout/stderr, with the
 * wall time since spawn. Output is mirrored into `logFile`.
 */
export function startServer({ name, cmd, args, cwd, env, readyPattern, logFile, timeoutMs = 300_000 }) {
    const started = performance.now();
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const lines = [];
    const listeners = new Set();
    const log = logFile ? (chunk) => writeFileSync(logFile, chunk, { flag: "a" }) : () => undefined;
    const onData = (buf) => {
        const text = buf.toString();
        log(text);
        for (const line of text.split("\n")) {
            if (!line.trim()) continue;
            const entry = { t: performance.now(), line };
            lines.push(entry);
            for (const fn of listeners) fn(entry);
        }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
    const ready = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${name}: not ready after ${timeoutMs} ms`)), timeoutMs);
        const check = (entry) => {
            if (readyPattern.test(entry.line)) {
                clearTimeout(timer);
                listeners.delete(check);
                resolve({ ms: Math.round(entry.t - started), line: entry.line.trim() });
            }
        };
        listeners.add(check);
        exited.then(({ code, signal }) => {
            clearTimeout(timer);
            reject(new Error(`${name} exited (${code ?? signal}) before ready; see ${logFile}`));
        });
    });
    return {
        child,
        pgid: child.pid,
        lines,
        ready,
        exited,
        /** Waits for the next output line matching `pattern` after `since` (performance.now()). */
        waitForLine(pattern, since, timeoutMs2 = 300_000) {
            const hit = lines.find((e) => e.t >= since && pattern.test(e.line));
            if (hit) return Promise.resolve(hit);
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    listeners.delete(check);
                    reject(new Error(`${name}: no line ${pattern} within ${timeoutMs2} ms`));
                }, timeoutMs2);
                const check = (entry) => {
                    if (entry.t >= since && pattern.test(entry.line)) {
                        clearTimeout(timer);
                        listeners.delete(check);
                        resolve(entry);
                    }
                };
                listeners.add(check);
            });
        },
        rss: () => groupRss(child.pid),
        async stop() {
            if (child.exitCode !== null || child.signalCode !== null) return;
            try {
                process.kill(-child.pid, "SIGTERM");
            } catch {
                return;
            }
            /** 30 s: a `next dev` that persists its Turbopack cache on exit can take a few seconds (dev-loop.mjs). */
            const done = await Promise.race([exited.then(() => true), sleep(30_000).then(() => false)]);
            if (!done) {
                try {
                    process.kill(-child.pid, "SIGKILL");
                } catch {
                    /** Already gone. */
                }
                await exited;
            }
            /** Stragglers that changed process group are not expected; sweep the group once more. */
            for (const pid of groupPids(child.pid)) {
                try {
                    process.kill(pid, "SIGKILL");
                } catch {
                    /** Gone. */
                }
            }
        },
    };
}

/** Polls `url` until it answers (any status below 500) or the timeout passes. */
export async function waitForHttp(url, { timeoutMs = 120_000, headers = {} } = {}) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
        try {
            const res = await fetch(url, { headers, redirect: "manual" });
            if (res.status < 500) return res.status;
        } catch {
            /** Not listening yet. */
        }
        await sleep(250);
    }
    throw new Error(`${url} did not answer within ${timeoutMs} ms`);
}

/** Environment the Next apps run with: their own `.env.local` (written by `stack.mjs env`) plus a heap cap. */
export function nextEnv(extra = {}) {
    return {
        NEXT_TELEMETRY_DISABLED: "1",
        NODE_OPTIONS: process.env.PERF_NODE_OPTIONS ?? "--max-old-space-size=4096",
        ...extra,
    };
}

export const nextBin = (app) => path.join(APP_DIR(app), "node_modules/.bin/next");

/** File count and bytes under a directory (recursive), optionally filtered by extension. */
export function dirStats(dir, ext = null) {
    let files = 0;
    let bytes = 0;
    if (!existsSync(dir)) return { files, bytes };
    const walk = (d) => {
        for (const entry of readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, entry.name);
            if (entry.isDirectory()) walk(p);
            else if (!ext || entry.name.endsWith(ext)) {
                files += 1;
                bytes += statSync(p).size;
            }
        }
    };
    walk(dir);
    return { files, bytes };
}

export async function playwright() {
    return import("@playwright/test");
}

/**
 * Signs in through the app's own login page (so the session cookie is exactly what a real browser
 * gets) and returns the wall time. Admin and the console share the shape: email, password, submit; the
 * admin opens on its mobile tab, so its email tab comes first.
 */
export async function signIn(page, app) {
    const { email, password } = LOGINS[app];
    const t0 = performance.now();
    await page.goto(`${baseUrl(app)}/login`, { waitUntil: "domcontentloaded", timeout: 600_000 });
    if (app === "admin") {
        const emailTab = page.getByRole("tab", { name: /ایمیل|email/i });
        await page.locator("form").first().waitFor({ timeout: 600_000 });
        if (await emailTab.isVisible()) await emailTab.click();
    }
    await page.locator("input[name=email]").first().fill(email);
    await page
        .getByLabel(/رمز|password/i)
        .first()
        .fill(password);
    await page
        .getByRole("button", { name: /ورود|sign in|login/i })
        .first()
        .click();
    await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 600_000 });
    return Math.round(performance.now() - t0);
}

/** `Cookie` header for Node `fetch` calls made on behalf of a signed-in browser context. */
export async function cookieHeader(context, url) {
    const cookies = await context.cookies(url);
    return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

export { sleep };

/**
 * The machine-wide perf lock. Timing steps (builds, the dev loop, runtime runs) hold it for their
 * whole run so two agents never time things at once and add noise to each other's numbers;
 * correctness gates (lint, tests) never take it. The lock is a file created with `O_EXCL` holding the
 * owner's pid, label and start time; a lock whose pid is gone is stale and is taken over. A step run
 * by `run-all.mjs` or another harness script inherits its parent's lock (`PERF_LOCK_OWNER`).
 *
 * `PERF_LOCK_FILE` moves the file (default `/tmp/raayti-perf.lock`), `PERF_LOCK_TIMEOUT_MS` bounds
 * the wait (default 3 h), and `PERF_LOCK=off` skips it (for a run nobody else times against).
 */
export const LOCK_FILE = process.env.PERF_LOCK_FILE ?? "/tmp/raayti-perf.lock";

function readLock() {
    try {
        return JSON.parse(readFileSync(LOCK_FILE, "utf8"));
    } catch {
        return null;
    }
}

function pidAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return error.code === "EPERM";
    }
}

export async function acquirePerfLock(label) {
    if (process.env.PERF_LOCK === "off") return () => undefined;
    const inherited = Number(process.env.PERF_LOCK_OWNER);
    const holder = readLock();
    if (holder && (holder.pid === process.pid || (inherited && holder.pid === inherited))) return () => undefined;
    const deadline = Date.now() + Number(process.env.PERF_LOCK_TIMEOUT_MS ?? 3 * 3600_000);
    let announced = false;
    for (;;) {
        try {
            writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, label, cwd: ROOT, since: new Date().toISOString() }), {
                flag: "wx",
            });
            break;
        } catch (error) {
            if (error.code !== "EEXIST") throw error;
            const current = readLock();
            if (!current || !pidAlive(current.pid)) {
                rmSync(LOCK_FILE, { force: true });
                continue;
            }
            if (Date.now() > deadline) throw new Error(`perf lock ${LOCK_FILE} still held by ${JSON.stringify(current)}`);
            if (!announced) {
                console.log(
                    `waiting for the perf lock (${LOCK_FILE}): held by ${current.label} (pid ${current.pid}, since ${current.since})`,
                );
                announced = true;
            }
            await sleep(5000);
        }
    }
    process.env.PERF_LOCK_OWNER = String(process.pid);
    const release = () => {
        if (readLock()?.pid === process.pid) rmSync(LOCK_FILE, { force: true });
    };
    process.on("exit", release);
    return release;
}

/** The port `next start` listens on behind the edge emulator: the app's perf port + 50. */
export const upstreamPort = (app) => PORTS[app] + 50;

/**
 * `next start` behind the edge emulator (`edge-proxy.mjs`): Next on {@link upstreamPort}, the proxy
 * on the app's perf port, so browsers and `fetch` calls see what the production edge serves.
 * `edge: false` (the runtime scripts' `--no-edge`) puts Next straight on the perf port instead. The
 * returned handle measures and stops both; `rss()` is Next's group only.
 */
export function startNextProduction({ app, logFile, edge = true, env = {} }) {
    const next = startServer({
        name: `next start ${app}`,
        cmd: nextBin(app),
        args: ["start", "-p", String(edge ? upstreamPort(app) : PORTS[app])],
        cwd: APP_DIR(app),
        env: nextEnv({ NODE_ENV: "production", ...env }),
        readyPattern: /Ready in/,
        logFile,
    });
    if (!edge) return next;
    const proxy = startServer({
        name: `edge ${app}`,
        cmd: process.execPath,
        args: [
            path.join(import.meta.dirname, "edge-proxy.mjs"),
            "--listen",
            String(PORTS[app]),
            "--upstream",
            String(upstreamPort(app)),
        ],
        cwd: ROOT,
        env: {},
        readyPattern: /edge ready/,
        logFile,
    });
    return {
        ...next,
        ready: Promise.all([next.ready, proxy.ready]).then(([n]) => n),
        async stop() {
            await proxy.stop();
            await next.stop();
        },
    };
}
