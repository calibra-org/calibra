import { execFileSync } from "node:child_process";
import { accessSync, constants, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Access, Role } from "./dsl.ts";

/** The repository root of this checkout (a worktree's own root). */
export const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

/** Where `mcp:eval:seed` writes the tokens by default: `<repo>/.spin/mcp-eval-tokens.json`. */
export const DEFAULT_TOKENS_PATH = join(REPO_ROOT, ".spin", "mcp-eval-tokens.json");

export const READ_SHOP = "eval-read";
export const writeShop = (n: number): string => `eval-write-${n}`;

interface TokensFile {
    version: 1;
    shops: Record<string, { kind: "read" | "write"; tenant_id: number; tokens: Record<string, string> }>;
}

/** The tokens file the seed wrote (raw tokens; never printed). */
export function readTokens(path: string): TokensFile {
    let parsed: TokensFile;
    try {
        parsed = JSON.parse(readFileSync(path, "utf8")) as TokensFile;
    } catch {
        throw new Error(`No eval tokens at ${path}. Run the seed first (node ace mcp:eval:seed) or drop --no-reseed.`);
    }
    if (parsed.version !== 1 || typeof parsed.shops !== "object") throw new Error(`${path} is not an eval tokens file`);
    return parsed;
}

/** One shop's token for a role and access level. */
export function tokenFor(file: TokensFile, slug: string, role: Role, access: Access): string {
    const token = file.shops[slug]?.tokens[`${role}:${access}`];
    if (!token) throw new Error(`No ${role}:${access} token for ${slug} in the tokens file; re-seed.`);
    return token;
}

/**
 * The MCP endpoint: `--url`, else `MCP_EVAL_URL`, else the spin's mcp URL (`pnpm -s spin url <slug>
 * mcp`, the spin's `--with-mcp` service).
 */
export function resolveUrl(opts: { url?: string; spin?: string }): string {
    const explicit = opts.url ?? process.env.MCP_EVAL_URL;
    if (explicit) return explicit;
    const slug = opts.spin ?? "local";
    try {
        const out = execFileSync("pnpm", ["-s", "spin", "url", slug, "mcp"], {
            cwd: REPO_ROOT,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
        });
        const url = out.trim().split("\n").at(-1)?.trim();
        if (url?.startsWith("http")) return url.endsWith("/mcp") ? url : `${url.replace(/\/$/, "")}/mcp`;
    } catch {
        /** Falls through to the error below. */
    }
    throw new Error(`Could not resolve the MCP URL of spin "${slug}". Start it with --with-mcp, or pass --url.`);
}

/** The main checkout's root (a linked worktree shares its `.git`). */
function mainRepoRoot(): string | null {
    try {
        const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
            cwd: REPO_ROOT,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        return dirname(common);
    } catch {
        return null;
    }
}

function readable(path: string): boolean {
    try {
        accessSync(path, constants.R_OK);
        return true;
    } catch {
        return false;
    }
}

/**
 * A readable copy of the spin's Caddy root CA for `NODE_EXTRA_CA_CERTS`: `--ca`, else the shared CA
 * dir (often root-only), else the copy spin keeps in the main checkout, else the system store's copy.
 */
export function findSpinCa(explicit?: string): string | null {
    const main = mainRepoRoot();
    const candidates = [
        explicit,
        join(homedir(), ".raayti", "caddy-ca", "root.crt"),
        main ? join(main, ".claude", "spin", "caddy-root.crt") : undefined,
        join(REPO_ROOT, ".claude", "spin", "caddy-root.crt"),
        "/usr/local/share/ca-certificates/raayti-root.crt",
    ].filter((path): path is string => typeof path === "string");
    return candidates.find(readable) ?? null;
}

/** Whether the URL is a spin hostname behind Caddy's internal CA. */
export function needsSpinCa(url: string): boolean {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.endsWith(".localhost");
}
