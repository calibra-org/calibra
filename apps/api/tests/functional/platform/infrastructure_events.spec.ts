import db from "@adonisjs/lucid/services/db";
import { test } from "@japa/runner";

import { resetHealthEvents, transitions } from "#services/infrastructure/health_events";
import type { InfraCheck } from "#services/infrastructure/infrastructure_service";
import { clearMemo } from "#services/infrastructure/memo";
import { writeSamples } from "#services/infrastructure/samples";
import { operatorToken } from "#tests/helpers/platform";

const EVENTS = "/api/v1/platform/infrastructure/events";

const check = (key: InfraCheck["key"], level: InfraCheck["level"], value: number | null = null, label: string | null = null) => ({
    key,
    level,
    value,
    label,
});

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/** One stored transition row, as the sampler writes it. */
function transition(id: string, rank: number, from: string, value: number, at: Date) {
    return writeSamples(
        [
            {
                key: "check.level",
                value: rank,
                labels: { id, check: id.split(":")[0], label: id.split(":")[1] ?? "", from, value: String(value) },
            },
        ],
        at,
    );
}

test.group("Platform infrastructure: incident timeline", (group) => {
    group.each.setup(async () => {
        await db.connection("postgres_admin").rawQuery("TRUNCATE infra_samples");
        resetHealthEvents();
        clearMemo();
        return () => {
            resetHealthEvents();
            clearMemo();
        };
    });

    test("requires a platform token", async ({ client }) => {
        (await client.get(EVENTS)).assertStatus(401);
    });

    test("only level changes are recorded, and a restart doesn't re-announce an open one", async ({ assert }) => {
        assert.lengthOf(
            await transitions([check("cpu", "ok", 0.2), check("memory", "unknown")]),
            0,
            "a quiet start writes nothing",
        );

        const opened = await transitions([check("cpu", "warning", 0.9)]);
        assert.lengthOf(opened, 1);
        assert.deepInclude(opened[0], { key: "check.level", value: 2 });
        assert.deepInclude(opened[0].labels!, { id: "cpu", from: "ok", value: "0.9" });
        await writeSamples(opened);

        assert.lengthOf(await transitions([check("cpu", "warning", 0.91)]), 0, "same level → nothing");
        assert.lengthOf(await transitions([check("cpu", "unknown")]), 0, "an unreachable source is not a recovery");

        resetHealthEvents();
        assert.lengthOf(await transitions([check("cpu", "warning", 0.92)]), 0, "re-seeded from the table after a restart");
        const closed = await transitions([check("cpu", "ok", 0.3)]);
        assert.deepInclude(closed[0].labels!, { from: "warning" });

        const disks = await transitions([check("disk", "critical", 0.95, "root"), check("disk", "ok", 0.1, "backup")]);
        assert.deepEqual(
            disks.map((r) => r.labels!.id),
            ["disk:root"],
        );
    });

    test("transitions fold into incidents with steps, peak and duration", async ({ client, assert }) => {
        await transition("cpu", 2, "ok", 0.86, minutesAgo(50));
        await transition("cpu", 3, "warning", 0.97, minutesAgo(45));
        await transition("cpu", 2, "critical", 0.88, minutesAgo(40));
        await transition("cpu", 1, "warning", 0.4, minutesAgo(30));
        await transition("disk:root", 3, "ok", 0.95, minutesAgo(20));
        /** Opened before the 1h window and never resolved: still shown. */
        await transition("worker", 3, "ok", 900, minutesAgo(180));

        const pat = await operatorToken(client);
        const res = await client.get(`${EVENTS}?range=1h`).header("Authorization", `Bearer ${pat}`);
        res.assertStatus(200);
        res.assertAgainstApiSpec();
        const data = res.body().data;
        assert.equal(data.open, 2);
        assert.deepEqual(
            data.incidents.map((i: { id: string }) => i.id),
            ["disk:root", "cpu", "worker"],
        );
        const cpu = data.incidents.find((i: { id: string }) => i.id === "cpu");
        assert.equal(cpu.peak, "critical");
        assert.equal(cpu.peak_value, 0.97);
        assert.lengthOf(cpu.steps, 4);
        assert.closeTo(cpu.duration_seconds, 20 * 60, 5);
        const disk = data.incidents.find((i: { id: string }) => i.id === "disk:root");
        assert.equal(disk.label, "root");
        assert.isNull(disk.resolved_at);

        const bad = await client.get(`${EVENTS}?range=1y`).header("Authorization", `Bearer ${pat}`);
        bad.assertStatus(422);
    });
});
