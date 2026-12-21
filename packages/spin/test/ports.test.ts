import { describe, expect, it } from "vitest";

import {
    allocatePorts,
    claimedPorts,
    hashToSlot,
    layoutFromBase,
    OVERFLOW_PORTS,
    OVERFLOW_ROLES,
    pickOverflowPort,
    PORT_BASE,
    PORTS_PER_SLOT,
    ROLES,
    TOTAL_SLOTS,
} from "../src/core/ports";

/**
 * The port layout is a frozen, append-only contract: existing `.claude/spin/<slug>.json` metas
 * must keep resolving to the same containers. These tests pin the offsets so an accidental
 * reorder during a refactor fails loudly instead of silently shifting every spin's ports.
 */
describe("ports layout", () => {
    it("keeps the whole block inside the 13xxx range", () => {
        expect(TOTAL_SLOTS * PORTS_PER_SLOT).toBeLessThan(1000);
        const lastBase = PORT_BASE + (TOTAL_SLOTS - 1) * PORTS_PER_SLOT;
        expect(lastBase + PORTS_PER_SLOT - 1).toBeLessThan(14000);
    });

    it("freezes the role → offset table (append-only)", () => {
        /** If this fails, a role was reordered/inserted — that breaks existing spins. */
        expect([...ROLES]).toEqual([
            "db",
            "pgadmin",
            "api",
            "admin",
            "web",
            "mailpitSmtp",
            "mailpitWeb",
            "redis",
            "redisinsight",
            "adminer",
            "caddyHttp",
            "caddyHttps",
            "meilisearch",
            "prometheus",
            "grafana",
            "loki",
            "tempo",
            "alertmanager",
            "glitchtip",
            "uptimeKuma",
            "spinAgent",
            "platform",
            "minio",
            "marketing",
        ]);
        expect(ROLES).toHaveLength(PORTS_PER_SLOT);
    });

    it("layoutFromBase assigns each role its frozen offset", () => {
        const base = 13044;
        const layout = layoutFromBase(base);
        ROLES.forEach((role, offset) => {
            expect(layout[role]).toBe(base + offset);
        });
        expect(layout.db).toBe(base);
        expect(layout.platform).toBe(base + 21);
        expect(layout.minio).toBe(base + 22);
        expect(layout.marketing).toBe(base + 23);
    });

    it("keeps the overflow-only roles out of every slot layout", () => {
        expect([...OVERFLOW_ROLES]).toEqual(["mcp", "gotenberg"]);
        const layout = layoutFromBase(13044) as Record<string, number | undefined>;
        for (const role of OVERFLOW_ROLES) {
            expect((ROLES as readonly string[]).includes(role)).toBe(false);
            expect(layout[role]).toBeUndefined();
        }
    });
});

describe("overflow ports", () => {
    it("lie outside every slot of both the stride-23 and the stride-24 layout", () => {
        const lastStride23 = PORT_BASE + 43 * 23 - 1;
        const lastStride24 = PORT_BASE + TOTAL_SLOTS * PORTS_PER_SLOT - 1;
        for (const port of OVERFLOW_PORTS) {
            expect(port).toBeGreaterThan(lastStride23);
            expect(port).toBeGreaterThan(lastStride24);
            expect(port).toBeLessThan(14000);
        }
    });

    it("hands out the first overflow port nobody claims and nothing listens on", async () => {
        const [first, second, third] = OVERFLOW_PORTS;
        const listening = new Set([second!]);
        const port = await pickOverflowPort(new Set([first!]), async (p) => listening.has(p));
        expect(port).toBe(third);
    });

    it("falls back to an unclaimed, silent 13xxx port once the overflow ports are gone", async () => {
        const claimed = new Set([...OVERFLOW_PORTS, PORT_BASE + 988]);
        const port = await pickOverflowPort(claimed, async () => false);
        expect(port).toBe(PORT_BASE + 987);
    });
});

describe("allocatePorts", () => {
    it("skips a slot whose ports another spin's meta claims, even when nothing listens on them", async () => {
        const first = await allocatePorts("claimed-probe-slug");
        const second = await allocatePorts("claimed-probe-slug", claimedPorts([{ ports: first }]));
        expect(second.db).not.toBe(first.db);
        const taken = new Set(Object.values(first));
        for (const value of Object.values(second)) expect(taken.has(value as number)).toBe(false);
    });
});

describe("hashToSlot", () => {
    it("is deterministic for a given key", () => {
        expect(hashToSlot("local")).toBe(hashToSlot("local"));
        expect(hashToSlot("my-feature")).toBe(hashToSlot("my-feature"));
    });

    it("stays within the slot range", () => {
        for (const key of ["local", "a-b", "feature-x", "zzz", "long-slug-name-here"]) {
            const slot = hashToSlot(key);
            expect(slot).toBeGreaterThanOrEqual(0);
            expect(slot).toBeLessThan(TOTAL_SLOTS);
        }
    });

    it("derives different bases for the nudge keys", () => {
        /** The allocator nudges with `<slug>#N`; those should generally land on other slots. */
        expect(hashToSlot("local")).not.toBe(hashToSlot("local#1"));
    });
});
