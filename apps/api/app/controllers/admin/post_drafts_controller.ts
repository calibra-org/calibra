import type { HttpContext } from "@adonisjs/core/http";
import { diffPostBlocks, type PostDocument } from "@raayti/composer/post";

import type ShopPost from "#models/shop_post";
import ShopPostVersion from "#models/shop_post_version";
import { assertShopperTextsSafe } from "#services/ai/dlp";
import { CacheInvalidation } from "#services/cache_invalidation";
import { untrimmedBody } from "#services/composer/untrimmed_body";
import {
    assertPostPublishable,
    assertPostRevision,
    clearPostSchedule,
    draftTitles,
    findPostVersion,
    livePostVersion,
    nextDraftTitles,
    parsePublishAt,
    publishPostDocument,
    validateSubmittedPost,
    writePostDraft,
} from "#services/posts/post_document_service";
import { adminPostDetail } from "#services/posts/post_payloads";
import { mintPostPreviewToken, postPreviewUrl } from "#services/posts/post_preview";
import { postVersionNotFound } from "#services/posts/post_rules";
import { auditPost, authorNames, findEditablePost, findPost, setPostVisible } from "#services/posts/post_service";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { adminPostVersionsView } from "#table_views/admin/post_versions";
import { toAdminPostVersion, toAdminPostVersionSummary } from "#transformers/posts_transformer";
import {
    adminPostVersionsListValidator,
    postBaseRevisionValidator,
    postDraftValidator,
    postPublishValidator,
    postVersionCompareValidator,
    postVisibilityValidator,
} from "#validators/posts/post_validator";

function actorOf(ctx: HttpContext): number {
    return Number(ctx.auth.getUserOrFail().id);
}

const tenant = () => String(currentTenantId());

/** Display names of the members who published `versions`. */
async function publishersOf(versions: ShopPostVersion[]): Promise<Map<number, string>> {
    return authorNames(versions.map((version) => (version.publishedBy === null ? null : Number(version.publishedBy))));
}

/**
 * The body side of admin Posts (blog spec §3.2.2, D5, D6): the draft autosave (body + titles, the
 * only title writer), discard, publish and schedule, visibility, versions with the block diff,
 * restore, and the preview link. Publish, unschedule, visibility and restore are `posts.publish`
 * routes (refused for staff and for every AI connection by the route gate); the rest is
 * `content.manage`. A trashed post answers 409 `E_POST_TRASHED`.
 */
export default class AdminPostDraftsController {
    /**
     * `PUT /api/v1/admin/posts/{id}/draft` — `{ base_revision, document, title? }`. The same body and
     * titles are a no-op (revision kept, no audit: autosave is never audited); a stale revision is
     * 409 `E_POST_STALE` with the current revision and who wrote it.
     */
    async draft(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(postDraftValidator, { data: untrimmedBody(ctx) });
        const post = await findEditablePost(ctx, ctx.params.id, { lock: true });
        await assertPostRevision(ctx, post, payload.base_revision);
        const { document, warnings } = await validateSubmittedPost(ctx, payload.document, post.draft);
        const before = draftTitles(post);
        const titles = nextDraftTitles(ctx, post, payload.title);
        await assertShopperTextsSafe([{ field: "title", value: titles, previous: before }], ctx.mcp);
        const changed = await writePostDraft(post, document, titles, actorOf(ctx));
        return {
            data: {
                revision: post.draftRevision,
                hash: post.draftHash,
                saved_at: post.draftSavedAt?.toUTC().toISO() ?? null,
                changed,
                document,
                title: titles.en ? { fa: titles.fa, en: titles.en } : { fa: titles.fa },
                slug: post.slug,
                has_unpublished_changes: post.hasUnpublishedChanges,
                warnings,
            },
        };
    }

