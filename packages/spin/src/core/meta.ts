import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

import type { SpinProfile } from "./catalog";
import { pdfComposeFile } from "./compose-assembly";
import { MAIN_REPO_ROOT, metaPath, STATE_DIR, WORKTREES_DIR } from "./paths";
import {
    allocatePorts,
    claimedPorts,
    layoutFromBase,
    NO_BACKFILL_ROLES,
    type OVERFLOW_ROLES,
    pickOverflowPort,
    type SpinPorts,
} from "./ports";
import { backfillSecrets, generateSecrets } from "./secrets";
import { composeProjectName, LOCAL_SLUG } from "./slug";

/**
 * The spin meta file (`.claude/spin/<slug>.json`) is the source of truth for ports, secrets,
 * the PR number, and the seeded flag across re-runs. The schema is **flat** — secrets sit at
 * the top level (`appKey`, `glitchtipSecretKey`, `meiliMasterKey`) exactly as the legacy
 * `scripts/spin` wrote them, so existing metas parse with zero migration. zod + forward
 * migration ({@link backfillSchema}) only ever *fills holes* (a newly-added port role, a
 * missing secret); it never reallocates ports or rewrites existing values.
 */

const PortsSchema = z
    .object({
        db: z.number(),
        pgadmin: z.number(),
        api: z.number(),
        admin: z.number(),
        web: z.number(),
        mailpitSmtp: z.number().optional(),
        mailpitWeb: z.number().optional(),
        redis: z.number().optional(),
        redisinsight: z.number().optional(),
        adminer: z.number().optional(),
        caddyHttp: z.number().optional(),
        caddyHttps: z.number().optional(),
        meilisearch: z.number().optional(),
        prometheus: z.number().optional(),
        grafana: z.number().optional(),
        loki: z.number().optional(),
        tempo: z.number().optional(),
        alertmanager: z.number().optional(),
        glitchtip: z.number().optional(),
        uptimeKuma: z.number().optional(),
        spinAgent: z.number().optional(),
        platform: z.number().optional(),
        minio: z.number().optional(),
        marketing: z.number().optional(),
        mcp: z.number().optional(),
        gotenberg: z.number().optional(),
    })
    .passthrough();

export const MetaSchema = z.object({
    slug: z.string(),
    branch: z.string(),
    composeProject: z.string(),
    worktreePath: z.string(),
    ports: PortsSchema,
    /** Adonis APP_KEY — signs cookies. Optional only to tolerate a meta read before first start. */
    appKey: z.string().optional(),
    /** Django SECRET_KEY for the per-spin GlitchTip. */
    glitchtipSecretKey: z.string().optional(),
    /** Meilisearch master key for the per-spin instance. */
    meiliMasterKey: z.string().optional(),
    /** DSN read back after auto-provisioning GlitchTip's first org/project (best-effort). */
    glitchtipDsn: z.string().optional(),
    /** Whether the database has been seeded (gates re-seed; cleared by `--purge`). */
    seeded: z.boolean().default(false),
    /**
     * How much of the stack this spin runs — see {@link SpinProfile}. New spins default to `lite`;
     * persisted so teardown/status/compose all agree on which containers belong to the spin.
     */
    profile: z.enum(["lite", "full"]).default("lite"),
    /**
     * Whether the spin runs the PDF service (every spin whose checkout has it). Persisted, unlike the opt-in host apps,
     * because it is a container: teardown must keep naming its compose file or it would be left behind.
     */
    withPdf: z.boolean().optional(),
    /** `--no-tls` clears this. */
    tls: z.boolean().default(true),
    /**
     * Per-spin overrides for the `next dev` memory guard (see `core/memory-guard.ts`). Absent =
     * defaults; env (`SPIN_MEMORY_GUARD*`) wins over these.
     */
    memoryGuard: z
        .object({
            enabled: z.boolean().optional(),
            maxRssMb: z.number().positive().optional(),
            idleSeconds: z.number().positive().optional(),
        })
        .optional(),
    createdAt: z.string(),
    updatedAt: z.string().optional(),
});

export type SpinMeta = z.infer<typeof MetaSchema>;

export interface InitMetaOptions {
    profile?: SpinProfile;
    tls?: boolean;
}

/**
 * Forward-migrate ports: fill any missing role from the slot base (`ports.db`). Skipped for
 * legacy dev-ui metas (no `redis` port) — those resolve missing roles through
 * {@link import("./ports").effectivePort}'s shared-container fallback, so backfilling them
 * would point at host ports with no container behind them. Existing values are preserved
 * verbatim; only holes are filled (e.g. a meta created before the `platform` role).
 *
 * {@link NO_BACKFILL_ROLES} are never filled here: on a meta allocated with a narrower stride
 * their offset is the neighbouring slot's `db`. They stay absent until {@link ensureMarketingPort}
 * picks a free port for them.
 */
