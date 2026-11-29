import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/** Per-run tallies, summed across tenants. */
interface MigrationTotals {
    migrated: number;
    missing: number;
    failed: number;
    bytesBefore: number;
    bytesAfter: number;
}

/**
 * Move legacy local-disk media (`storage/uploads/t{tenantId}/…`, rows whose `url` contains
 * `/uploads/`) into the S3-compatible media bucket, compressing on the way.
 *
 * For each legacy row: read the local original, run it through the same pipeline as a fresh upload
 * (EXIF auto-rotate, 2000px cap, WebP q80, metadata stripped, thumbnail/medium/large WebP variants
 * from the tenant's Media settings; GIF/non-images pass through untouched), upload original +
 * variants, then rewrite the row's `url`, `mime`, `size_bytes`, `width`, `height` and
 * `attributes.variants`. Keys are deterministic (`legacyObjectKey`), which is what lets the
 * `/uploads/*` route 301 old URLs to the bucket.
 *
 * **SVG is sanitized on the way**, exactly like a fresh upload: legacy SVGs (and XML/SVG hiding
 * behind a raster extension) are stored as their sanitized `.svg` document, never byte-for-byte. A
 * legacy file that claims SVG but is not valid SVG is counted as failed and left on disk with its
 * row untouched — it is never copied into the bucket.
 *
 * **Idempotent + resumable.** Only rows still pointing at `/uploads/` are picked up, and each row is
 * migrated independently (a failure is logged and counted, the rest continue). Re-running after an
 * interruption re-uploads at most the in-flight rows to the same keys.
 *
 * **Never deletes local files** unless `--delete-local` is passed — and even then only after the
 * tenant's row updates have committed, so a rolled-back tenant keeps its files.
 *
 * Runs per-tenant via `forEachTenant` (RLS-scoped on `calibra_app`, like a request), because the
 * variant presets are per-tenant settings.
 *
 *   node ace media:migrate-to-object-storage --dry-run         # measure only: no uploads, no writes
 *   node ace media:migrate-to-object-storage                   # every tenant
 *   node ace media:migrate-to-object-storage --tenant=100000   # one shop
 *   node ace media:migrate-to-object-storage --delete-local    # also unlink migrated local files
 */
export default class MigrateMediaToObjectStorage extends BaseCommand {
    static commandName = "media:migrate-to-object-storage";
    static description = "Compress legacy local-disk media and move it into the S3-compatible media bucket (per-tenant)";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.number({ description: "Restrict the migration to a single tenant id. Defaults to every tenant.", alias: "t" })
    declare tenant?: number;

    @flags.boolean({ description: "Measure compression only — upload nothing and leave every row untouched." })
    declare dryRun?: boolean;

    @flags.boolean({ description: "After a tenant's rows commit, delete the migrated local originals + variants." })
    declare deleteLocal?: boolean;

    async run() {
        const { forEachTenant } = await import("#services/tenant_runner");

        const totals: MigrationTotals = { migrated: 0, missing: 0, failed: 0, bytesBefore: 0, bytesAfter: 0 };
        const deletable: string[] = [];

        const ids = await forEachTenant(async (tenantId) => {
            const result = await this.migrateTenant(tenantId);
            totals.migrated += result.migrated;
            totals.missing += result.missing;
            totals.failed += result.failed;
            totals.bytesBefore += result.bytesBefore;
            totals.bytesAfter += result.bytesAfter;
            deletable.push(...result.localFiles);
            this.logger.info(
                `tenant ${tenantId}: ${this.dryRun ? "would migrate" : "migrated"} ${result.migrated}, missing ${result.missing}, failed ${result.failed}; ${formatSavings(result.bytesBefore, result.bytesAfter)}`,
            );
        }, this.tenant);

        if (ids.length === 0) {
            this.logger.warning("No tenants resolved — nothing to migrate.");
            return;
        }

        if (this.deleteLocal && !this.dryRun) {
            const { promises: fs } = await import("node:fs");
            let removed = 0;
            for (const path of deletable) {
                try {
                    await fs.unlink(path);
                    removed += 1;
                } catch {
                    /* already gone */
                }
            }
            this.logger.info(`Deleted ${removed} local file(s).`);
        }

        this.logger.info(
            `Done across ${ids.length} tenant(s)${this.dryRun ? " (dry run)" : ""}: ${totals.migrated} migrated, ${totals.missing} missing on disk, ${totals.failed} failed; ${formatSavings(totals.bytesBefore, totals.bytesAfter)}.`,
        );
        if (totals.failed > 0) this.exitCode = 1;
    }