    /**
     * `POST /api/v1/admin/posts/{id}/draft/discard` — `{ base_revision }`: the draft body and titles
     * go back to the live version's (a post never published keeps its draft). Audited
     * `posts.draft_discard` when it changed anything.
     */
    async discard(ctx: HttpContext) {
        const { base_revision: baseRevision } = await ctx.request.validateUsing(postBaseRevisionValidator);
        const post = await findEditablePost(ctx, ctx.params.id, { lock: true });
        await assertPostRevision(ctx, post, baseRevision);
        const live = await livePostVersion(post);
        const actor = actorOf(ctx);
        if (live) {
            const titles = { fa: live.titleFa ?? "", en: live.titleEn ?? null };
            if (await writePostDraft(post, live.document, titles, actor)) {
                await auditPost(ctx, "posts.draft_discard", post.id, { revision: post.draftRevision }, actor);
            }
        }
        return { data: await adminPostDetail(post) };
    }

    /**
     * `POST /api/v1/admin/posts/{id}/publish` — `{ base_revision, note?, publish_at? }` (`posts.publish`).
     * The draft goes live as a new version (an identical republish writes nothing); the first publish
     * shows the post. `publish_at` schedules the current body instead (a future instant with an
     * offset, at most a year ahead). Refused without a Persian title or with an empty body.
     */
    async publish(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(postPublishValidator);
        const post = await findEditablePost(ctx, ctx.params.id, { lock: true });
        await assertPostRevision(ctx, post, payload.base_revision);
        const { document } = await validateSubmittedPost(ctx, post.draft, post.draft);
        assertPostPublishable(ctx, post, document);
        const actor = actorOf(ctx);

        if (payload.publish_at) {
            const when = parsePublishAt(ctx, payload.publish_at);
            post.scheduledPublishAt = when;
            post.scheduledDocument = document;
            post.scheduledTitles = draftTitles(post);
            post.scheduledBy = actor;
            post.updatedBy = actor;
            await post.save();
            await auditPost(
                ctx,
                "posts.schedule",
                post.id,
                { publish_at: when.toISO(), from_revision: post.draftRevision },
                actor,
            );
            return { data: { post: await adminPostDetail(post), version: null } };
        }

        const { version, shown } = await publishPostDocument(post, document, actor, {
            source: "publish",
            note: payload.note ?? null,
        });
        if (version) {
            await auditPost(
                ctx,
                "posts.publish",
                post.id,
                { version: version.number, from_revision: post.draftRevision, source: "publish" },
                actor,
            );
        } else if (shown) {
            await auditPost(ctx, "posts.visibility", post.id, { visible: true }, actor);
        }
        const current = version ?? (await livePostVersion(post));
        const publishers = current ? await publishersOf([current]) : new Map<number, string>();
        return {
            data: {
                post: await adminPostDetail(post),
                version: current ? toAdminPostVersionSummary(current, publishers, Number(post.publishedVersionId)) : null,
            },
        };
    }

    /** `DELETE /api/v1/admin/posts/{id}/schedule` (`posts.publish`) — cancel a scheduled publish. */
    async unschedule(ctx: HttpContext) {
        const post = await findEditablePost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (clearPostSchedule(post)) {
            post.updatedBy = actor;
            await post.save();
            await auditPost(ctx, "posts.unschedule", post.id, {}, actor);
        }
        return { data: await adminPostDetail(post) };
    }

    /**
     * `POST /api/v1/admin/posts/{id}/visibility` — `{ visible }` (`posts.publish`). Showing a post
     * never published is 409 `E_POST_NEVER_PUBLISHED`; the same value is a no-op.
     */
    async visibility(ctx: HttpContext) {
        const { visible } = await ctx.request.validateUsing(postVisibilityValidator);
        const post = await findPost(ctx, ctx.params.id, { lock: true });
        const actor = actorOf(ctx);
        if (await setPostVisible(ctx, post, visible, actor)) {
            await auditPost(ctx, "posts.visibility", post.id, { visible }, actor);
            await CacheInvalidation.postsChanged(currentTenantId(), [Number(post.id)], {
                linkAffecting: true,
                taxonomyAffecting: true,
            });
        }
        return { data: await adminPostDetail(post) };
    }

