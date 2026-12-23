import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";
import { DateTime } from "luxon";

import { TABLE_VIEW_MAX_LIMIT } from "#lib/table_view/index";
import Media from "#models/media";
import MediaFolder from "#models/media_folder";
import { recordAudit } from "#services/admin_audit_log_service";
import { assertShopperTextsSafe } from "#services/ai/dlp";
import { CacheInvalidation } from "#services/cache_invalidation";
import { importMediaFromUrl } from "#services/media_import";
import {
    MEDIA_GROUP_KEYS,
    type MediaGroup,
    mediaGroupClause,
    mediaReferences,
    mediaUsageCounts,
    unusedMediaClause,
} from "#services/media_references";
import { deleteMediaObjects, save, type SavedMediaFile } from "#services/media_storage";
import { ActorDirectory } from "#services/members/actor_directory";
import { assertStorageRoom } from "#services/platform/plan_limits";
import SettingsService from "#services/settings_service";
import { InvalidSvgError } from "#services/svg_sanitizer";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminMediaView } from "#table_views/admin/media";
import { collection, resource } from "#transformers/api_envelope";
import { toMediaUploadConfig } from "#transformers/media_settings_transformer";
import MediaTransformer from "#transformers/media_transformer";
import { importMediaValidator, updateMediaValidator } from "#validators/admin/media_validator";

/**
 * Largest page the media list serves (the OpenAPI `maximum` on `limit`). A bigger `limit` is a
 * translated 422 — clients page through the library with `page=N`, they never grow `limit`.
 */
export const ADMIN_MEDIA_MAX_LIMIT = TABLE_VIEW_MAX_LIMIT;

/** Strict mode: declares the bespoke top-level extras that don't fit per-column filtering
 * (`q` is multi-column ILIKE; `type` is a MIME-group keyword; `month` is a YYYY-MM window;
 * `uploaded_by` is a controller-side scope). Default page size is 60 (the media grid's natural
 * row count — ~5 rows of 12 cards), capped at {@link ADMIN_MEDIA_MAX_LIMIT}. */
const adminMediaListValidator = adminMediaView.compileStrict({
    extras: {
        q: vine.string().trim().maxLength(120).optional(),
        type: vine.string().trim().maxLength(40).optional(),
        month: vine
            .string()
            .trim()
            .regex(/^\d{4}-\d{2}$/)
            .optional(),
        uploaded_by: vine.number().positive().optional(),
        /** A folder id, or `unfiled` for files in no folder. */
        folder: vine
            .string()
            .trim()
            .regex(/^(unfiled|[1-9][0-9]{0,17})$/)
            .optional(),
        /**
         * A smart group (where the files are used): products, banners, design, pages, categories, brands,
         * collections, posts (blog posts and their categories), unused.
         */
        group: vine.enum(MEDIA_GROUP_KEYS).optional(),
    },
    defaultLimit: 60,
    maxLimit: ADMIN_MEDIA_MAX_LIMIT,
});

/** Maps the WordPress-style filter token to a Postgres-friendly MIME prefix check. */
const MIME_GROUPS = {
    image: { likeAny: ["image/%"] },
    audio: { likeAny: ["audio/%"] },
    video: { likeAny: ["video/%"] },
    document: {
        likeAny: [
            "application/pdf",
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/rtf",
            "text/plain",
            "text/markdown",
            "text/html",
        ],
    },
    spreadsheet: {
        likeAny: [
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "text/csv",
            "application/vnd.oasis.opendocument.spreadsheet",
        ],
    },
    archive: {
        likeAny: [
            "application/zip",
            "application/x-rar-compressed",
            "application/x-7z-compressed",
            "application/x-tar",
            "application/gzip",
            "application/x-bzip2",
        ],
    },
} as const;

type FilterType = keyof typeof MIME_GROUPS | "unattached" | "mine" | "all";

/**
 * Admin media library controller. Powers `/api/v1/admin/media`. The listing supports the same
 * filters the WordPress media library does (type, month, search, attached, "mine") so the
 * frontend workbench can hand the URL string straight through without client-side post-filtering.
 *
 * Uploads are compressed and written to the S3-compatible media bucket via {@link save} from
 * {@link "#services/media_storage"} — never to the server disk. The row stores the absolute public
 * bucket/CDN URL so `<img src>` consumers (admin grid, storefront, brand/category inspectors) fetch
 * straight from object storage without knowing the backend's storage layout.
 */