function backfillPorts(raw: Record<string, unknown>): Record<string, unknown> {
    const ports = (raw.ports ?? {}) as Partial<SpinPorts>;
    if (typeof ports.db !== "number") return raw;
    if (typeof ports.redis !== "number") return raw;
    const full = layoutFromBase(ports.db) as Record<string, number>;
    for (const role of NO_BACKFILL_ROLES) delete full[role];
    const merged: Record<string, number> = { ...full };
    for (const [key, value] of Object.entries(ports as Record<string, unknown>)) {
        if (typeof value === "number") merged[key] = value;
    }
    return { ...raw, ports: merged };
}

/** Forward-migrate the whole record: ports + the flat secret triplet. Exported for tests. */
export function backfillSchema(raw: Record<string, unknown>): Record<string, unknown> {
    const out = backfillProfile(backfillPorts(raw));
    const secrets = backfillSecrets({
        appKey: out.appKey as string | undefined,
        glitchtipSecretKey: out.glitchtipSecretKey as string | undefined,
        meiliMasterKey: out.meiliMasterKey as string | undefined,
    });
    return { ...out, ...secrets };
}

/**
 * Forward-migrate the profile. Metas written before profiles existed always ran the whole estate,
 * so they map to `full` — a silent demotion to `lite` on the next `spin` would strand their
 * observability containers outside the compose file set and leak them. The `observability: false`
 * escape hatch those metas carried is the one case that maps to `lite`.
 */
function backfillProfile(raw: Record<string, unknown>): Record<string, unknown> {
    if (raw.profile === "lite" || raw.profile === "full") return raw;
    return { ...raw, profile: raw.observability === false ? "lite" : "full" };
}

function migrationChanged(raw: Record<string, unknown>, meta: SpinMeta): boolean {
    const rawPorts = JSON.stringify((raw.ports ?? {}) as object);
    const metaPorts = JSON.stringify(meta.ports);
    if (rawPorts !== metaPorts) return true;
    return (
        raw.appKey !== meta.appKey ||
        raw.glitchtipSecretKey !== meta.glitchtipSecretKey ||
        raw.meiliMasterKey !== meta.meiliMasterKey ||
        raw.profile !== meta.profile
    );
}

export async function loadMeta(slug: string): Promise<SpinMeta | null> {
    const path = metaPath(slug);
    if (!existsSync(path)) return null;
    const raw = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
    const meta = MetaSchema.parse(backfillSchema(raw));
    /** Persist if migration filled anything, so non-init readers see the clean shape too. */
    if (migrationChanged(raw, meta)) await writeMeta(meta);
    return meta;
}

export async function loadMetaOrFail(slug: string): Promise<SpinMeta> {
    const meta = await loadMeta(slug);
    if (!meta) {
        throw new Error(`no spin sandbox "${slug}" — create one with \`pnpm spin ${slug}\``);
    }
    return meta;
}

/** Like {@link loadMetaOrFail} but with the legacy error phrasing some callers expect. */
export async function readMetaOrFail(slug: string): Promise<SpinMeta> {
    const meta = await loadMeta(slug);
    if (!meta) {
        throw new Error(`no spin metadata for "${slug}" (looked at ${metaPath(slug)})`);
    }
    return meta;
}

function currentGitBranch(): string {
    const result = spawnSync("git", ["branch", "--show-current"], {
        cwd: MAIN_REPO_ROOT,
        encoding: "utf8",
    });
    return result.stdout.trim() || "(detached)";
}

/**
 * Load the meta for a worktree spin, or allocate fresh state on first run. Re-runs only update
 * persisted flags (profile/tls); ports and secrets stay stable.
 */
export async function loadOrInitMeta(slug: string, opts: InitMetaOptions = {}): Promise<SpinMeta> {
    const existing = await loadMeta(slug);
    if (existing) return applyFlags(existing, opts);

    const ports = await allocatePorts(slug, await otherSpinsPorts(slug));
    const now = new Date().toISOString();
    const fresh: SpinMeta = {
        slug,
        branch: `spin/${slug}`,
        composeProject: composeProjectName(slug),
        worktreePath: join(WORKTREES_DIR, slug),
        ports,
        ...generateSecrets(),
        seeded: false,
        profile: opts.profile ?? "lite",
        tls: opts.tls ?? true,
        createdAt: now,
        updatedAt: now,
    };
    await writeMeta(fresh);
    return fresh;
}

/**
 * Load (or allocate) the in-place `local` spin meta, attaching the current checkout. The branch
 * label and worktree path are refreshed each run so the handoff card reflects what's checked out.
 */
