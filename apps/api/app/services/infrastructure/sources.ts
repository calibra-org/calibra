import app from "@adonisjs/core/services/app";

import { type ContainerRow, DockerProxyError, readContainers } from "#services/infrastructure/docker_probe";
import { type HostSnapshot, parseDiskPaths, readHost } from "#services/infrastructure/host_probe";
import { ProbeTimeout, withTimeout } from "#services/infrastructure/memo";
import { fetchRedisInfo, parseRedisInfo, type RedisSnapshot } from "#services/infrastructure/redis_probe";
import { type BackupMarker, readBackupMarker } from "#services/infrastructure/storage_probe";
import env from "#start/env";

/**
 * The out-of-process inputs of the Infrastructure section, behind one swappable seam so Japa can
 * exercise every degradation path without a Docker daemon, a Redis server or a backup host. Each
 * source either resolves, or throws {@link Unavailable} with a stable reason the console renders
 * as "not available in this environment" (never a 500).
 */

export type UnavailableReason = "not_configured" | "unreachable" | "timeout" | "denied" | "unsupported" | "error";

export class Unavailable extends Error {
    constructor(readonly reason: UnavailableReason) {
        super(`unavailable: ${reason}`);
        this.name = "Unavailable";
    }
}

/** Map any probe failure to an {@link UnavailableReason}. */
export function reasonOf(error: unknown): UnavailableReason {
    if (error instanceof Unavailable) return error.reason;
    if (error instanceof ProbeTimeout) return "timeout";
    if (error instanceof DockerProxyError) return error.status === 403 ? "denied" : "unreachable";
    const err = error as { name?: string; code?: string; cause?: { code?: string } };
    if (err?.name === "TimeoutError" || err?.name === "AbortError") return "timeout";
    const code = err?.code ?? err?.cause?.code;
    if (code === "ENOENT") return "unsupported";
    if (code === "EACCES" || code === "EPERM") return "denied";
    if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EHOSTUNREACH" || code === "ECONNRESET") return "unreachable";
    if (err?.name === "TypeError" && /fetch failed/i.test(String((error as Error).message))) return "unreachable";
    return "error";
}

export interface InfraSources {
    host(): Promise<HostSnapshot>;
    containers(): Promise<ContainerRow[]>;
    redis(): Promise<RedisSnapshot>;
    backup(): Promise<BackupMarker | null>;
}

const REDIS_TIMEOUT_MS = 1000;

const defaults: InfraSources = {
    host: () => readHost(parseDiskPaths(env.get("INFRA_DISK_PATHS"))),
    containers: async () => {
        const url = env.get("INFRA_DOCKER_URL");
        if (!url) throw new Unavailable("not_configured");
        return readContainers(url, env.get("INFRA_COMPOSE_PROJECT"));
    },
    redis: async () => {
        /**
         * Japa runs without a Redis server (`.env.test`); touching the connection there would leave
         * ioredis reconnecting in the background. Specs swap this source instead.
         */
        if (app.inTest) throw new Unavailable("not_configured");
        return parseRedisInfo(await withTimeout(fetchRedisInfo(), REDIS_TIMEOUT_MS, "redis INFO"));
    },
    backup: async () => {
        const path = env.get("INFRA_BACKUP_STATUS_FILE");
        if (!path) throw new Unavailable("not_configured");
        return readBackupMarker(path);
    },
};

export const infraSources: InfraSources = { ...defaults };

/** Test seam: replace some sources until {@link restoreInfraSources}. */
export function overrideInfraSources(partial: Partial<InfraSources>): void {
    Object.assign(infraSources, partial);
}

export function restoreInfraSources(): void {
    Object.assign(infraSources, defaults);
}
