import { describe, expect, it } from "vitest";

import { backfillSchema, MetaSchema } from "../src/core/meta";
import { claimedPorts, layoutFromBase, OVERFLOW_PORTS, pickOverflowPort, PORT_BASE, ROLES } from "../src/core/ports";

/**
 * Forward-migration must let an older meta parse cleanly: fill newly-added port roles + missing
 * secrets from the slot base, while preserving every existing value (so ports/cookies stay
 * stable). These are pure tests over the migration function — no filesystem.
 */
describe("meta forward-migration", () => {
    const base = 13044;

    function legacyMeta(extra: Record<string, unknown> = {}) {
        return {
            slug: "legacy",
            branch: "spin/legacy",
            composeProject: "raayti-spin-legacy",
            worktreePath: "/repo/.claude/worktrees/legacy",
            ports: {
                db: base,
                pgadmin: base + 1,
                api: base + 2,
                admin: base + 3,
                web: base + 4,
                mailpitSmtp: base + 5,
                mailpitWeb: base + 6,
                redis: base + 7,
                redisinsight: base + 8,
                adminer: base + 9,
            },
            appKey: "preexisting-app-key-value-kept-stable-aaaa",
            createdAt: "2026-01-01T00:00:00.000Z",
            ...extra,
        };
    }

    it("backfills a newer port role (platform) from the slot base", () => {
        const migrated = MetaSchema.parse(backfillSchema(legacyMeta()));
        expect(migrated.ports.platform).toBe(base + 21);
        expect(migrated.ports.caddyHttp).toBe(base + 10);
        expect(migrated.ports.meilisearch).toBe(base + 12);
    });

    it("preserves existing port values verbatim", () => {
        const migrated = MetaSchema.parse(backfillSchema(legacyMeta()));
        expect(migrated.ports.db).toBe(base);
        expect(migrated.ports.api).toBe(base + 2);
        expect(migrated.ports.redis).toBe(base + 7);
    });

    it("keeps an existing appKey and generates missing secrets", () => {
        const migrated = MetaSchema.parse(backfillSchema(legacyMeta()));
        expect(migrated.appKey).toBe("preexisting-app-key-value-kept-stable-aaaa");
        expect(migrated.glitchtipSecretKey).toMatch(/^[0-9a-f]{96}$/);
        expect(migrated.meiliMasterKey).toMatch(/^[0-9a-f]{64}$/);
    });

    it("does NOT backfill ports for a legacy dev-ui meta (no redis port)", () => {
        const raw = legacyMeta();
        delete (raw.ports as Record<string, unknown>).redis;
        delete (raw.ports as Record<string, unknown>).redisinsight;
        delete (raw.ports as Record<string, unknown>).adminer;
        const migrated = MetaSchema.parse(backfillSchema(raw));
        /** Left to effectivePort's shared-container fallback rather than pointing at empty ports. */
        expect(migrated.ports.redis).toBeUndefined();
        expect(migrated.ports.platform).toBeUndefined();
    });

    /**
     * A meta written before profiles existed ran the whole estate, so it must migrate to `full` —
     * demoting it would strand its observability containers outside the compose file set.
     */
    it("migrates a pre-profile meta to the full profile", () => {
        expect(MetaSchema.parse(backfillSchema(legacyMeta())).profile).toBe("full");
    });

    it("honours the legacy observability opt-out as the lite profile", () => {
        const raw = { ...legacyMeta(), observability: false };
        expect(MetaSchema.parse(backfillSchema(raw)).profile).toBe("lite");
    });

    it("applies schema defaults for newer flags", () => {
        const migrated = MetaSchema.parse(backfillSchema(legacyMeta()));
        expect(migrated.tls).toBe(true);
        expect(migrated.seeded).toBe(false);
    });
});

/**
 * The stride grew 23 → 24 with the `marketing` role. A meta allocated under stride 23 stores all 23
 * of its ports; none may move, and its `base + 23` (the next stride-23 slot's `db`) must never become
 * its marketing port.
 */
describe("a stride-23 meta after the marketing role", () => {
    const slot = 5;
    const base = PORT_BASE + slot * 23;
    const nextSlotDb = PORT_BASE + (slot + 1) * 23;
    const stride23Ports = Object.fromEntries(
        ROLES.filter((role) => role !== "marketing").map((role, offset) => [role, base + offset]),
    );

    function stride23Meta() {
        return {
            slug: "old-stride",
            branch: "spin/old-stride",
            composeProject: "raayti-spin-old-stride",
            worktreePath: "/repo/.claude/worktrees/old-stride",
            ports: { ...stride23Ports },
            appKey: "preexisting-app-key-value-kept-stable-aaaa",
            profile: "lite",
            createdAt: "2026-01-01T00:00:00.000Z",
        };
    }

    it("keeps every one of its 23 ports", () => {
        const migrated = MetaSchema.parse(backfillSchema(stride23Meta()));
        for (const [role, port] of Object.entries(stride23Ports)) {
            expect(migrated.ports[role as keyof typeof migrated.ports]).toBe(port);
        }
        expect(Object.keys(migrated.ports)).toHaveLength(23);
    });

    it("is not given base + 23, which is the next stride-23 slot's db", () => {
        expect(layoutFromBase(base).marketing).toBe(nextSlotDb);
        const migrated = MetaSchema.parse(backfillSchema(stride23Meta()));
        expect(migrated.ports.marketing).toBeUndefined();
    });

    it("gets its marketing port from the overflow range when it first opts in", async () => {
        const migrated = MetaSchema.parse(backfillSchema(stride23Meta()));
        const neighbour = { ports: layoutFromBase(nextSlotDb) };
        const port = await pickOverflowPort(claimedPorts([migrated, neighbour]), async () => false);
        expect(port).toBe(OVERFLOW_PORTS[0]);
        expect(port).not.toBe(nextSlotDb);
        expect(Object.values(stride23Ports)).not.toContain(port);
    });

    it("never fills marketing on a meta that has every other role either", () => {
        const raw = stride23Meta();
        delete (raw.ports as Record<string, unknown>).minio;
        const migrated = MetaSchema.parse(backfillSchema(raw));
        expect(migrated.ports.minio).toBe(base + 22);
        expect(migrated.ports.marketing).toBeUndefined();
    });
});
