import { readdirSync } from "node:fs";
import { mkdir } from "node:fs/promises";

import { log } from "../log";

import { capture } from "./exec";
import { LEGACY_CADDY_CA_DIR, SHARED_CADDY_CA_DIR } from "./paths";

/** Image used to read or copy the root-owned CA files through a container. Already pulled by every spin. */
export const CADDY_CA_IMAGE = "caddy:2.8-alpine";

function hasEntries(dir: string): boolean {
    try {
        return readdirSync(dir).length > 0;
    } catch {
        return false;
    }
}

/**
 * Create the shared CA directory before the bind mount needs it (so docker doesn't create it
 * root-owned). On the first spin after the Raayti rename the directory starts as a copy of the
 * pre-rename one, so the root the developer already trusted keeps signing every `*.localhost` cert
 * and no browser warning appears. Caddy writes the CA as root from inside its container, so the
 * copy runs through a container too. A failed copy only costs a one-time `spin trust`; it never
 * blocks the bring-up.
 */
export async function ensureSharedCaddyCa(): Promise<void> {
    const adopt = !hasEntries(SHARED_CADDY_CA_DIR) && hasEntries(LEGACY_CADDY_CA_DIR);
    await mkdir(SHARED_CADDY_CA_DIR, { recursive: true });
    if (!adopt) return;

    log.step(`caddy: reusing the trusted local CA from ${LEGACY_CADDY_CA_DIR}`);
    const result = await capture("docker", [
        "run",
        "--rm",
        "-v",
        `${LEGACY_CADDY_CA_DIR}:/from:ro`,
        "-v",
        `${SHARED_CADDY_CA_DIR}:/to`,
        CADDY_CA_IMAGE,
        "cp",
        "-a",
        "/from/.",
        "/to/",
    ]);
    if (result.exitCode !== 0) {
        log.warn(
            `caddy: could not copy the old local CA (${result.stderr.trim() || `exit ${result.exitCode}`}); Caddy mints a new one, so run \`spin trust\` once.`,
        );
    }
}
