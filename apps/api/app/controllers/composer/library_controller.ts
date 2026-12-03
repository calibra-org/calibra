import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import AdminMediaController from "#controllers/admin/media_controller";
import Media from "#models/media";
import { editorOf } from "#services/composer/editor_context";
import { currentTenantId, currentTrx } from "#services/tenant_context";

const pickerValidator = vine.compile(vine.object({ q: vine.string().trim().maxLength(80).optional() }));

/**
 * What the editor's pickers and canvas need from the shop's own data: collections and categories
 * to point sections at, a sample product and category for the product / listing canvas, and the
 * media library + upload (the same pipeline as the admin library: WebP, EXIF stripped, object
 * storage). Everything is tenant-scoped (RLS + explicit filters).
 */
export default class ComposerLibraryController {
    /** `GET /api/v1/composer/pickers/collections?q=` — public collections, title in the request locale. */
    async collections(ctx: HttpContext) {
        const { q } = await ctx.request.validateUsing(pickerValidator, { data: ctx.request.qs() });
        const locale = ctx.i18n.locale;
        const rows = (await currentTrx()
            .from("collections as c")
            .leftJoin("collection_translations as t", (join) => join.on("t.collection_id", "c.id").andOnVal("t.locale", locale))
            .where("c.tenant_id", String(currentTenantId()))
            .where("c.is_public", true)
            .if(q, (query) => query.where((sub) => sub.whereILike("t.title", `%${q}%`).orWhereILike("c.slug", `%${q}%`)))
            .orderBy("c.position", "asc")
            .orderBy("c.id", "asc")
            .limit(30)
            .select("c.id", "c.slug", "t.title")) as Array<{ id: number | string; slug: string; title: string | null }>;
        return { data: rows.map((row) => ({ id: Number(row.id), slug: row.slug, title: row.title ?? row.slug })) };
    }

    /** `GET /api/v1/composer/pickers/categories?q=` — categories, name in the request locale. */
    async categories(ctx: HttpContext) {
        const { q } = await ctx.request.validateUsing(pickerValidator, { data: ctx.request.qs() });
        const locale = ctx.i18n.locale;
        const rows = (await currentTrx()
            .from("product_categories as c")
            .leftJoin("product_category_translations as t", (join) =>
                join.on("t.category_id", "c.id").andOnVal("t.locale", locale),
            )
            .where("c.tenant_id", String(currentTenantId()))
            .if(q, (query) => query.whereILike("t.name", `%${q}%`))
            .orderBy("c.menu_order", "asc")
            .orderBy("c.id", "asc")
            .limit(30)
            .select("c.id", "c.parent_id", "t.slug", "t.name")) as Array<{
            id: number | string;
            parent_id: number | string | null;
            slug: string | null;
            name: string | null;
        }>;
        return {
            data: rows.map((row) => ({
                id: Number(row.id),
                parent_id: row.parent_id === null ? null : Number(row.parent_id),
                slug: row.slug ?? String(row.id),
                name: row.name ?? "",
            })),
        };
    }

    /** `GET /api/v1/composer/samples` — a product and a category the product / listing canvas opens. */
    async samples(ctx: HttpContext) {
        editorOf(ctx);
        const trx = currentTrx();
        const tenant = String(currentTenantId());
        const locale = ctx.i18n.locale;
        const product = (await trx
            .from("products as p")
            .join("product_translations as t", (join) => join.on("t.product_id", "p.id").andOnVal("t.locale", locale))
            .where("p.tenant_id", tenant)
            .where("p.status", "publish")
            .whereNull("p.deleted_at")
            .orderBy("p.featured", "desc")
            .orderBy("p.id", "asc")
            .select("t.slug")
            .first()) as { slug: string } | null;
        const category = (await trx
            .from("product_categories as c")
            .join("product_category_translations as t", (join) => join.on("t.category_id", "c.id").andOnVal("t.locale", locale))
            .where("c.tenant_id", tenant)
            .whereNull("c.parent_id")
            .whereExists((sub) => sub.from("product_categories as k").whereColumn("k.parent_id", "c.id"))
            .orderBy("c.menu_order", "asc")
            .select("t.slug")
            .first()) as { slug: string } | null;
        return {
            data: { product: product ? { slug: product.slug } : null, category: category ? { slug: category.slug } : null },
        };
    }

    /** `GET /api/v1/composer/media` — the shop's media library (same filters as the admin's). */
    async media(ctx: HttpContext) {
        editorOf(ctx);
        return new AdminMediaController().index(ctx);
    }

    /** `POST /api/v1/composer/media` — upload through the shared media pipeline, attributed to the editor. */
    async upload(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const result = await new AdminMediaController().store(ctx);
        const id = (result as { data?: { id?: number } } | undefined)?.data?.id;
        if (typeof id === "number") {
            await Media.query()
                .where("id", id)
                .where("tenant_id", String(currentTenantId()))
                .update({ uploaded_by_user_id: Number(user.id) });
        }
        return result;
    }
}