export default class AdminMediaController {
    /** `GET /api/v1/admin/media` — paginated listing with filters. */
    async index(ctx: HttpContext) {
        const { request, auth } = ctx;
        /** Locale-aware messages (`messages.validator.messages.<field>.<rule>`), so an over-cap `limit` reads in the operator's language. */
        const parsed = await adminMediaListValidator.validate(request.qs(), {
            messagesProvider: ctx.i18n.createMessagesProvider("messages.validator"),
        });

        const query = Media.query();

        const type = String(request.input("type", "all")) as FilterType;
        if (type === "unattached") {
            /** «استفاده‌نشده»: used nowhere at all (the same sources as `GET media/:id/references`). */
            const unused = unusedMediaClause();
            query.whereRaw(unused.sql, unused.bindings as never[]);
        } else if (type === "mine") {
            const userId = auth.user?.id;
            if (userId !== undefined) query.where("uploaded_by_user_id", Number(userId));
            else query.whereRaw("1 = 0");
        } else if (type in MIME_GROUPS) {
            const group = MIME_GROUPS[type as keyof typeof MIME_GROUPS];
            query.where((sub) => {
                for (const pattern of group.likeAny) sub.orWhere("mime", "like", pattern);
            });
        }

        const month = String(request.input("month", "")).trim();
        const monthMatch = /^(\d{4})-(\d{2})$/.exec(month);
        if (monthMatch !== null) {
            const yyyy = Number(monthMatch[1]);
            const mm = Number(monthMatch[2]);
            const start = DateTime.utc(yyyy, mm, 1);
            if (start.isValid) {
                const end = start.plus({ months: 1 });
                query.where("created_at", ">=", start.toISO()).where("created_at", "<", end.toISO());
            }
        }

        const q = String(request.input("q", "")).trim();
        if (q.length > 0) {
            const needle = `%${q.toLowerCase()}%`;
            query.where((sub) => {
                sub.whereRaw("LOWER(filename) like ?", [needle])
                    .orWhereRaw("LOWER(title) like ?", [needle])
                    .orWhereRaw("LOWER(alt) like ?", [needle])
                    .orWhereRaw("LOWER(url) like ?", [needle]);
            });
        }

        if (parsed.folder === "unfiled") query.whereNull("folder_id");
        else if (parsed.folder !== undefined) query.where("folder_id", parsed.folder);

        if (parsed.group !== undefined) {
            const clause = mediaGroupClause(parsed.group as MediaGroup);
            query.whereRaw(clause.sql, clause.bindings as never[]);
        }

        const uploadedBy = Number(request.input("uploaded_by", 0));
        if (Number.isFinite(uploadedBy) && uploadedBy > 0) {
            query.where("uploaded_by_user_id", uploadedBy);
        }

        const { data: rows, meta } = await adminMediaView.run<Media>(query, parsed);
        /** One grouped query for the whole page: how many places use each row («استفاده‌نشده» badge). */
        const uses = await mediaUsageCounts(rows.map((row) => Number(row.id)));
        for (const row of rows) row.$extras.usage_count = uses.get(Number(row.id)) ?? 0;
        const { data } = await collection<unknown>(MediaTransformer.transform(rows));
        return { data, meta };
    }

    /** `GET /api/v1/admin/media/months` — distinct `YYYY-MM` buckets, for the date dropdown. */
    async months(_ctx: HttpContext) {
        /**
         * Rides the request transaction (GUC-bearing) so the distinct-month scan is tenant-scoped:
         * a bare `db.rawQuery` on a pooled connection has no `app.current_tenant` set and returns
         * zero rows under the fail-closed `raayti_app` role in production.
         */
        const rows = await currentTrx().rawQuery(
            `SELECT DISTINCT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month
             FROM media
             ORDER BY month DESC`,
        );
        const list = ((rows.rows ?? rows) as Array<{ month: string }>)
            .map((row) => row.month)
            .filter((m) => /^\d{4}-\d{2}$/.test(m));
        return { data: list };
    }

    /** `GET /api/v1/admin/media/{id}` — single media row. */
    async show(ctx: HttpContext) {
        const row = await Media.find(ctx.params.id);
        if (!row) return ctx.response.status(404).json({ errors: [{ message: "Media not found", code: "E_NOT_FOUND" }] });
        row.$extras.uploaded_by = await uploaderOf(row.uploadedByUserId);
        row.$extras.usage_count = (await mediaUsageCounts([Number(row.id)])).get(Number(row.id)) ?? 0;
        return resource(MediaTransformer.transform(row).useVariant("forDetail"));
    }

