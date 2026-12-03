import type { HttpContext } from "@adonisjs/core/http";

import { BusinessRuleException, ResourceNotFoundException } from "#exceptions/domain_exceptions";
import Media from "#models/media";
import MediaFolder from "#models/media_folder";
import { mediaGroupCounts } from "#services/media_references";
import { reorderSiblings, withReorderErrors } from "#services/reorder_service";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { collection, resource } from "#transformers/api_envelope";
import MediaFolderTransformer from "#transformers/media_folder_transformer";
import {
    createMediaFolderValidator,
    moveMediaValidator,
    reorderMediaFoldersValidator,
    updateMediaFolderValidator,
} from "#validators/admin/media_validator";

/** A shop's folder cap: plenty for grouping, small enough to render the whole rail at once. */
const MAX_FOLDERS = 200;

const tenant = () => String(currentTenantId());

/** A folder of this shop, or a translated 404 (`E_NOT_FOUND`). Explicit tenant filter on top of RLS. */
export async function findFolder(ctx: HttpContext, id: number): Promise<MediaFolder> {
    const folder =
        Number.isSafeInteger(id) && id > 0
            ? await MediaFolder.query().where("tenant_id", tenant()).where("id", id).first()
            : null;
    if (folder === null)
        throw new ResourceNotFoundException(ctx.i18n.t("messages.errors.media.folder_not_found", {}, "Folder not found"));
    return folder;
}

/** 422 with a translated message and the field it belongs to. */
function rule(ctx: HttpContext, key: string, field: string, fallback: string): BusinessRuleException {
    return new BusinessRuleException(ctx.i18n.t(`messages.errors.media.${key}`, {}, fallback), `media.${key}`, { field });
}

/** A sibling with the same name (case- and space-insensitive) already exists. */
async function nameTaken(name: string, parentId: number | null, exceptId: number | null): Promise<boolean> {
    const query = MediaFolder.query().where("tenant_id", tenant()).whereRaw("lower(btrim(name)) = lower(btrim(?))", [name]);
    if (parentId === null) query.whereNull("parent_id");
    else query.where("parent_id", parentId);
    if (exceptId !== null) query.whereNot("id", exceptId);
    return (await query.first()) !== null;
}

/**
 * Media library folders and the library overview (`/api/v1/admin/media/folders`, `/overview`,
 * `/move`). A file sits in at most one folder (`media.folder_id`); deleting a folder unfiles its
 * files (and its subfolders' files) and never deletes one. Smart groups (products, banners, …) are
 * filters on the list, not folders, so they are counted here but never written.
 */
export default class AdminMediaFoldersController {
    /**
     * `GET /api/v1/admin/media/overview`: the whole library at a glance, for the folder rail and the
     * page header. Exact counts from the database (never from the loaded page of the grid): every
     * file, images vs other files, unfiled, each folder's own files, and each smart group.
     */
    async overview(_ctx: HttpContext) {
        const trx = currentTrx();
        const totals = (await trx
            .from("media")
            .where("tenant_id", tenant())
            .select(
                trx.raw("count(*)::int AS total"),
                trx.raw("count(*) FILTER (WHERE mime LIKE 'image/%')::int AS images"),
                trx.raw("count(*) FILTER (WHERE folder_id IS NULL)::int AS unfiled"),
            )
            .first()) as { total: number; images: number; unfiled: number };
        const perFolder = (await trx
            .from("media")
            .where("tenant_id", tenant())
            .whereNotNull("folder_id")
            .groupBy("folder_id")
            .select("folder_id", trx.raw("count(*)::int AS total"))) as Array<{ folder_id: string | number; total: number }>;
        const counts = new Map(perFolder.map((row) => [Number(row.folder_id), Number(row.total)]));
        const folders = await MediaFolder.query()
            .where("tenant_id", tenant())
            .orderBy("parent_id", "desc")
            .orderBy("position")
            .orderBy("id");
        for (const folder of folders) folder.$extras.media_count = counts.get(Number(folder.id)) ?? 0;
        const groups = await mediaGroupCounts();
        const { data: list } = await collection(MediaFolderTransformer.transform(folders));
        return {
            data: {
                total: Number(totals.total),
                images: Number(totals.images),
                files: Number(totals.total) - Number(totals.images),
                unfiled: Number(totals.unfiled),
                folders: list,
                groups,
            },
        };
    }

