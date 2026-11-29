import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import type { ContainerRow } from "#services/infrastructure/docker_probe";
import { resetHealthEvents } from "#services/infrastructure/health_events";
import { clearMemo } from "#services/infrastructure/memo";
import { parseRedisInfo } from "#services/infrastructure/redis_probe";
import { runSamplerTick, resetSamplerState } from "#services/infrastructure/sampler";
import { purgeSamples, writeSamples } from "#services/infrastructure/samples";
import { overrideInfraSources, restoreInfraSources, Unavailable } from "#services/infrastructure/sources";
import env from "#start/env";
import { operatorToken, resetPlatformFixtures } from "#tests/helpers/platform";

const BASE = "/api/v1/platform/infrastructure";

const CONTAINER: ContainerRow = {
    id: "abc123def456",
    name: "calibra-api-1",
    service: "api",
    image: "registry.example/calibra-api",
    tag: "0123abcd",
    revision: "0123abcd",
    state: "running",
    health: "healthy",
    status: "Up 2 hours (healthy)",
    started_at: new Date(Date.now() - 7_200_000).toISOString(),
    uptime_seconds: 7200,
    restarts: 0,
    cpu_ratio: 0.12,
    memory_used_bytes: 300_000_000,
    memory_limit_bytes: 8_000_000_000,
    network_rx_bytes: 1000,
    network_tx_bytes: 2000,
};

const HOST = {
    cpu_count: 4,
    cpu_ratio: 0.42,
    load: { one: 1.2, five: 0.9, fifteen: 0.7 },
    memory: { total_bytes: 8e9, used_bytes: 7.2e9, available_bytes: 0.8e9, used_ratio: 0.9 },
    swap: { total_bytes: 0, used_bytes: 0 },
    cgroup: null,
    disks: [{ label: "docker", path: "/app/storage", total_bytes: 100e9, used_bytes: 95e9, free_bytes: 5e9, used_ratio: 0.95 }],
    uptime_seconds: 86_400,
    hostname: "test-host",
    kernel: "6.0.0",
};

function healthySources() {
    overrideInfraSources({
        host: async () => HOST,
        containers: async () => [
            CONTAINER,
            { ...CONTAINER, id: "fff", name: "calibra-worker-1", service: "worker", health: "unhealthy" },
        ],
        redis: async () =>
            parseRedisInfo("redis_version:7.4.0\r\nused_memory:1000\r\nmaxmemory:2000\r\nmaxmemory_policy:volatile-lru"),
        backup: async () => ({
            finished_at: new Date(Date.now() - 30 * 3_600_000).toISOString(),
            stamp: "20261128T224500Z",
            size_bytes: 1024,
            files: ["db.dump"],
            encrypted: false,
            offbox: false,
        }),
    });
}

