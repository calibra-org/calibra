import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { runUpgrade } from "../src/commands/upgrade";
import { servicesForSpin } from "../src/core/catalog";
import { composeUp } from "../src/core/compose";
import { composeEnv, composeFiles } from "../src/core/compose-assembly";
import { renderApiEnv, renderCaddyfile } from "../src/core/env-render";
import { enablePdf, type SpinMeta } from "../src/core/meta";
import { layoutFromBase, OVERFLOW_PORTS } from "../src/core/ports";

const state = vi.hoisted(() => {
    const { mkdtempSync } = process.getBuiltinModule("node:fs");
    const { tmpdir } = process.getBuiltinModule("node:os");
    const { join: joinPath } = process.getBuiltinModule("node:path");
    const dir = mkdtempSync(joinPath(tmpdir(), "spin-pdf-"));
    return { dir, metaPath: (slug: string) => joinPath(dir, `${slug}.json`) };
});

vi.mock("../src/core/paths", async (original) => ({
    ...(await original<typeof import("../src/core/paths")>()),
    STATE_DIR: state.dir,
    metaPath: state.metaPath,
}));
vi.mock("../src/core/compose", async (original) => ({
    ...(await original<typeof import("../src/core/compose")>()),
    composeUp: vi.fn(async () => undefined),
}));
vi.mock("../src/core/probes", async (original) => ({
    ...(await original<typeof import("../src/core/probes")>()),
    waitForHttp: vi.fn(async () => undefined),
}));

const PDF_COMPOSE = "docker/pdf/docker-compose.gotenberg.yml";

function meta(overrides: Partial<SpinMeta> = {}): SpinMeta {
    return {
        slug: "demo",
        branch: "spin/demo",
        composeProject: "raayti-spin-demo",
        worktreePath: "/repo/.claude/worktrees/demo",
        ports: layoutFromBase(13044),
        appKey: "a".repeat(64),
        glitchtipSecretKey: "b".repeat(96),
        meiliMasterKey: "c".repeat(64),
        seeded: false,
        profile: "lite",
        tls: true,
        createdAt: "2026-01-01T00:00:00.000Z",
        ...overrides,
    };
}

function withPdf(overrides: Partial<SpinMeta> = {}): SpinMeta {
    return meta({ withPdf: true, ports: { ...layoutFromBase(13044), gotenberg: 13991 }, ...overrides });
}

function serviceIds(of: SpinMeta): string[] {
    return servicesForSpin(of).map((service) => service.id);
}

afterAll(() => rm(state.dir, { recursive: true, force: true }));

describe("the opt-in PDF service", () => {
    it.each(["lite", "full"] as const)("is absent from a %s spin that never asked for it", (profile) => {
        const plain = meta({ profile });
        expect(serviceIds(plain)).not.toContain("gotenberg");
        expect(composeFiles(plain).some((file) => file.endsWith(PDF_COMPOSE))).toBe(false);
        expect(renderApiEnv(plain)).not.toContain("GOTENBERG_URL");
    });

    it.each(["lite", "full"] as const)("runs on a %s spin that asked for it, and the api is told where", (profile) => {
        const opted = withPdf({ profile });
        expect(serviceIds(opted)).toContain("gotenberg");
        expect(composeFiles(opted)).toContain(join(opted.worktreePath, PDF_COMPOSE));
        expect(composeEnv(opted).GOTENBERG_PORT).toBe("13991");
        expect(renderApiEnv(opted)).toContain("GOTENBERG_URL=http://127.0.0.1:13991\n");
    });

    it("never gets a Caddy route: only the api talks to it", () => {
        expect(renderCaddyfile(withPdf())).not.toContain("gotenberg");
    });
});

describe("spin upgrade --with-pdf", () => {
    let worktreePath: string;

    beforeEach(async () => {
        vi.mocked(composeUp).mockClear();
        worktreePath = await mkdtemp(join(state.dir, "worktree-"));
        await mkdir(join(worktreePath, "apps/api"), { recursive: true });
    });

    async function store(value: SpinMeta): Promise<void> {
        await writeFile(state.metaPath(value.slug), JSON.stringify(value));
    }

    async function stored(): Promise<SpinMeta> {
        return JSON.parse(await readFile(state.metaPath("demo"), "utf8"));
    }

    async function addComposeFile(): Promise<void> {
        await mkdir(join(worktreePath, "docker/pdf"), { recursive: true });
        await writeFile(join(worktreePath, PDF_COMPOSE), "services: {}\n");
    }

    it("starts only that container, keeps the profile and remembers the choice", async () => {
        await addComposeFile();
        await store(meta({ worktreePath }));

        await runUpgrade("demo", { withPdf: true });

        const after = await stored();
        expect(after).toMatchObject({ withPdf: true, profile: "lite" });
        expect(OVERFLOW_PORTS).toContain(after.ports.gotenberg);
        expect(composeUp).toHaveBeenCalledOnce();
        const [options, services] = vi.mocked(composeUp).mock.calls[0]!;
        expect(services).toEqual(["gotenberg"]);
        expect(options.files).toContain(join(worktreePath, PDF_COMPOSE));
        expect(await readFile(join(worktreePath, "apps/api/.env"), "utf8")).toContain(
            `GOTENBERG_URL=http://127.0.0.1:${after.ports.gotenberg}\n`,
        );
    });

    it("keeps the port when it runs again", async () => {
        await addComposeFile();
        await store(withPdf({ worktreePath }));
        await runUpgrade("demo", { withPdf: true });
        expect((await stored()).ports.gotenberg).toBe(13991);
    });

    it("changes nothing on a checkout that predates the PDF service", async () => {
        await store(meta({ worktreePath }));
        await expect(runUpgrade("demo", { withPdf: true })).rejects.toThrow(PDF_COMPOSE);
        expect((await stored()).withPdf).toBeUndefined();
        expect(composeUp).not.toHaveBeenCalled();
    });
});

describe("every start runs the PDF service", () => {
    it("turns it on and keeps the port on later starts", async () => {
        const worktreePath = await mkdtemp(join(state.dir, "start-"));
        await mkdir(join(worktreePath, "docker/pdf"), { recursive: true });
        await writeFile(join(worktreePath, PDF_COMPOSE), "services: {}\n");
        const spin = meta({ slug: "fresh", worktreePath });

        expect(await enablePdf(spin)).toBe(true);
        const port = spin.ports.gotenberg;
        expect(OVERFLOW_PORTS).toContain(port);
        expect(serviceIds(spin)).toContain("gotenberg");
        expect(await enablePdf(spin)).toBe(true);
        expect(spin.ports.gotenberg).toBe(port);
    });

    it("starts without it on a checkout that predates the service", async () => {
        const worktreePath = await mkdtemp(join(state.dir, "old-"));
        const spin = meta({ slug: "old", worktreePath });
        expect(await enablePdf(spin)).toBe(false);
        expect(spin.withPdf).toBeUndefined();
        expect(serviceIds(spin)).not.toContain("gotenberg");
    });
});
