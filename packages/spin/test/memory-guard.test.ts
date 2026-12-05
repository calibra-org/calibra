import { describe, expect, it } from "vitest";

import {
    DEFAULT_MEMORY_GUARD,
    decideGuardAction,
    GUARDED_SERVICES,
    groupRssMbFromPs,
    type GuardSample,
    resolveMemoryGuardConfig,
} from "../src/core/memory-guard";
import { MetaSchema } from "../src/core/meta";

const config = { ...DEFAULT_MEMORY_GUARD, maxRssMb: 6000, idleSeconds: 120, cooldownSeconds: 600 };
const NOW = 10_000_000;

function sample(overrides: Partial<GuardSample>): GuardSample {
    return { rssMb: 7000, lastActivityAt: NOW - 300_000, startedAt: NOW - 3_600_000, now: NOW, ...overrides };
}

describe("decideGuardAction", () => {
    it("restarts a server over the threshold that has been idle and up past the cooldown", () => {
        expect(decideGuardAction(config, sample({}))).toBe("restart");
    });

    it.each([
        ["at the threshold", { rssMb: 6000 }, "ok"],
        ["under the threshold, even when idle for hours", { rssMb: 1200, lastActivityAt: 0 }, "ok"],
        ["busy: logged 119s ago", { lastActivityAt: NOW - 119_000 }, "busy"],
        ["idle exactly the idle window", { lastActivityAt: NOW - 120_000 }, "restart"],
        ["started 599s ago", { startedAt: NOW - 599_000 }, "cooldown"],
        ["started exactly the cooldown ago", { startedAt: NOW - 600_000 }, "restart"],
    ] as const)("%s → %s", (_label, overrides, expected) => {
        expect(decideGuardAction(config, sample(overrides))).toBe(expected);
    });

    it("prefers cooldown over busy, so a freshly restarted server is never restarted again", () => {
        expect(decideGuardAction(config, sample({ startedAt: NOW - 1000, lastActivityAt: NOW }))).toBe("cooldown");
    });
});

describe("groupRssMbFromPs", () => {
    it("sums only the rows of the given process group, in MB", () => {
        const ps = ["  100  1048576", "  100  2097152", "  200  9999999", "", "  100  garbage", "1000 1024"].join("\n");
        expect(groupRssMbFromPs(ps, 100)).toBe(3072);
        expect(groupRssMbFromPs(ps, 1000)).toBe(1);
        expect(groupRssMbFromPs(ps, 42)).toBe(0);
    });
});

describe("resolveMemoryGuardConfig", () => {
    it("defaults to on at 6 GB, idle 2 min", () => {
        expect(resolveMemoryGuardConfig(undefined, {})).toEqual(DEFAULT_MEMORY_GUARD);
        expect(DEFAULT_MEMORY_GUARD).toMatchObject({ enabled: true, maxRssMb: 6144, idleSeconds: 120 });
    });

    it("applies meta overrides", () => {
        expect(resolveMemoryGuardConfig({ maxRssMb: 4096, idleSeconds: 30 }, {})).toMatchObject({
            enabled: true,
            maxRssMb: 4096,
            idleSeconds: 30,
        });
        expect(resolveMemoryGuardConfig({ enabled: false }, {}).enabled).toBe(false);
    });

    it("lets env win over the meta", () => {
        const resolved = resolveMemoryGuardConfig(
            { enabled: false, maxRssMb: 4096 },
            { SPIN_MEMORY_GUARD: "on", SPIN_MEMORY_GUARD_MAX_RSS_MB: "8192", SPIN_MEMORY_GUARD_IDLE_SECONDS: "45" },
        );
        expect(resolved).toMatchObject({ enabled: true, maxRssMb: 8192, idleSeconds: 45 });
    });

    it.each(["off", "OFF", "0", "false", "no"])("SPIN_MEMORY_GUARD=%s disables it", (value) => {
        expect(resolveMemoryGuardConfig(undefined, { SPIN_MEMORY_GUARD: value }).enabled).toBe(false);
    });

    it("ignores non-positive or non-numeric values", () => {
        const resolved = resolveMemoryGuardConfig(
            { maxRssMb: -1 },
            { SPIN_MEMORY_GUARD_MAX_RSS_MB: "lots", SPIN_MEMORY_GUARD_IDLE_SECONDS: "0", SPIN_MEMORY_GUARD: "" },
        );
        expect(resolved).toEqual(DEFAULT_MEMORY_GUARD);
    });
});

describe("guarded services", () => {
    it("are exactly the Next dev servers", () => {
        expect([...GUARDED_SERVICES]).toEqual(["admin", "web", "platform", "marketing"]);
    });
});

describe("meta memoryGuard field", () => {
    const base = {
        slug: "x",
        branch: "b",
        composeProject: "p",
        worktreePath: "/w",
        ports: { db: 1, pgadmin: 2, api: 3, admin: 4, web: 5 },
        createdAt: "2026-01-01T00:00:00.000Z",
    };

    it("is optional, so existing metas parse unchanged", () => {
        expect(MetaSchema.parse(base).memoryGuard).toBeUndefined();
    });

    it("accepts overrides and rejects a non-positive threshold", () => {
        expect(MetaSchema.parse({ ...base, memoryGuard: { maxRssMb: 4096 } }).memoryGuard).toEqual({ maxRssMb: 4096 });
        expect(() => MetaSchema.parse({ ...base, memoryGuard: { maxRssMb: 0 } })).toThrow();
    });
});