    /**
     * `GET /api/v1/admin/media/{id}/references` — every place in this shop that uses the item:
     * products (featured / gallery / variation / download / description image), categories, brands,
     * collections, banners, content pages (social image and body), the storefront design, the
     * branding logo / favicon and order documents. Names are in the request locale.
     */
    async references(ctx: HttpContext) {
        const id = Number(ctx.params.id);
        /** Explicit tenant filter: another shop's file is a 404 even on a BYPASSRLS connection. */
        const row =
            Number.isSafeInteger(id) && id > 0
                ? await Media.query().where("id", id).where("tenant_id", String(currentTenantId())).first()
                : null;
        if (!row) return ctx.response.status(404).json({ errors: [{ message: "Media not found", code: "E_NOT_FOUND" }] });
        const data = await mediaReferences(Number(row.id), ctx.i18n.locale);
        return { data, meta: { total: data.length } };
    }

    /**
     * `POST /api/v1/admin/media` — multipart upload. The single field name is `file`. Raster image
     * uploads are re-encoded to WebP (capped at 2000px, metadata stripped) and resized into the
     * configured thumbnail/medium/large variants, all stored in the media bucket; the size cap and
     * key layout come from the Media settings. SVG (by MIME, extension or content sniffing) is
     * sanitized before storage; a file that claims SVG but isn't one is rejected with a 422.
     */
    async store(ctx: HttpContext) {
        const { request, response, auth } = ctx;
        const mediaCfg = toMediaUploadConfig(await new SettingsService().all("media"));
        const file = request.file("file", { size: `${mediaCfg.maxUploadMb}mb` });
        if (file === null) {
            return response.status(422).json({
                errors: [{ message: "file field is required", rule: "required", field: "file" }],
            });
        }
        if (!file.isValid) {
            return response.status(422).json({
                errors: (file.errors ?? []).map((err) => ({
                    message: err.message,
                    rule: err.type,
                    field: err.fieldName,
                })),
            });
        }

        await assertStorageRoom(Number(currentTenantId()));
        let saved: SavedMediaFile;
        try {
            saved = await save(file, {
                images: { organizeByDate: mediaCfg.organizeByDate, variants: mediaCfg.variants },
            });
        } catch (error) {
            if (!(error instanceof InvalidSvgError)) throw error;
            /** Claims (or sniffs as) SVG but is not a valid SVG document — nothing was stored. */
            return response.status(422).json({
                errors: [
                    {
                        message: ctx.i18n.t("messages.errors.media.invalid_svg", {}, "The file is not a valid SVG image."),
                        rule: "svg",
                        field: "file",
                    },
                ],
            });
        }

        const folderId = Number(request.input("folder_id", 0));
        const row = await createMediaRow(saved, auth.user ? Number(auth.user.id) : null, folderId, null);
        await recordAudit({
            ctx,
            action: "media.upload",
            entityKind: "media",
            entityId: Number(row.id),
            payload: { kind: row.kind },
        });

        response.status(201);
        return resource(MediaTransformer.transform(row));
    }

    /**
     * `POST /api/v1/admin/media/import` — `{ url, folder_id?, alt? }`: download an image from a URL
     * and store it like an upload (`docs/mcp.md` §4.7). The fetch is public HTTPS only, with no
     * redirects, 20 MB and 15 seconds; an AI app's request also meets the URL rules of §5.7 (hosts the
     * owner allowed). 422 `E_MEDIA_IMPORT_FETCH` / `_TYPE` / `_SIZE` / `_HOST` otherwise.
     */
    async import(ctx: HttpContext) {
        const { url, folder_id: folderId, alt } = await ctx.request.validateUsing(importMediaValidator);
        if (alt !== undefined && alt !== null) await assertShopperTextsSafe([{ field: "alt", value: alt }], ctx.mcp);
        await assertStorageRoom(Number(currentTenantId()));
        const mediaCfg = toMediaUploadConfig(await new SettingsService().all("media"));
        const saved = await importMediaFromUrl(url, {
            mcp: ctx.mcp ?? undefined,
            maxBytes: mediaCfg.maxUploadMb * 1024 * 1024,
            images: { organizeByDate: mediaCfg.organizeByDate, variants: mediaCfg.variants },
        });
        const user = ctx.auth.user;
        const row = await createMediaRow(saved, user ? Number(user.id) : null, folderId ?? 0, alt ?? null);
        await recordAudit({
            ctx,
            action: "media.import",
            entityKind: "media",
            entityId: Number(row.id),
            payload: { kind: row.kind, host: new URL(url).hostname },
        });
        ctx.response.status(201);
        return resource(MediaTransformer.transform(row));
    }