    /**
     * Migrate the active tenant's legacy rows. Runs inside that tenant's `runWithTenant` scope; each
     * written row is bound to the GUC-bearing transaction explicitly (a loaded instance does not
     * inherit the query's client for a later `save()`).
     */
    private async migrateTenant(tenantId: bigint): Promise<MigrationTotals & { localFiles: string[] }> {
        const { promises: fs } = await import("node:fs");
        const { extname } = await import("node:path");
        const { currentTrx } = await import("#services/tenant_context");
        const Media = (await import("#models/media")).default;
        const storage = await import("#services/media_storage");
        const { toMediaUploadConfig } = await import("#transformers/media_settings_transformer");
        const { default: SettingsService } = await import("#services/settings_service");

        const { variants } = toMediaUploadConfig(await new SettingsService().all("media"));
        const rows = await Media.query().where("url", "like", "%/uploads/%").orderBy("id", "asc");
        const out = { migrated: 0, missing: 0, failed: 0, bytesBefore: 0, bytesAfter: 0, localFiles: [] as string[] };

        for (const row of rows) {
            const relative = storage.legacyRelativePath(row.url);
            const originalPath = relative === null ? null : storage.resolveServePath(relative.split("/"));
            if (relative === null || originalPath === null) {
                out.missing += 1;
                continue;
            }
            try {
                const bytes = await fs.readFile(originalPath);
                const localFiles = [originalPath, ...(await this.existingLegacyVariants(originalPath, row.attributes))];
                let before = 0;
                for (const path of localFiles) before += (await fs.stat(path)).size;

                const mime = row.mime ?? storage.mimeFromExtension(originalPath);
                const processed = await storage.processMedia(bytes, mime, variants, { ext: extname(originalPath) });
                const after =
                    processed.original.bytes.byteLength + processed.variants.reduce((sum, v) => sum + v.bytes.byteLength, 0);

                out.bytesBefore += before;
                out.bytesAfter += after;
                out.migrated += 1;
                if (this.dryRun) continue;

                const normalized = `t${String(tenantId)}/${relative.replace(/^t\d+\//, "")}`;
                const key = storage.legacyObjectKey(normalized, processed.transcoded);
                if (key === null) throw new Error(`cannot derive an object key for ${relative}`);
                const ext = extname(key);
                const stored = await storage.storeProcessed(key.slice(0, key.length - ext.length), processed, ext);

                row.url = stored.url;
                row.mime = processed.original.mime ?? row.mime;
                if (processed.extension === ".svg") row.kind = "image";
                row.sizeBytes = processed.original.bytes.byteLength;
                if (processed.transcoded) {
                    row.width = processed.original.width;
                    row.height = processed.original.height;
                }
                const attributes = (row.attributes ?? {}) as Record<string, unknown>;
                row.attributes = { ...attributes, variants: stored.variants };
                row.useTransaction(currentTrx());
                await row.save();
                out.localFiles.push(...localFiles);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                    out.missing += 1;
                    continue;
                }
                out.failed += 1;
                this.logger.error(`media #${String(row.id)} (${row.url}): ${(error as Error).message}`);
            }
        }
        return out;
    }

    /** Legacy `-thumbnail/-medium/-large` sibling files of a local original that actually exist. */
    private async existingLegacyVariants(originalPath: string, attributes: unknown): Promise<string[]> {
        const { promises: fs } = await import("node:fs");
        const { extname } = await import("node:path");
        const ext = extname(originalPath);
        const base = originalPath.slice(0, originalPath.length - ext.length);
        const names = new Set(["thumbnail", "medium", "large"]);
        if (attributes !== null && typeof attributes === "object" && "variants" in attributes) {
            const variants = (attributes as { variants?: unknown }).variants;
            if (variants !== null && typeof variants === "object") for (const name of Object.keys(variants)) names.add(name);
        }
        const found: string[] = [];
        for (const name of names) {
            const path = `${base}-${name}${ext}`;
            try {
                await fs.access(path);
                found.push(path);
            } catch {
                /* not generated */
            }
        }
        return found;
    }
}

/** `12.3 MB → 2.1 MB (-83%)`. */
function formatSavings(before: number, after: number): string {
    const mb = (n: number) => `${(n / 1024 / 1024).toFixed(2)} MB`;
    const pct = before > 0 ? Math.round(((after - before) / before) * 100) : 0;
    return `${mb(before)} → ${mb(after)} (${pct > 0 ? "+" : ""}${pct}%)`;
}
