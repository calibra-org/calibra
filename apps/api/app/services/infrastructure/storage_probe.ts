import db from "@adonisjs/lucid/services/db";
import { readFile } from "node:fs/promises";

/**
 * Object-storage (media) footprint and the backup marker.
 *
 * Media totals come from the `media` table (`size_bytes` of each stored original, plus the number of
 * resized variants recorded in `attributes.variants`) — never from listing the bucket, which would
 * cost one paginated S3 call per 1,000 objects on every refresh. Variant bytes are not recorded on
 * the row, so `bytes` is the originals' size; `variants` says how many extra (smaller, WebP)
 * objects sit beside them. Runs on `postgres_admin` (BYPASSRLS) to aggregate across tenants.
 */

export interface TenantStorage {
    tenant_id: number;
    slug: string | null;
    name: string | null;
    objects: number;
    variants: number;
    bytes: number;
}

export interface MediaTotals {
    objects: number;
    variants: number;
    bytes: number;
    tenants: TenantStorage[];
}

/** Totals plus the top `limit` tenants by bytes. One aggregate over `media`. */
export async function readMediaTotals(limit = 20): Promise<MediaTotals> {
    const rows = (
        await db.connection("postgres_admin").rawQuery(
            `SELECT m.tenant_id, t.slug, t.name, m.objects, m.variants, m.bytes
             FROM (
                SELECT tenant_id,
                       count(*)::bigint AS objects,
                       COALESCE(sum(
                           CASE WHEN jsonb_typeof(attributes->'variants') = 'object'
                                THEN (SELECT count(*) FROM jsonb_object_keys(attributes->'variants'))
                                ELSE 0 END
                       ), 0)::bigint AS variants,
                       COALESCE(sum(size_bytes), 0)::bigint AS bytes
                FROM media GROUP BY tenant_id
             ) m
             LEFT JOIN tenants t ON t.id = m.tenant_id
             ORDER BY m.bytes DESC`,
        )
    ).rows as Array<Record<string, string | number | null>>;
    const tenants = rows.map((r) => ({
        tenant_id: Number(r.tenant_id),
        slug: r.slug ? String(r.slug) : null,
        name: r.name ? String(r.name) : null,
        objects: Number(r.objects),
        variants: Number(r.variants),
        bytes: Number(r.bytes),
    }));
    return {
        objects: tenants.reduce((s, t) => s + t.objects, 0),
        variants: tenants.reduce((s, t) => s + t.variants, 0),
        bytes: tenants.reduce((s, t) => s + t.bytes, 0),
        tenants: tenants.slice(0, limit),
    };
}

/** Where media lives, minus anything secret: provider guess, endpoint host, bucket, public host. */
export function describeBucket(env: { endpoint?: string; bucket?: string; publicUrl?: string }): {
    provider: "arvan" | "minio" | "s3" | "unknown";
    endpoint_host: string | null;
    bucket: string | null;
    public_host: string | null;
} {
    const host = (raw?: string) => {
        if (!raw) return null;
        try {
            return new URL(raw).host;
        } catch {
            return null;
        }
    };
    const endpointHost = host(env.endpoint);
    let provider: "arvan" | "minio" | "s3" | "unknown" = "unknown";
    if (endpointHost?.includes("arvanstorage") || endpointHost?.includes("arvancloud")) provider = "arvan";
    else if (endpointHost?.includes("amazonaws.com")) provider = "s3";
    else if (endpointHost && /(localhost|127\.0\.0\.1|minio)/.test(endpointHost)) provider = "minio";
    return { provider, endpoint_host: endpointHost, bucket: env.bucket ?? null, public_host: host(env.publicUrl) };
}

export interface BackupMarker {
    finished_at: string;
    stamp: string | null;
    size_bytes: number | null;
    files: string[];
    encrypted: boolean;
    offbox: boolean;
}

/**
 * Read the marker `deploy/backup/backup.sh` writes after a successful run. `null` when the file
 * doesn't exist yet (no backup has completed on this host). Any other read/parse failure throws.
 */
export async function readBackupMarker(path: string): Promise<BackupMarker | null> {
    let text: string;
    try {
        text = await readFile(path, "utf8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
    }
    const raw = JSON.parse(text) as Record<string, unknown>;
    const finished = typeof raw.finished_at === "string" ? raw.finished_at : null;
    if (!finished || Number.isNaN(Date.parse(finished))) throw new Error("backup marker has no valid finished_at");
    return {
        finished_at: new Date(finished).toISOString(),
        stamp: typeof raw.stamp === "string" ? raw.stamp : null,
        size_bytes: typeof raw.size_bytes === "number" ? raw.size_bytes : null,
        files: Array.isArray(raw.files) ? raw.files.filter((f): f is string => typeof f === "string").slice(0, 10) : [],
        encrypted: raw.encrypted === true,
        offbox: raw.offbox === true,
    };
}
