import type { HttpContext } from "@adonisjs/core/http";
import { postSlugPath } from "@raayti/composer/post";
import { searchTokens } from "@raayti/links";

import { withoutField } from "#lib/table_view/without_field";
import ShopPost from "#models/shop_post";
import ShopPostComment, { type PostCommentStatus } from "#models/shop_post_comment";
import type ShopPostTranslation from "#models/shop_post_translation";
import { commentNotFound, commentNotShopReply, type CommentBulkAction } from "#services/posts/comment_rules";
import { destroyComment, editShopReply, moderateComment, replyAsShop } from "#services/posts/post_comments";
import { tokenClauses } from "#services/search/fold_sql";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { adminPostCommentsView } from "#table_views/admin/post_comments";
import { type AdminCommentPost, toAdminComment } from "#transformers/post_comment_transformer";
import {
    adminPostCommentsListValidator,
    commentBulkValidator,
    replyCommentValidator,
    updateCommentValidator,
} from "#validators/posts/post_comment_validator";

const tenant = () => String(currentTenantId());

type CommentQuery = ReturnType<typeof ShopPostComment.query>;

/** The bulk action's target status (`delete` has none). */
const BULK_STATUS: Record<Exclude<CommentBulkAction, "delete">, PostCommentStatus> = {
    approve: "approved",
    reject: "rejected",
    spam: "spam",
};

/** An excerpt of a comment body for one line of a list (≤ 140 characters). */
function excerpt(body: string): string {
    const flat = body.replace(/\s+/g, " ").trim();
    const chars = [...flat];
    return chars.length > 140 ? `${chars.slice(0, 139).join("")}…` : flat;
}

/** Narrows a list query by the folded search over the body and the author name (every word must match). */
function applySearch(query: CommentQuery, q: string | undefined): void {
    const tokens = q ? searchTokens(q) : [];
    if (tokens.length === 0) return;
    const match = tokenClauses("shop_post_comments.body || ' ' || shop_post_comments.author_name", tokens);
    query.whereRaw(match.sql, match.bindings);
}

/** The posts of `ids` as moderation rows name them (Persian draft title, else the slug). */
async function postsOf(ids: number[]): Promise<Map<number, AdminCommentPost>> {
    const out = new Map<number, AdminCommentPost>();
    if (ids.length === 0) return out;
    const posts = await ShopPost.query()
        .where("tenant_id", tenant())
        .whereIn("id", [...new Set(ids)])
        .preload("translations");
    for (const post of posts) {
        const fa = (post.translations as ShopPostTranslation[]).find((row) => row.locale === "fa");
        out.set(Number(post.id), {
            id: Number(post.id),
            title: fa?.title?.trim() || post.slug,
            slug: post.slug,
            url_path: postSlugPath(post.slug),
            comments_enabled: post.commentsEnabled,
        });
    }
    return out;
}

/** `AdminPostComment` rows: each with its post, reply count and (for a reply) its thread's excerpt. */
async function adminRows(rows: ShopPostComment[]) {
    const posts = await postsOf(rows.map((row) => Number(row.postId)));
    const ids = rows.map((row) => Number(row.id));
    const parentIds = rows.filter((row) => row.parentId !== null).map((row) => Number(row.parentId));
    const trx = currentTrx();
    const replyCounts = new Map<number, number>();
    if (ids.length > 0) {
        const counted = (await trx
            .from("shop_post_comments")
            .where("tenant_id", tenant())
            .whereIn("parent_id", ids)
            .groupBy("parent_id")
            .select("parent_id")
            .count("* as total")) as Array<{ parent_id: number | string; total: number | string }>;
        for (const row of counted) replyCounts.set(Number(row.parent_id), Number(row.total));
    }
    const parents = new Map<number, string>();
    if (parentIds.length > 0) {
        const found = (await trx
            .from("shop_post_comments")
            .where("tenant_id", tenant())
            .whereIn("id", [...new Set(parentIds)])
            .select("id", "body")) as Array<{ id: number | string; body: string }>;
        for (const row of found) parents.set(Number(row.id), excerpt(row.body));
    }
    return rows.map((row) =>
        toAdminComment(row, {
            post: posts.get(Number(row.postId)) ?? null,
            replyCount: replyCounts.get(Number(row.id)) ?? 0,
            parentExcerpt: row.parentId === null ? null : (parents.get(Number(row.parentId)) ?? null),
        }),
    );
}

/**
 * Admin blog comments «دیدگاه‌ها»: the moderation queue with status counts, one comment with its
 * thread, moderation (one or in bulk), delete, the shop's reply and its edits. Staff and up
 * (`content.manage`); every route stays in the dashboard (never reachable over MCP in v1).
 */
export default class AdminPostCommentsController {
    /**
     * `GET /api/v1/admin/post-comments` — TableView list (status tabs are a `status` filter, a post
     * scope a `post_id` filter) plus `q`, the folded search over the text and the author name.
     */
    async index(ctx: HttpContext) {
        const parsed = await adminPostCommentsListValidator.validate(ctx.request.qs());
        const query = ShopPostComment.query().where("tenant_id", tenant());
        applySearch(query, parsed.q);
        const { data: rows, meta } = await adminPostCommentsView.run<ShopPostComment>(query, parsed);
        return { data: await adminRows(rows), meta };
    }

