import { test } from "@japa/runner";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { pickInspect, pickStats, readContainers, splitImage } from "#services/infrastructure/docker_probe";
import { cpuRatio, parseCpuTimes, parseDiskPaths, parseMeminfo } from "#services/infrastructure/host_probe";
import { clearMemo, memo, ProbeTimeout, withTimeout } from "#services/infrastructure/memo";
import { redactSql } from "#services/infrastructure/redact_sql";
import { parseRedisInfo } from "#services/infrastructure/redis_probe";
import { requestStats, recordRequestWindow, resetRequestWindow } from "#services/infrastructure/request_window";
import { describeBucket } from "#services/infrastructure/storage_probe";
import { levelFor, worstLevel } from "#services/infrastructure/thresholds";

test.group("Infrastructure / SQL redaction", () => {
    test("redacts {name}")
        .with([
            {
                name: "string literal",
                sql: "SELECT * FROM users WHERE email = 'a@b.c'",
                out: "SELECT * FROM users WHERE email = ?",
            },
            {
                name: "doubled quotes",
                sql: "UPDATE t SET note = 'it''s secret' WHERE id = 7",
                out: "UPDATE t SET note = ? WHERE id = ?",
            },
            { name: "E-escape", sql: "SELECT E'line\\nbreak'", out: "SELECT ?" },
            { name: "dollar quoting", sql: "DO $body$ BEGIN RAISE 'x'; END $body$", out: "DO ?" },
            { name: "numbers", sql: "SELECT 1, 2.5, -3e4 FROM t LIMIT 10", out: "SELECT ?, ?, -? FROM t LIMIT ?" },
            {
                name: "bind params survive",
                sql: "SELECT * FROM t WHERE id = $1 AND x = $2",
                out: "SELECT * FROM t WHERE id = $1 AND x = $2",
            },
            { name: "identifiers keep digits", sql: 'SELECT t1.c2 FROM "Tab3" t1', out: 'SELECT t1.c2 FROM "Tab3" t1' },
            { name: "comments dropped", sql: "SELECT 1 -- token 'abc'\n/* pw=hunter2 */ FROM t", out: "SELECT ? FROM t" },
        ])
        .run(({ assert }, row) => {
            assert.equal(redactSql(row.sql), row.out);
        });

    test("truncates long statements with an ellipsis", ({ assert }) => {
        const out = redactSql(`SELECT ${"col, ".repeat(200)} x FROM t`, 50);
        assert.lengthOf(out, 50);
        assert.isTrue(out.endsWith("…"));
    });

    test("null and empty input", ({ assert }) => {
        assert.equal(redactSql(null), "");
        assert.equal(redactSql(""), "");
    });
});

test.group("Infrastructure / host parsing", () => {
    test("CPU busy share between two /proc/stat readings", ({ assert }) => {
        const a = parseCpuTimes("cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 1 2 3")!;
        const b = parseCpuTimes("cpu  150 0 150 900 0 0 0 0 0 0\n")!;
        assert.deepEqual(a, { idle: 800, total: 1000 });
        assert.closeTo(cpuRatio(a, b)!, 0.5, 1e-9);
        assert.isNull(cpuRatio(a, a));
    });

    test("meminfo values are converted from kB", ({ assert }) => {
        const mem = parseMeminfo("MemTotal:       16384 kB\nMemAvailable:    4096 kB\nHugePages_Total:       0\n");
        assert.equal(mem.MemTotal, 16384 * 1024);
        assert.equal(mem.MemAvailable, 4096 * 1024);
        assert.equal(mem.HugePages_Total, 0);
    });

    test("INFRA_DISK_PATHS parsing", ({ assert }) => {
        assert.deepEqual(parseDiskPaths(undefined), [{ label: "root", path: "/" }]);
        assert.deepEqual(parseDiskPaths("docker:/app/storage, /var/backups"), [
            { label: "docker", path: "/app/storage" },
            { label: "/var/backups", path: "/var/backups" },
        ]);
    });
});