test.group("Platform infrastructure", (group) => {
    group.each.setup(async () => {
        await resetPlatformFixtures();
        await db.connection("postgres_admin").rawQuery("TRUNCATE infra_samples");
        clearMemo();
        resetSamplerState();
        resetHealthEvents();
        return () => {
            restoreInfraSources();
            clearMemo();
        };
    });

    test("every endpoint requires a platform token", async ({ client }) => {
        for (const path of ["overview", "containers", "database", "queues", "storage", "timeseries?group=overview"]) {
            const res = await client.get(`${BASE}/${path}`);
            res.assertStatus(401);
        }
    });

    test("overview degrades gracefully when Docker, Redis and backups are not configured", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const res = await client.get(`${BASE}/overview`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.deepEqual(data.containers, { available: false, reason: "not_configured" });
        assert.deepEqual(data.redis, { available: false, reason: "not_configured" });
        assert.deepEqual(data.backups, { available: false, reason: "not_configured" });
        assert.isTrue(data.postgres.available);
        assert.isAbove(data.postgres.max_connections, 0);
        assert.isTrue(data.queues.available);
        assert.sameMembers(
            data.queues.queues.map((q: { name: string }) => q.name),
            ["default", "imports", "exports", "messages"],
        );
        assert.isNull(data.app.images);
        assert.notExists(data.status.checks.find((c: { key: string }) => c.key === "containers"));
    });

    test("overview derives health pills from thresholds", async ({ client, assert }) => {
        healthySources();
        const pat = await operatorToken(client);
        const res = await client.get(`${BASE}/overview`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        const check = (key: string) => data.status.checks.find((c: { key: string }) => c.key === key);
        assert.equal(check("disk").level, "critical");
        assert.equal(check("disk").label, "docker");
        assert.equal(check("memory").level, "warning");
        assert.equal(check("cpu").level, "ok");
        assert.equal(check("containers").level, "critical");
        assert.equal(check("containers").label, "worker");
        assert.equal(check("redis_memory").level, "ok");
        assert.equal(check("backup_age").level, "warning");
        assert.equal(data.status.level, "critical");
        assert.deepEqual(data.containers.problems, ["worker"]);
        assert.deepEqual(
            data.app.images.map((i: { service: string }) => i.service),
            ["api", "worker"],
        );
    });

    test("a failing source maps to its reason without failing the response", async ({ client, assert }) => {
        overrideInfraSources({
            host: async () => {
                throw new Unavailable("unsupported");
            },
            containers: async () => {
                throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
            },
        });
        const pat = await operatorToken(client);
        const res = await client.get(`${BASE}/containers`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        assert.deepEqual(res.body().data.containers, { available: false, reason: "unreachable" });
        const overview = await client.get(`${BASE}/overview`).header("Authorization", `Bearer ${pat}`);
        assert.deepEqual(overview.body().data.host, { available: false, reason: "unsupported" });
    });

    test("responses never echo secrets or env values", async ({ client, assert }) => {
        healthySources();
        const pat = await operatorToken(client);
        for (const path of ["overview", "containers", "database", "queues", "storage"]) {
            const res = await client.get(`${BASE}/${path}`).header("Authorization", `Bearer ${pat}`);
            res.assertStatus(200);
            const text = JSON.stringify(res.body());
            for (const secret of [env.get("APP_KEY"), env.get("MEDIA_S3_SECRET_ACCESS_KEY")]) {
                assert.notInclude(text, secret, path);
            }
        }
    });

    test("containers, database, queues and storage match the spec", async ({ client, assert }) => {
        healthySources();
        const pat = await operatorToken(client);
        for (const path of ["containers", "database", "queues", "storage"]) {
            const res = await client.get(`${BASE}/${path}`).header("Authorization", `Bearer ${pat}`);
            res.assertStatus(200);
            res.assertAgainstApiSpec();
        }
        const db1 = await client.get(`${BASE}/database`).header("Authorization", `Bearer ${pat}`);
        assert.isTrue(db1.body().data.tables.available);
        assert.isAtMost(db1.body().data.tables.items.length, 15);
        assert.include(["ok", "not_installed", "not_loaded", "error"], db1.body().data.statements.status);
        const storage = await client.get(`${BASE}/storage`).header("Authorization", `Bearer ${pat}`);
        assert.equal(storage.body().data.bucket.bucket, env.get("MEDIA_S3_BUCKET"));
        assert.isNumber(storage.body().data.backups.age_hours);
    });

    test("long-running statements are listed with literals redacted", async ({ client, assert }) => {
        const pat = await operatorToken(client);
        const slow = Promise.resolve(
            db.connection("postgres_admin").rawQuery(`SELECT pg_sleep(6.5), 'card-4111111111111111' AS secret`),
        );
        await new Promise((resolve) => setTimeout(resolve, 5500));
        const res = await client.get(`${BASE}/database`).header("Authorization", `Bearer ${pat}`);
        await slow;
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const items = res.body().data.long_queries.items as Array<{ query: string; duration_seconds: number }>;
        const hit = items.find((q) => q.query.includes("pg_sleep"));
        assert.exists(hit);
        assert.notInclude(hit!.query, "4111");
        assert.include(hit!.query, "pg_sleep(?)");
        assert.isAtLeast(hit!.duration_seconds, 5);
    }).timeout(20_000);

    test("timeseries validates its group and range", async ({ client }) => {
        const pat = await operatorToken(client);
        const bad = await client.get(`${BASE}/timeseries?group=nope`).header("Authorization", `Bearer ${pat}`);
        bad.assertStatus(422);
        const badRange = await client.get(`${BASE}/timeseries?group=overview&range=1y`).header("Authorization", `Bearer ${pat}`);
        badRange.assertStatus(422);
    });

    test("timeseries buckets samples per series and keeps the top 5 containers", async ({ client, assert }) => {
        const now = Date.now();
        for (let m = 0; m < 3; m++) {
            const ts = new Date(now - m * 60_000);
            await writeSamples(
                [
                    { key: "host.cpu_ratio", value: 0.1 * (m + 1) },
                    ...Array.from({ length: 7 }, (_, i) => ({
                        key: "container.cpu_ratio",
                        value: i / 10,
                        labels: { container: `svc-${i}` },
                    })),
                ],
                ts,
            );
        }
        const pat = await operatorToken(client);
        const res = await client.get(`${BASE}/timeseries?group=overview&range=1h`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const cpu = res.body().data.series.find((s: { key: string }) => s.key === "host.cpu_ratio");
        assert.lengthOf(cpu.points, 3);
        assert.equal(res.body().data.range, "1h");

        const containers = await client
            .get(`${BASE}/timeseries?group=containers&range=24h`)
            .header("Authorization", `Bearer ${pat}`);
        containers.assertStatus(200);
        containers.assertAgainstApiSpec();
        const labels = containers.body().data.series.map((s: { labels: { container: string } }) => s.labels.container);
        assert.sameMembers(labels, ["svc-6", "svc-5", "svc-4", "svc-3", "svc-2"]);
    });

    test("the sampler writes one batch per minute under its advisory lock", async ({ assert }) => {
        healthySources();
        const first = await runSamplerTick();
        assert.isTrue(first.sampled);
        assert.isAbove(first.rows, 10);
        const second = await runSamplerTick();
        assert.isFalse(second.sampled);

        const keys = (
            await db.connection("postgres_admin").rawQuery(`SELECT DISTINCT key FROM infra_samples ORDER BY key`)
        ).rows.map((r: { key: string }) => r.key);
        for (const key of [
            "host.cpu_ratio",
            "host.mem_used_bytes",
            "host.disk_used_bytes",
            "pg.connections",
            "redis.used_bytes",
            "queue.depth",
            "http.rate",
            "container.cpu_ratio",
            "container.mem_bytes",
            "storage.media_bytes",
            "sampler.tick_ms",
            "check.level",
        ]) {
            assert.include(keys, key);
        }
        /**
         * `pg.db_bytes` (`pg_database_size`) runs under the probe's 2s `statement_timeout` and is
         * skipped by design when Postgres is slow; on a loaded shared CI host it can legitimately
         * miss a tick, so it is not required here (the probe's own spec covers the happy path).
         */
        const depth = (
            await db
                .connection("postgres_admin")
                .rawQuery(`SELECT count(*)::int AS n FROM infra_samples WHERE key = 'queue.depth'`)
        ).rows[0].n;
        assert.equal(depth, 4);
    });

    test("a concurrent tick holding the lock makes the sampler skip", async ({ assert }) => {
        const trx = await db.connection("postgres_admin").transaction();
        try {
            await trx.rawQuery(`SELECT pg_advisory_xact_lock(463721)`);
            const tick = await runSamplerTick();
            assert.isFalse(tick.sampled);
        } finally {
            await trx.rollback();
        }
    });

    test("retention purge drops samples older than 7 days only", async ({ assert }) => {
        await writeSamples([{ key: "host.cpu_ratio", value: 0.5 }], new Date(Date.now() - 8 * 86_400_000));
        await writeSamples([{ key: "host.cpu_ratio", value: 0.6 }], new Date(Date.now() - 6 * 86_400_000));
        await writeSamples([{ key: "host.cpu_ratio", value: 0.7 }]);
        const deleted = await purgeSamples();
        assert.equal(deleted, 1);
        const left = (await db.connection("postgres_admin").rawQuery(`SELECT count(*)::int AS n FROM infra_samples`)).rows[0].n;
        assert.equal(left, 2);
    });

    test("worker heartbeats and cron runs surface on the queues tab", async ({ client, assert }) => {
        await writeSamples([{ key: "worker.heartbeat", value: 1, labels: { worker: "w-1", queues: "default,messages" } }]);
        await writeSamples([{ key: "cron.run", value: 1234, labels: { job: "cart-purge", ok: "1" } }]);
        const pat = await operatorToken(client);
        const res = await client.get(`${BASE}/queues`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.queues.workers[0].worker, "w-1");
        assert.equal(data.queues.workers[0].queues, "default,messages");
        assert.deepInclude(data.cron.items[0], { job: "cart-purge", ok: true, duration_ms: 1234 });
    });
});