    /** `GET /api/v1/admin/posts/{id}/versions` — paginated, newest first. */
    async versions(ctx: HttpContext) {
        const parsed = await adminPostVersionsListValidator.validate(ctx.request.qs());
        const post = await findPost(ctx, ctx.params.id);
        const builder = ShopPostVersion.query()
            .where("post_id", String(post.id))
            .where("tenant_id", tenant())
            .select("id", "post_id", "number", "source", "restored_from_id", "note", "title_fa", "title_en", "published_by")
            .select("reading_minutes", "word_count", "created_at");
        const { data: rows, meta } = await adminPostVersionsView.run<ShopPostVersion>(builder, parsed);
        const publishers = await publishersOf(rows);
        const current = post.publishedVersionId === null ? null : Number(post.publishedVersionId);
        return { data: rows.map((row) => toAdminPostVersionSummary(row, publishers, current)), meta };
    }

    private async findVersion(ctx: HttpContext, post: ShopPost, raw: unknown): Promise<ShopPostVersion> {
        const version = await findPostVersion(post, raw);
        if (!version) throw postVersionNotFound(ctx);
        return version;
    }

    /**
     * `GET /api/v1/admin/posts/{id}/versions/{versionId}?compare=draft|live|<versionId>` — one version
     * with its body and the block diff from it to the compared body (default: the current draft).
     */
    async version(ctx: HttpContext) {
        const { compare = "draft" } = await postVersionCompareValidator.validate(ctx.request.qs());
        const post = await findPost(ctx, ctx.params.id);
        const version = await this.findVersion(ctx, post, ctx.params.versionId);
        let against: "draft" | "live" | number;
        let other: PostDocument | null;
        if (compare === "draft") {
            against = "draft";
            other = post.draft;
        } else if (compare === "live") {
            against = "live";
            other = (await livePostVersion(post))?.document ?? null;
        } else {
            const target = await this.findVersion(ctx, post, compare);
            against = Number(target.id);
            other = target.document;
        }
        const publishers = await publishersOf([version]);
        const current = post.publishedVersionId === null ? null : Number(post.publishedVersionId);
        return {
            data: toAdminPostVersion(version, publishers, current, { against, diff: diffPostBlocks(version.document, other) }),
        };
    }

    /**
     * `POST /api/v1/admin/posts/{id}/versions/{versionId}/restore` — `{ base_revision }`
     * (`posts.publish`): the version's body and titles become the draft and go live as a new
     * `restore` version.
     */
    async restore(ctx: HttpContext) {
        const { base_revision: baseRevision } = await ctx.request.validateUsing(postBaseRevisionValidator);
        const post = await findEditablePost(ctx, ctx.params.id, { lock: true });
        await assertPostRevision(ctx, post, baseRevision);
        const source = await this.findVersion(ctx, post, ctx.params.versionId);
        const { document } = await validateSubmittedPost(ctx, source.document, source.document);
        const actor = actorOf(ctx);
        await writePostDraft(post, document, { fa: source.titleFa ?? "", en: source.titleEn ?? null }, actor);
        assertPostPublishable(ctx, post, document);
        const version = (
            await publishPostDocument(post, document, actor, {
                source: "restore",
                restoredFromId: Number(source.id),
            })
        ).version!;
        await auditPost(ctx, "posts.restore_version", post.id, { version: version.number, restored_from: source.number }, actor);
        const publishers = await publishersOf([version]);
        return {
            data: {
                post: await adminPostDetail(post),
                version: toAdminPostVersionSummary(version, publishers, Number(version.id)),
            },
        };
    }

    /**
     * `POST /api/v1/admin/posts/{id}/preview-token` — a 30-minute link that opens the post's draft
     * on the storefront (blog spec §3.8). 409 `E_POST_PREVIEW_UNAVAILABLE` when the API has no secret
     * shared with the storefront.
     */
    async previewToken(ctx: HttpContext) {
        const post = await findEditablePost(ctx, ctx.params.id);
        const shop = await resolveTenantByRef(tenant());
        const { token, expiresAt } = mintPostPreviewToken(ctx, currentTenantId(), Number(post.id));
        ctx.response.header("Cache-Control", "no-store");
        return {
            data: {
                url: postPreviewUrl(shop!.slug, Number(post.id), token),
                expires_at: new Date(expiresAt * 1000).toISOString(),
            },
        };
    }
}