    /** `PATCH /api/v1/admin/media/{id}` — title / alt / caption / description / filename. */
    async update(ctx: HttpContext) {
        const row = await Media.find(ctx.params.id);
        if (!row) return ctx.response.status(404).json({ errors: [{ message: "Media not found", code: "E_NOT_FOUND" }] });

        const payload = await ctx.request.validateUsing(updateMediaValidator);
        await assertShopperTextsSafe(
            (["title", "alt", "caption", "description"] as const).map((field) => ({
                field,
                value: payload[field],
                previous: row[field],
            })),
            ctx.mcp,
        );
        if (payload.title !== undefined) row.title = payload.title;
        if (payload.alt !== undefined) row.alt = payload.alt;
        if (payload.caption !== undefined) row.caption = payload.caption;
        if (payload.description !== undefined) row.description = payload.description;
        if (payload.filename !== undefined) row.filename = payload.filename;
        const touchesStorefront = row.$isDirty;
        await row.save();
        if (touchesStorefront) {
            await recordAudit({
                ctx,
                action: "media.update",
                entityKind: "media",
                entityId: Number(row.id),
                payload: { fields: Object.keys(payload) },
            });
            await CacheInvalidation.mediaChanged(currentTenantId(), await productsUsingMedia(row.id));
        }

        return resource(MediaTransformer.transform(row));
    }

    /** `DELETE /api/v1/admin/media/{id}` — drop the row + best-effort delete its bucket objects (original + variants). */
    async destroy(ctx: HttpContext) {
        const row = await Media.find(ctx.params.id);
        if (!row) return ctx.response.status(404).json({ errors: [{ message: "Media not found", code: "E_NOT_FOUND" }] });
        const backing = { url: row.url, attributes: row.attributes };
        const productIds = await productsUsingMedia(row.id);
        /**
         * Gallery images and downloadable files reference the file with `ON DELETE RESTRICT`: the
         * delete confirm already listed them, so detach them first (every other reference is
         * `SET NULL` or a document the Composer reports as missing).
         */
        const trx = currentTrx();
        await trx.from("product_images").where("media_id", String(row.id)).delete();
        await trx.from("product_downloads").where("media_id", String(row.id)).delete();
        await row.delete();
        await recordAudit({ ctx, action: "media.delete", entityKind: "media", entityId: Number(row.id) });
        await CacheInvalidation.mediaChanged(currentTenantId(), productIds);
        await deleteMediaObjects(backing);
        return ctx.response.status(204);
    }
}

/** Products whose gallery or a variation image is this media row (their cached payloads embed its URL and alt). */
/**
 * Inserts the media row for a stored file (upload or URL import): the uploader, and the folder the
 * owner is looking at (a foreign or missing folder is ignored).
 */
async function createMediaRow(
    saved: SavedMediaFile,
    userId: number | null,
    folderId: number,
    alt: string | null,
): Promise<Media> {
    const row = new Media();
    row.kind = saved.kind;
    row.url = saved.url;
    row.mime = saved.mime;
    row.sizeBytes = saved.sizeBytes;
    row.filename = saved.filename;
    row.title = saved.filename;
    row.alt = alt;
    row.caption = null;
    row.description = null;
    row.width = saved.width;
    row.height = saved.height;
    row.attributes = Object.keys(saved.variants).length > 0 ? { variants: saved.variants } : {};
    if (userId !== null) row.uploadedByUserId = userId;
    if (Number.isSafeInteger(folderId) && folderId > 0) {
        const folder = await MediaFolder.query().where("tenant_id", String(currentTenantId())).where("id", folderId).first();
        if (folder !== null) row.folderId = Number(folder.id);
    }
    await row.save();
    return row;
}

async function productsUsingMedia(mediaId: bigint | number): Promise<number[]> {
    const trx = currentTrx();
    const images = await trx.from("product_images").where("media_id", String(mediaId)).distinct("product_id");
    const variations = await trx.from("product_variations").where("image_media_id", String(mediaId)).distinct("product_id");
    const downloads = await trx.from("product_downloads").where("media_id", String(mediaId)).distinct("product_id");
    return [
        ...new Set(
            [...images, ...variations, ...downloads].map((row: { product_id: number | string }) => Number(row.product_id)),
        ),
    ];
}

/**
 * Who uploaded a media row, for the media sheet's «بارگذاری توسط»: the operator's display name, else
 * their email. A deleted owner account still resolves through `deleted_admins`. `null` for seeded /
 * system rows (no uploader) or an id that matches nobody.
 */
async function uploaderOf(
    userId: number | bigint | string | null | undefined,
): Promise<{ id: number; name: string | null } | null> {
    if (userId === null || userId === undefined) return null;
    const id = Number(userId);
    const label = (await ActorDirectory.labels(currentTenantId(), [id])).get(id);
    if (label === undefined) return null;
    return { id, name: label.label };
}