test.group("Infrastructure / Docker parsing", () => {
    test("image refs split into image + tag", ({ assert }) => {
        assert.deepEqual(splitImage("registry.local:5000/calibra-api:abc123"), {
            image: "registry.local:5000/calibra-api",
            tag: "abc123",
        });
        assert.deepEqual(splitImage("postgres@sha256:dead"), { image: "postgres", tag: null });
        assert.deepEqual(splitImage("redis:7-alpine@sha256:beef"), { image: "redis", tag: "7-alpine" });
    });

    test("stats: CPU share of the host, memory net of page cache, summed network", ({ assert }) => {
        const picked = pickStats({
            cpu_stats: { cpu_usage: { total_usage: 3_000 }, system_cpu_usage: 20_000, online_cpus: 4 },
            precpu_stats: { cpu_usage: { total_usage: 1_000 }, system_cpu_usage: 10_000 },
            memory_stats: { usage: 500, limit: 1000, stats: { inactive_file: 100 } },
            networks: { eth0: { rx_bytes: 10, tx_bytes: 20 }, eth1: { rx_bytes: 1, tx_bytes: 2 } },
        });
        assert.closeTo(picked.cpuRatio!, 0.2, 1e-9);
        assert.equal(picked.memUsed, 400);
        assert.equal(picked.memLimit, 1000);
        assert.equal(picked.rx, 11);
        assert.equal(picked.tx, 22);
    });

    test("inspect picks only restart count, start time and health", ({ assert }) => {
        const picked = pickInspect({
            RestartCount: 3,
            State: { StartedAt: "2026-11-29T10:00:00Z", Health: { Status: "healthy" } },
            Config: { Env: ["APP_KEY=super-secret"] },
        });
        assert.deepEqual(picked, { restarts: 3, startedAt: "2026-11-29T10:00:00Z", health: "healthy" });
        assert.notInclude(JSON.stringify(picked), "super-secret");
    });

    test("readContainers talks GET-only to the proxy and never leaks container env", async ({ assert, cleanup }) => {
        const seen: string[] = [];
        const server: Server = createServer((req, res) => {
            seen.push(`${req.method} ${req.url}`);
            res.setHeader("content-type", "application/json");
            if (req.url?.startsWith("/containers/json")) {
                res.end(
                    JSON.stringify([
                        {
                            Id: "a".repeat(64),
                            Names: ["/calibra-api-1"],
                            Image: "reg/calibra-api:sha1",
                            State: "running",
                            Status: "Up 1 hour (healthy)",
                            Labels: { "com.docker.compose.service": "api", "org.opencontainers.image.revision": "sha1" },
                        },
                        {
                            Id: "b".repeat(64),
                            Names: ["/calibra-ops-1"],
                            Image: "reg/calibra-api:sha1",
                            State: "exited",
                            Labels: {},
                        },
                    ]),
                );
                return;
            }
            if (req.url?.endsWith("/json")) {
                res.end(
                    JSON.stringify({
                        RestartCount: 1,
                        State: { StartedAt: new Date().toISOString() },
                        Config: { Env: ["DB_PASSWORD=leak-me"] },
                    }),
                );
                return;
            }
            res.end(
                JSON.stringify({
                    cpu_stats: { cpu_usage: { total_usage: 2 }, system_cpu_usage: 10 },
                    precpu_stats: { cpu_usage: { total_usage: 1 }, system_cpu_usage: 5 },
                    memory_stats: { usage: 1024, limit: 4096 },
                }),
            );
        });
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        cleanup(() => new Promise<void>((resolve) => server.close(() => resolve())));
        const { port } = server.address() as AddressInfo;

        const rows = await readContainers(`http://127.0.0.1:${port}`, "calibra");
        assert.lengthOf(rows, 2);
        const api = rows.find((r) => r.service === "api")!;
        assert.equal(api.tag, "sha1");
        assert.equal(api.restarts, 1);
        assert.closeTo(api.cpu_ratio!, 0.2, 1e-9);
        assert.equal(api.memory_used_bytes, 1024);
        assert.isNull(rows.find((r) => r.state === "exited")!.cpu_ratio);
        assert.notInclude(JSON.stringify(rows), "leak-me");
        assert.isTrue(seen.every((line) => line.startsWith("GET ")));
        assert.include(decodeURIComponent(seen[0]), '"com.docker.compose.project=calibra"');
        assert.notExists(seen.find((line) => line.includes(`${"b".repeat(64)}/stats`)));
    });
});