    /** `POST /api/v1/admin/media/folders`: a new folder, last among its siblings. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createMediaFolderValidator);
        const parentId = payload.parent_id ?? null;
        if (parentId !== null) {
            const parent = await findFolder(ctx, parentId);
            if (parent.parentId !== null) throw rule(ctx, "folder_too_deep", "parent_id", "Folders go two levels deep at most");
        }
        const count = (await MediaFolder.query().where("tenant_id", tenant()).count("* as total").first())?.$extras.total;
        if (Number(count ?? 0) >= MAX_FOLDERS) throw rule(ctx, "folder_limit", "name", "This shop has reached the folder limit");
        if (await nameTaken(payload.name, parentId, null))
            throw rule(ctx, "folder_name_taken", "name", "A folder with this name already exists here");

        const siblings = MediaFolder.query().where("tenant_id", tenant());
        if (parentId === null) siblings.whereNull("parent_id");
        else siblings.where("parent_id", parentId);
        const last = (await siblings.max("position as last").first())?.$extras.last as number | null | undefined;

        const folder = await MediaFolder.create({
            name: payload.name,
            parentId,
            position: last === null || last === undefined ? 0 : Number(last) + 1,
        });
        folder.$extras.media_count = 0;
        ctx.response.status(201);
        return resource(MediaFolderTransformer.transform(folder));
    }

    /**
     * `PATCH /api/v1/admin/media/folders/{id}`: rename, or move under another top-level folder
     * (`parent_id: null` = top level). A folder that has subfolders stays top level (two levels at
     * most); a same-name sibling is a 422.
     */
    async update(ctx: HttpContext) {
        const folder = await findFolder(ctx, Number(ctx.params.id));
        const payload = await ctx.request.validateUsing(updateMediaFolderValidator);
        const name = payload.name ?? folder.name;
        const parentId =
            payload.parent_id === undefined ? (folder.parentId === null ? null : Number(folder.parentId)) : payload.parent_id;

        if (parentId !== null && parentId !== (folder.parentId === null ? null : Number(folder.parentId))) {
            if (parentId === Number(folder.id))
                throw rule(ctx, "folder_too_deep", "parent_id", "Folders go two levels deep at most");
            const parent = await findFolder(ctx, parentId);
            const hasChildren =
                (await MediaFolder.query().where("tenant_id", tenant()).where("parent_id", Number(folder.id)).first()) !== null;
            if (parent.parentId !== null || hasChildren) {
                throw rule(ctx, "folder_too_deep", "parent_id", "Folders go two levels deep at most");
            }
        }
        if (await nameTaken(name, parentId, Number(folder.id)))
            throw rule(ctx, "folder_name_taken", "name", "A folder with this name already exists here");

        const moved = parentId !== (folder.parentId === null ? null : Number(folder.parentId));
        folder.name = name;
        if (moved) {
            folder.parentId = parentId;
            const siblings = MediaFolder.query().where("tenant_id", tenant()).whereNot("id", Number(folder.id));
            if (parentId === null) siblings.whereNull("parent_id");
            else siblings.where("parent_id", parentId);
            const last = (await siblings.max("position as last").first())?.$extras.last as number | null | undefined;
            folder.position = last === null || last === undefined ? 0 : Number(last) + 1;
        }
        if (folder.$isDirty) await folder.save();
        const count = await Media.query()
            .where("tenant_id", tenant())
            .where("folder_id", Number(folder.id))
            .count("* as total")
            .first();
        folder.$extras.media_count = Number(count?.$extras.total ?? 0);
        return resource(MediaFolderTransformer.transform(folder));
    }

    /**
     * `DELETE /api/v1/admin/media/folders/{id}`: the folder and its subfolders go; every file in them
     * becomes unfiled (`ON DELETE SET NULL (folder_id)`), none is deleted.
     */
    async destroy(ctx: HttpContext) {
        const folder = await findFolder(ctx, Number(ctx.params.id));
        await folder.delete();
        return ctx.response.status(204);
    }

    /** `POST /api/v1/admin/media/folders/reorder`: one level's folders in their new drag-and-drop order. */
    async reorder(ctx: HttpContext) {
        const { ids, parent_id: parentId } = await ctx.request.validateUsing(reorderMediaFoldersValidator);
        const { rows } = await withReorderErrors(ctx, () =>
            reorderSiblings({
                model: MediaFolder,
                attribute: "position",
                ids,
                scope: (query) => {
                    if (parentId === null || parentId === undefined) query.whereNull("parent_id");
                    else query.where("parent_id", parentId);
                },
            }),
        );
        return collection(MediaFolderTransformer.transform(rows));
    }

    /**
     * `POST /api/v1/admin/media/move`: file the items in a folder (`folder_id: null` unfiles them).
     * Ids of another shop are ignored by the tenant filter; `moved` is how many rows changed folder.
     */
    async move(ctx: HttpContext) {
        const { ids, folder_id: folderId } = await ctx.request.validateUsing(moveMediaValidator);
        if (folderId !== null) await findFolder(ctx, folderId);
        const query = currentTrx().from("media").where("tenant_id", tenant()).whereIn("id", ids);
        if (folderId === null) query.whereNotNull("folder_id");
        else query.where((sub) => sub.whereNull("folder_id").orWhereNot("folder_id", folderId));
        const moved = await query.update({ folder_id: folderId, updated_at: new Date() });
        return { data: { moved: Array.isArray(moved) ? moved.length : Number(moved), folder_id: folderId } };
    }
}
