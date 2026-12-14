import type { HttpContext } from "@adonisjs/core/http";

import { ComposerRuleException, PageFieldException, PageRuleException, StaffRuleException } from "#exceptions/domain_exceptions";
import type ShopPost from "#models/shop_post";
import { assertPostPublishable, publishPostDocument, validateSubmittedPost } from "#services/posts/post_document_service";
import { assertCanPublish, type PostBulkAction } from "#services/posts/post_rules";
import {
    addPostTaxonomy,
    auditPost,
    destroyPost,
    findEditablePost,
    findPost,
    type PostReference,
    restorePost,
    setPostVisible,
    trashPost,
} from "#services/posts/post_service";
import { currentTrx } from "#services/tenant_context";

/**
 * Bulk actions on the admin Posts list (`POST /admin/posts/bulk`, blog spec §3.4). Every post goes
 * through the same service rules as its single-post route, with the same audit row (marked `bulk`),
 * inside its own SAVEPOINT on the request transaction: a refused post rolls back alone and is
 * reported with its error code, the others stay applied, never all-or-nothing. Without
 * `posts.publish` the `publish` / `unpublish` items, and the `trash` / `add_category` / `add_tag`
 * items of live or scheduled posts, are refused per item with `E_FORBIDDEN_CAPABILITY` (§3.2.1, D8).
 */

/** One post's outcome (`AdminPostBulkItem`). */
export interface PostBulkItem {
    id: number;
    ok: boolean;
    /** `false` for an applied no-op (trashing a post already in the trash, tagging a tagged one). */
    changed: boolean;
    code: string | null;
    message: string | null;
    /** The places that still link to the post (`E_POST_REFERENCED` only). */
    references: PostReference[];
    /** The fields a capability refusal names (`E_FORBIDDEN_CAPABILITY` only). */
    fields: string[];
}

const SAVEPOINT = "post_bulk_item";

export interface PostBulkTarget {
    categoryId?: number;
    tagId?: number;
}

/** Publishes the post's current draft (and shows it when hidden): the bulk twin of publish. */
async function publishDraft(ctx: HttpContext, post: ShopPost, actor: number): Promise<boolean> {
    const { document } = await validateSubmittedPost(ctx, post.draft, post.draft);
    assertPostPublishable(ctx, post, document);
    const version = await publishPostDocument(post, document, actor, { source: "publish" });
    if (version) await auditPost(ctx, "posts.publish", post.id, { version: version.number, bulk: true }, actor);
    const shown = await setPostVisible(ctx, post, true, actor);
    if (shown) await auditPost(ctx, "posts.visibility", post.id, { visible: true, bulk: true }, actor);
    return version !== null || shown;
}

/** Runs one post's action under the single-post rules and writes its audit row. */
async function applyOne(ctx: HttpContext, action: PostBulkAction, id: number, actor: number, target: PostBulkTarget) {
    if (action === "publish" || action === "unpublish") assertCanPublish(ctx, [action]);
    if (action === "publish") return publishDraft(ctx, await findEditablePost(ctx, id, { lock: true }), actor);
    const post = await findPost(ctx, id, { lock: true });
    switch (action) {
        case "trash": {
            const changed = await trashPost(ctx, post, actor);
            if (changed) await auditPost(ctx, "posts.trash", post.id, { slug: post.slug, bulk: true }, actor);
            return changed;
        }
        case "restore": {
            const changed = await restorePost(ctx, post, actor);
            if (changed) await auditPost(ctx, "posts.restore", post.id, { slug: post.slug, bulk: true }, actor);
            return changed;
        }
        case "delete": {
            const slug = post.slug;
            await destroyPost(ctx, post);
            await auditPost(ctx, "posts.delete", id, { slug, bulk: true }, actor);
            return true;
        }
        case "unpublish": {
            const changed = await setPostVisible(ctx, post, false, actor);
            if (changed) await auditPost(ctx, "posts.visibility", post.id, { visible: false, bulk: true }, actor);
            return changed;
        }
        case "add_category":
        case "add_tag": {
            const kind = action === "add_category" ? "category" : "tag";
            const targetId = (kind === "category" ? target.categoryId : target.tagId)!;
            const changed = await addPostTaxonomy(ctx, post, kind, targetId, actor);
            if (changed) {
                await auditPost(
                    ctx,
                    "posts.update",
                    post.id,
                    { changes: [kind === "category" ? "category_ids" : "tag_ids"], added: targetId, bulk: true },
                    actor,
                );
            }
            return changed;
        }
        default:
            return false;
    }
}

/** A refusal the single-post route would answer with an error code (rolled back, reported, never thrown). */
function refusal(error: unknown): Omit<PostBulkItem, "id" | "ok" | "changed"> | null {
    if (error instanceof PageRuleException || error instanceof StaffRuleException || error instanceof ComposerRuleException) {
        const meta = error.meta ?? {};
        return {
            code: String(error.code),
            message: error.message,
            references: (meta.references as PostReference[] | undefined) ?? [],
            fields: (meta.fields as string[] | undefined) ?? [],
        };
    }
    if (error instanceof PageFieldException)
        return { code: error.rule, message: error.message, references: [], fields: [error.field] };
    return null;
}

/**
 * Applies `action` to every id (de-duplicated, row locks taken in ascending id order so two bulk
 * requests never deadlock) and returns one item per id in the order given.
 */
export async function runPostBulk(
    ctx: HttpContext,
    action: PostBulkAction,
    ids: readonly number[],
    actor: number,
    target: PostBulkTarget = {},
): Promise<{ items: PostBulkItem[]; changedIds: number[] }> {
    const trx = currentTrx();
    const order = [...new Set(ids)].sort((a, b) => a - b);
    const outcomes = new Map<number, PostBulkItem>();
    for (const id of order) {
        await trx.rawQuery(`SAVEPOINT ${SAVEPOINT}`);
        try {
            const changed = await applyOne(ctx, action, id, actor, target);
            await trx.rawQuery(`RELEASE SAVEPOINT ${SAVEPOINT}`);
            outcomes.set(id, { id, ok: true, changed, code: null, message: null, references: [], fields: [] });
        } catch (error) {
            await trx.rawQuery(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}`);
            const refused = refusal(error);
            if (refused === null) throw error;
            outcomes.set(id, { id, ok: false, changed: false, ...refused });
        }
    }
    const items = ids.filter((id, index) => ids.indexOf(id) === index).map((id) => outcomes.get(id)!);
    return { items, changedIds: order.filter((id) => outcomes.get(id)!.changed) };
}