    /**
     * `GET /api/v1/admin/post-comments/counts` — comments per status in one `GROUP BY`, with the
     * list's filters and search; a `status` filter is ignored (the buckets are the statuses).
     */
    async counts(ctx: HttpContext) {
        const parsed = await adminPostCommentsListValidator.validate(ctx.request.qs());
        const query = ShopPostComment.query().where("tenant_id", tenant());
        applySearch(query, parsed.q);
        const builder = adminPostCommentsView.applyFilters(query, withoutField(parsed, "status"));
        const rows = (await builder.groupBy("status").select("status").count("* as count").pojo()) as Array<{
            status: string;
            count: string | number;
        }>;
        const counts = { any: 0, pending: 0, approved: 0, rejected: 0, spam: 0 };
        for (const row of rows) {
            const n = Number(row.count);
            if (row.status in counts) counts[row.status as keyof typeof counts] = n;
            counts.any += n;
        }
        return { data: counts };
    }

    /** `GET /api/v1/admin/post-comments/{id}` — the comment, its thread (root + every reply) and its post. */
    async show(ctx: HttpContext) {
        const comment = await this.find(ctx);
        const rootId = comment.parentId === null ? Number(comment.id) : Number(comment.parentId);
        const thread = await ShopPostComment.query()
            .where("tenant_id", tenant())
            .where((scope) => scope.where("id", rootId).orWhere("parent_id", rootId))
            .orderByRaw("parent_id IS NOT NULL")
            .orderBy("created_at", "asc")
            .orderBy("id", "asc");
        const [row] = await adminRows([comment]);
        return { data: { ...row, thread: await adminRows(thread) } };
    }

    /**
     * `PATCH /api/v1/admin/post-comments/{id}` — `{ status }` moderates; `{ body }` edits the text of
     * a shop reply (a shopper's words are never rewritten: 422). The same values are a no-op.
     */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(updateCommentValidator);
        const comment = await this.find(ctx);
        if (payload.body !== undefined) {
            if (!comment.isShopReply) throw commentNotShopReply(ctx);
            await editShopReply(ctx, comment, payload.body);
        }
        if (payload.status !== undefined) await moderateComment(ctx, comment, payload.status);
        const [row] = await adminRows([comment]);
        return { data: row };
    }

    /** `DELETE /api/v1/admin/post-comments/{id}` — deletes it (and its replies) for good. */
    async destroy(ctx: HttpContext) {
        await destroyComment(ctx, await this.find(ctx));
        return ctx.response.status(204);
    }

    /**
     * `POST /api/v1/admin/post-comments/{id}/reply` — the shop's public reply under the comment's
     * thread, published at once (a pending thread root is approved first).
     */
    async reply(ctx: HttpContext) {
        const { body } = await ctx.request.validateUsing(replyCommentValidator);
        const comment = await this.find(ctx);
        const reply = await replyAsShop(ctx, comment, ctx.auth.getUserOrFail(), body);
        ctx.response.status(201);
        const [row] = await adminRows([reply]);
        return { data: row };
    }

    /**
     * `POST /api/v1/admin/post-comments/bulk` — `{ action, ids }`: approve / reject / spam / delete.
     * Each comment runs its single-comment rules; an id that is not this shop's is reported
     * `ok: false` (`E_COMMENT_NOT_FOUND`), never all-or-nothing. A comment already in the target
     * status is `ok: true, changed: false`.
     */
    async bulk(ctx: HttpContext) {
        const { action, ids } = await ctx.request.validateUsing(commentBulkValidator);
        const rows = await ShopPostComment.query().where("tenant_id", tenant()).whereIn("id", ids);
        const byId = new Map(rows.map((row) => [Number(row.id), row]));
        const results: Array<{ id: number; ok: boolean; changed: boolean; code?: string }> = [];
        for (const id of ids) {
            const comment = byId.get(id);
            if (!comment) {
                results.push({ id, ok: false, changed: false, code: "E_COMMENT_NOT_FOUND" });
                continue;
            }
            if (action === "delete") {
                /** A reply deleted with its thread root earlier in this batch is already gone. */
                const exists = await ShopPostComment.query().where("id", id).first();
                if (exists) await destroyComment(ctx, exists);
                results.push({ id, ok: true, changed: exists !== null });
                continue;
            }
            const changed = await moderateComment(ctx, comment, BULK_STATUS[action]);
            results.push({ id, ok: true, changed });
        }
        const succeeded = results.filter((item) => item.ok).length;
        return { data: { action, results, succeeded, failed: results.length - succeeded } };
    }

    private async find(ctx: HttpContext): Promise<ShopPostComment> {
        const id = Number(ctx.params.id);
        const comment = Number.isInteger(id)
            ? await ShopPostComment.query().where("tenant_id", tenant()).where("id", id).first()
            : null;
        if (!comment) throw commentNotFound(ctx);
        return comment;
    }
}