test.group("Infrastructure / Redis INFO parsing", () => {
    test("picks memory, policy, keyspace and hit ratio", ({ assert }) => {
        const info = [
            "# Server",
            "redis_version:7.4.1",
            "uptime_in_seconds:3600",
            "# Memory",
            "used_memory:1048576",
            "used_memory_peak:2097152",
            "maxmemory:536870912",
            "maxmemory_policy:volatile-lru",
            "# Stats",
            "instantaneous_ops_per_sec:42",
            "keyspace_hits:90",
            "keyspace_misses:10",
            "evicted_keys:0",
            "# Clients",
            "connected_clients:7",
            "# Keyspace",
            "db0:keys=120,expires=100,avg_ttl=0",
            "db1:keys=3,expires=0,avg_ttl=0",
        ].join("\r\n");
        const snap = parseRedisInfo(info);
        assert.equal(snap.version, "7.4.1");
        assert.equal(snap.max_memory_bytes, 536870912);
        assert.equal(snap.eviction_policy, "volatile-lru");
        assert.equal(snap.ops_per_sec, 42);
        assert.closeTo(snap.hit_ratio!, 0.9, 1e-9);
        assert.deepEqual(snap.keyspace, [
            { db: "db0", keys: 120, expires: 100 },
            { db: "db1", keys: 3, expires: 0 },
        ]);
        assert.isNull(parseRedisInfo("maxmemory:0").max_memory_bytes);
    });
});

test.group("Infrastructure / request window", (group) => {
    group.each.teardown(() => resetRequestWindow());

    test("rate, p95 and error rate over complete minutes", ({ assert }) => {
        let now = 10 * 60_000;
        resetRequestWindow(() => now);
        for (let i = 0; i < 95; i++) recordRequestWindow(200, 0.02);
        for (let i = 0; i < 4; i++) recordRequestWindow(200, 0.4);
        recordRequestWindow(503, 3);
        now += 60_000;
        const stats = requestStats(1);
        assert.equal(stats.requests, 100);
        assert.closeTo(stats.rate_per_sec, 100 / 60, 1e-9);
        assert.equal(stats.p95_ms, 25);
        assert.closeTo(stats.error_rate!, 0.01, 1e-9);
    });

    test("no traffic → null p95 / error rate", ({ assert }) => {
        resetRequestWindow(() => 5 * 60_000);
        const stats = requestStats(5);
        assert.equal(stats.requests, 0);
        assert.isNull(stats.p95_ms);
        assert.isNull(stats.error_rate);
    });
});

test.group("Infrastructure / memo, thresholds, bucket", (group) => {
    group.each.teardown(() => clearMemo());

    test("memo shares one in-flight factory and caches within the TTL", async ({ assert }) => {
        let calls = 0;
        const factory = async () => {
            calls += 1;
            await new Promise((resolve) => setTimeout(resolve, 10));
            return calls;
        };
        const [a, b] = await Promise.all([memo("t:k", 1000, factory), memo("t:k", 1000, factory)]);
        assert.equal(a, 1);
        assert.equal(b, 1);
        assert.equal(await memo("t:k", 1000, factory), 1);
        assert.equal(calls, 1);
    });

    test("stale-while-revalidate returns the stale value and refreshes in the background", async ({ assert }) => {
        let value = 1;
        await memo("t:swr", 0, async () => value);
        value = 2;
        assert.equal(await memo("t:swr", 0, async () => value, 60_000), 1);
        await new Promise((resolve) => setTimeout(resolve, 5));
        assert.equal(await memo("t:swr", 60_000, async () => 3), 2);
    });

    test("withTimeout rejects with ProbeTimeout", async ({ assert }) => {
        await assert.rejects(() => withTimeout(new Promise(() => undefined), 10, "x"), ProbeTimeout as never);
    });

    test("levels", ({ assert }) => {
        const band = { warning: 0.8, critical: 0.9 };
        assert.equal(levelFor(0.5, band), "ok");
        assert.equal(levelFor(0.8, band), "warning");
        assert.equal(levelFor(0.95, band), "critical");
        assert.equal(levelFor(null, band), "unknown");
        assert.equal(worstLevel(["ok", "warning", "unknown"]), "warning");
        assert.equal(worstLevel([]), "unknown");
    });

    test("bucket description never carries credentials", ({ assert }) => {
        const out = describeBucket({
            endpoint: "https://AKIA:secret@s3.ir-thr-at1.arvanstorage.ir",
            bucket: "calibra-media",
            publicUrl: "https://cdn.example.com/calibra-media",
        });
        assert.deepEqual(out, {
            provider: "arvan",
            endpoint_host: "s3.ir-thr-at1.arvanstorage.ir",
            bucket: "calibra-media",
            public_host: "cdn.example.com",
        });
    });
});
