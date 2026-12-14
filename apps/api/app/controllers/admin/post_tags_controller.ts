import type { HttpContext } from "@adonisjs/core/http";
import { searchTokens } from "@raayti/links";

import ShopPostTag from "#models/shop_post_tag";
import { assertShopperTextSafe } from "#services/ai/dlp";
import { CacheInvalidation } from "#services/cache_invalidation";
import {
    assertCanDetachTerm,
    auditTaxonomy,
    createTag,
    findTag,
    mergeTag,
    tagPostCounts,
    tagSnapshot,
    updateTag,
} from "#services/posts/post_taxonomy_service";
import { tokenClauses } from "#services/search/fold_sql";
import { currentTenantId } from "#services/tenant_context";
import { adminPostTagsView } from "#table_views/admin/post_tags";
import { toAdminPostTag } from "#transformers/posts_transformer";
import {
    adminPostTagsListValidator,
    createPostTagValidator,
    mergePostTagValidator,
    updatePostTagValidator,
} from "#validators/posts/post_taxonomy_validator";

/**
 * Admin post tags «برچسب‌های نوشته‌ها» (blog spec §3.2.2, §5.5): the list with folded search and
 * post counts, create (idempotent on the folded Persian name), rename, delete and merge.
 */
export default class AdminPostTagsController {
    private async present(tags: ShopPostTag[]) {
        const counts = await tagPostCounts(tags.map((tag) => Number(tag.id)));
        return tags.map((tag) => toAdminPostTag(tag, { postCount: counts.get(Number(tag.id)) ?? 0 }));
    }

    /**
     * `GET /api/v1/admin/post-tags` — TableView (default `name:asc`); `q` matches names in both
     * languages and the slug, folded, every word must match.
     */
    async index(ctx: HttpContext) {
        const parsed = await adminPostTagsListValidator.validate(ctx.request.qs());
        const query = ShopPostTag.query().where("tenant_id", String(currentTenantId())).preload("translations");
        const tokens = parsed.q ? searchTokens(parsed.q) : [];
        if (tokens.length > 0) {
            const match = tokenClauses(
                "(select string_agg(t.name, ' ') from shop_post_tag_translations t where t.tag_id = shop_post_tags.id) || ' ' || shop_post_tags.slug",
                tokens,
            );
            query.whereRaw(match.sql, match.bindings);
        }
        const { data: rows, meta } = await adminPostTagsView.run<ShopPostTag>(query, parsed);
        return { data: await this.present(rows), meta };
    }

    /** `POST /api/v1/admin/post-tags` — 201 with the new tag, or 200 with the one of the same (folded) name. */
    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(createPostTagValidator);
        await assertShopperTextSafe("name", payload.name, undefined, ctx.mcp);
        const { tag, created } = await createTag(ctx, payload);
        if (created) {
            await auditTaxonomy(ctx, "shop_post_tag", "post_tags.create", tag.id, { slug: tag.slug });
            await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        }
        ctx.response.status(created ? 201 : 200);
        return { data: (await this.present([tag]))[0]! };
    }

    /** `PATCH /api/v1/admin/post-tags/{id}` — names and slug; same values = no-op. */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updatePostTagValidator);
        const tag = await findTag(ctx, ctx.params.id, { lock: true });
        await assertShopperTextSafe("name", payload.name, tagSnapshot(tag).name, ctx.mcp);
        const { changes, before, after } = await updateTag(ctx, tag, payload);
        if (changes.size > 0) {
            const pick = (snapshot: typeof before) => Object.fromEntries([...changes].map((key) => [key, snapshot[key]]));
            await auditTaxonomy(ctx, "shop_post_tag", "post_tags.update", tag.id, {
                changes: [...changes],
                before: pick(before),
                after: pick(after),
            });
            await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        }
        return { data: (await this.present([tag]))[0]! };
    }

    /** `DELETE /api/v1/admin/post-tags/{id}` — the tag leaves every post (`posts.publish` while one is live or scheduled). */
    async destroy(ctx: HttpContext) {
        const tag = await findTag(ctx, ctx.params.id, { lock: true });
        const id = Number(tag.id);
        await assertCanDetachTerm(ctx, "tag", id);
        const slug = tag.slug;
        const posts = (await tagPostCounts([id])).get(id) ?? 0;
        await tag.delete();
        await auditTaxonomy(ctx, "shop_post_tag", "post_tags.delete", id, { slug, posts });
        await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        return ctx.response.status(204);
    }

    /**
     * `POST /api/v1/admin/post-tags/{id}/merge` — `{ into_id }`: the posts move over, this tag is
     * deleted (`posts.publish` while a live or scheduled post carries it).
     */
    async merge(ctx: HttpContext) {
        const { into_id: intoId } = await ctx.request.validateUsing(mergePostTagValidator);
        const source = await findTag(ctx, ctx.params.id, { lock: true });
        const sourceId = Number(source.id);
        await assertCanDetachTerm(ctx, "tag", sourceId);
        const slug = source.slug;
        const { into, moved } = await mergeTag(ctx, source, intoId);
        await auditTaxonomy(ctx, "shop_post_tag", "post_tags.merge", sourceId, { slug, into_id: intoId, moved });
        await CacheInvalidation.postTaxonomyChanged(currentTenantId());
        return { data: (await this.present([into]))[0]! };
    }
}