export async function loadOrInitLocalMeta(opts: InitMetaOptions = {}): Promise<SpinMeta> {
    const existing = await loadMeta(LOCAL_SLUG);
    if (existing) {
        existing.branch = currentGitBranch();
        existing.worktreePath = MAIN_REPO_ROOT;
        const withFlags = applyFlags(existing, opts);
        await writeMeta(withFlags);
        return withFlags;
    }

    const ports = await allocatePorts(LOCAL_SLUG, await otherSpinsPorts(LOCAL_SLUG));
    const now = new Date().toISOString();
    const fresh: SpinMeta = {
        slug: LOCAL_SLUG,
        branch: currentGitBranch(),
        composeProject: composeProjectName(LOCAL_SLUG),
        worktreePath: MAIN_REPO_ROOT,
        ports,
        ...generateSecrets(),
        seeded: false,
        profile: opts.profile ?? "lite",
        tls: opts.tls ?? true,
        createdAt: now,
        updatedAt: now,
    };
    await writeMeta(fresh);
    return fresh;
}

/** Every port the other spins' metas store, running or not. */
async function otherSpinsPorts(slug: string): Promise<Set<number>> {
    return claimedPorts((await listMeta()).filter((meta) => meta.slug !== slug));
}

/**
 * The opt-in marketing site's port (`--with-marketing`). A meta allocated since the role existed
 * has it from its layout (`base + 23`). An older meta never takes `base + 23` (the next stride-23
 * slot's `db`): it gets the first free overflow port no other spin claims, persisted so the site
 * keeps the same URL afterwards. Every other port of the meta is left exactly as it was.
 */
export async function ensureMarketingPort(meta: SpinMeta): Promise<number> {
    if (typeof meta.ports.marketing === "number") return meta.ports.marketing;
    return assignOverflowPort(meta, "marketing");
}

/**
 * The opt-in MCP server's port (`--with-mcp`). The role has no slot offset (see `OVERFLOW_ROLES`), so
 * every meta gets it from the overflow range the first time it opts in, persisted so the MCP URL stays
 * the same afterwards.
 */
export async function ensureMcpPort(meta: SpinMeta): Promise<number> {
    if (typeof meta.ports.mcp === "number") return meta.ports.mcp;
    return assignOverflowPort(meta, "mcp");
}

/**
 * Puts the PDF service in the spin for good: gives it a port the first time, and stores both. Every
 * spin runs it (invoice PDFs are business logic, not tooling). A checkout that lacks the service's
 * compose file (a branch from before it) runs without it and answers `false`: remembering a file that
 * is not there would break every later command, `stop` included.
 */
export async function enablePdf(meta: SpinMeta): Promise<boolean> {
    if (existsSync(meta.worktreePath) && !existsSync(pdfComposeFile(meta))) return false;
    meta.withPdf = true;
    if (typeof meta.ports.gotenberg === "number") await writeMeta(meta);
    else await assignOverflowPort(meta, "gotenberg");
    return true;
}

/** A free overflow port no spin claims, stored on `meta.ports[role]` and persisted. */
async function assignOverflowPort(meta: SpinMeta, role: "marketing" | (typeof OVERFLOW_ROLES)[number]): Promise<number> {
    const claimed = claimedPorts([...(await listMeta()).filter((other) => other.slug !== meta.slug), meta]);
    const port = await pickOverflowPort(claimed);
    meta.ports[role] = port;
    await writeMeta(meta);
    return port;
}

function applyFlags(meta: SpinMeta, opts: InitMetaOptions): SpinMeta {
    return {
        ...meta,
        profile: opts.profile ?? meta.profile,
        tls: opts.tls ?? meta.tls,
    };
}

export async function writeMeta(meta: SpinMeta): Promise<void> {
    await mkdir(STATE_DIR, { recursive: true });
    meta.updatedAt = new Date().toISOString();
    const path = metaPath(meta.slug);
    await writeFile(path, JSON.stringify(meta, null, 2));
    /** Meta carries plaintext secrets — restrict to the owning user. Best-effort on non-POSIX. */
    await chmod(path, 0o600).catch(() => {});
}

/** Enumerate every spin (one row per `<slug>.json` under the state dir). Best-effort. */
export async function listMeta(): Promise<SpinMeta[]> {
    if (!existsSync(STATE_DIR)) return [];
    const entries = await readdir(STATE_DIR, { withFileTypes: true });
    const out: SpinMeta[] = [];
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".json") || entry.name.endsWith(".run.json")) continue;
        try {
            const raw = JSON.parse(await readFile(join(STATE_DIR, entry.name), "utf8")) as Record<string, unknown>;
            out.push(MetaSchema.parse(backfillSchema(raw)));
        } catch {
            /* Skip malformed entries — listing is best-effort. */
        }
    }
    return out.sort((a, b) => a.slug.localeCompare(b.slug));
}
