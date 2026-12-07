import { createHmac } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { EvalAccess, EvalRole } from "#database/seed_modules/eval/fixtures";
import { looksLikePersonalToken, PERSONAL_TOKEN_ALPHABET, personalTokenFromBody } from "#services/ai/tokens";

const BODY_LENGTH = 40;
/** The largest multiple of 62 below 256: bytes at or above it are skipped, so every character is uniform. */
const UNBIASED_LIMIT = 248;

/**
 * The eval personal token of one shop, role and access (`docs/mcp.md` §8.1): `raayti_mpt_` + 40
 * base62 characters drawn from `HMAC-SHA256(MCP_EVAL_SECRET, "<slug>:<role>:<access>:<counter>")` +
 * the CRC32 checksum. Deterministic, so a re-seed gives the runner the same tokens; only the hash is
 * stored in the database. The access level is part of the input because a role holds one token per
 * access level.
 */
export function deriveEvalToken(secret: string, slug: string, role: EvalRole, access: EvalAccess): string {
    let body = "";
    for (let counter = 0; body.length < BODY_LENGTH; counter += 1) {
        const bytes = createHmac("sha256", secret).update(`${slug}:${role}:${access}:${counter}`).digest();
        for (const byte of bytes) {
            if (byte >= UNBIASED_LIMIT) continue;
            body += PERSONAL_TOKEN_ALPHABET[byte % 62];
            if (body.length === BODY_LENGTH) break;
        }
    }
    const token = personalTokenFromBody(body);
    if (!looksLikePersonalToken(token)) throw new Error("deriveEvalToken: produced a malformed token");
    return token;
}

/** The key of one token in the tokens file: `<role>:<access>`. */
export const tokenKey = (role: EvalRole, access: EvalAccess): string => `${role}:${access}`;

/** One shop's entry in the tokens file. */
export interface EvalShopTokens {
    kind: "read" | "write";
    tenant_id: number;
    name: string;
    seeded_at: string;
    tokens: Record<string, string>;
}

/** The tokens file the runner reads (git-ignored, mode 0600). */
export interface EvalTokensFile {
    version: 1;
    updated_at: string;
    shops: Record<string, EvalShopTokens>;
}

async function readTokensFile(path: string): Promise<EvalTokensFile> {
    try {
        const parsed = JSON.parse(await readFile(path, "utf8")) as EvalTokensFile;
        if (parsed?.version === 1 && parsed.shops && typeof parsed.shops === "object") return parsed;
    } catch {
        /** A missing or unreadable file starts empty; the seed rewrites it whole. */
    }
    return { version: 1, updated_at: new Date(0).toISOString(), shops: {} };
}

/**
 * Merge `entries` into the tokens file at `path` (other shops' entries stay), writing atomically with
 * owner-only permissions: the file holds working credentials for the eval shops.
 */
export async function writeEvalTokens(path: string, entries: Record<string, EvalShopTokens>, replace = false): Promise<void> {
    const current = replace ? { version: 1 as const, updated_at: "", shops: {} } : await readTokensFile(path);
    const next: EvalTokensFile = {
        version: 1,
        updated_at: new Date().toISOString(),
        shops: { ...current.shops, ...entries },
    };
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    await chmod(tmp, 0o600);
    await rename(tmp, path);
}
