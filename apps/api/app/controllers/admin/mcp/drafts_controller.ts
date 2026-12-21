import type { HttpContext } from "@adonisjs/core/http";
import { linkRefKeys } from "@raayti/composer";
import vine from "@vinejs/vine";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import { assertDraftTextsSafe, assertNoNewExternalLinks } from "#services/ai/draft_guard";
import { assertPostDraftSafe } from "#services/ai/draft_guard_post";
import {
    assertRevision,
    changeSummary,
    composableTemplate,
    draftDocument,
    hasUnpublishedChanges,
    loadDraft,
    validateSubmitted,
    writeDraft,
} from "#services/composer/design_service";
import { auditComposer } from "#services/composer/editor_context";
import { type LockHolder, liveLockHolder } from "#services/composer/lock_service";
import { untrimmedBody } from "#services/composer/untrimmed_body";
import {
    assertPageRevision,
    pageDraftDocument,
    siteSectionIds,
    validateSubmittedPage,
    writePageDraft,
} from "#services/pages/page_design_service";
import {
    auditPage,
    findEditablePage,
    hasUnpublishedChanges as pageHasUnpublishedChanges,
    liveHashes,
} from "#services/pages/page_service";
import {
    assertPostRevision,
    draftTitles,
    nextDraftTitles,
    validateSubmittedPost,
    writePostDraft,
} from "#services/posts/post_document_service";
import { auditPost, findEditablePost } from "#services/posts/post_service";

const draftWriteValidator = vine.compile(
    vine.object({ base_revision: vine.number().withoutDecimals().min(0), document: vine.any() }),
);

/** A post draft write: the body, and optionally the draft titles (draft content, blog spec D6). */
const postDraftWriteValidator = vine.compile(
    vine.object({
        base_revision: vine.number().withoutDecimals().min(0),
        document: vine.any(),
        title: vine
            .object({
                fa: vine.string().maxLength(200).optional().nullable(),
                en: vine.string().maxLength(200).optional().nullable(),
            })
            .optional(),
    }),
);

/** `{ fa, en? }` (the English title only when it has text). */
function titlePayload(titles: { fa: string; en: string | null }): { fa: string; en?: string } {
    return titles.en ? { fa: titles.fa, en: titles.en } : { fa: titles.fa };
}

/** 423 `E_COMPOSER_LOCKED` with the editor's name: a person is editing, so the AI app waits. */
function locked(ctx: HttpContext, holder: LockHolder): never {
    throw new ComposerRuleException(
        "E_COMPOSER_LOCKED",
        ctx.i18n.t("messages.errors.composer.locked", { name: holder.name }, "Someone is editing the design right now."),
        423,
        { holder },
    );
}

/**
 * The storefront design, content-page and blog-post **drafts** for `draft_get` / `draft_update`
 * (`docs/mcp.md` §4.7, §5.7; blog spec §3.2). Grant requests only (`mcp: "only"`). A write goes through the same validation as the
 * editor's autosave (`@raayti/composer`, `base_revision`), plus the grant checks: no new external
 * link, DLP on added text, and never while a person holds the live editor lock (423
 * `E_COMPOSER_LOCKED`). Nothing here publishes: a person publishes in the editor.
 */
export default class AdminMcpDraftsController {
    /** `GET /api/v1/admin/mcp/drafts/design` — the design draft, its revision and who is editing. */
    async showDesign(ctx: HttpContext) {
        const actorId = Number(ctx.auth.getUserOrFail().id);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        const design = await loadDraft(template, manifest, shopName, actorId);
        const holder = await liveLockHolder(template);
        return {
            data: {
                template,
                revision: design.draftRevision,
                document: draftDocument(design, manifest),
                has_unpublished_changes: await hasUnpublishedChanges(design),
                locked_by: holder?.name ?? null,
            },
        };
    }

    /** `PUT /api/v1/admin/mcp/drafts/design` — `{ base_revision, document }`: save the design draft. */
    async updateDesign(ctx: HttpContext) {
        const actorId = Number(ctx.auth.getUserOrFail().id);
        const { base_revision: baseRevision, document: input } = await ctx.request.validateUsing(draftWriteValidator, {
            data: untrimmedBody(ctx),
        });
        const { template, manifest, shopName } = await composableTemplate(ctx);
        const holder = await liveLockHolder(template);
        if (holder) locked(ctx, holder);
        const design = await loadDraft(template, manifest, shopName, actorId, true);
        assertRevision(ctx, design, baseRevision);
        const before = draftDocument(design, manifest);
        const { document, warnings } = await validateSubmitted(ctx, input, manifest, {
            tolerateMissingLinks: linkRefKeys(before),
        });
        assertNoNewExternalLinks("document", document, before, ctx.mcp);
        await assertDraftTextsSafe("document", document, before, ctx.mcp);
        const changed = changeSummary(before, document);
        if (await writeDraft(design, document, actorId)) {
            await auditComposer(ctx, "composer.draft.save", design.id, { revision: design.draftRevision, ...changed }, actorId);
        }
        return {
            data: {
                revision: design.draftRevision,
                changed,
                has_unpublished_changes: await hasUnpublishedChanges(design),
                warnings,
            },
        };
    }

    /** `GET /api/v1/admin/mcp/drafts/pages/:id` — a content page's draft. */
    async showPage(ctx: HttpContext) {
        const { template, manifest } = await composableTemplate(ctx);
        const page = await findEditablePage(ctx, ctx.params.id);
        const liveHash = (await liveHashes([page])).get(Number(page.id)) ?? null;
        const holder = await liveLockHolder(template);
        return {
            data: {
                page_id: Number(page.id),
                revision: page.draftRevision,
                document: pageDraftDocument(page, manifest),
                has_unpublished_changes: pageHasUnpublishedChanges(page, liveHash),
                locked_by: holder?.name ?? null,
            },
        };
    }

    /** `PUT /api/v1/admin/mcp/drafts/pages/:id` — `{ base_revision, document }`: save a page draft. */
    async updatePage(ctx: HttpContext) {
        const actorId = Number(ctx.auth.getUserOrFail().id);
        const { base_revision: baseRevision, document: input } = await ctx.request.validateUsing(draftWriteValidator, {
            data: untrimmedBody(ctx),
        });
        const { template, manifest, shopName } = await composableTemplate(ctx);
        const holder = await liveLockHolder(template);
        if (holder) locked(ctx, holder);
        const page = await findEditablePage(ctx, ctx.params.id, { lock: true });
        assertPageRevision(ctx, page, baseRevision);
        const stored = pageDraftDocument(page, manifest);
        const { document, warnings } = await validateSubmittedPage(ctx, input, manifest, {
            reservedIds: await siteSectionIds(template, manifest, shopName, actorId),
            stored,
        });
        assertNoNewExternalLinks("document", document, stored, ctx.mcp);
        await assertDraftTextsSafe("document", document, stored, ctx.mcp);
        const changed = await writePageDraft(page, document, actorId);
        if (changed) await auditPage(ctx, "composer.page.save", page.id, { revision: page.draftRevision }, actorId);
        const liveHash = (await liveHashes([page])).get(Number(page.id)) ?? null;
        return {
            data: {
                revision: page.draftRevision,
                changed,
                has_unpublished_changes: pageHasUnpublishedChanges(page, liveHash),
                warnings,
            },
        };
    }

    /**
     * `GET /api/v1/admin/mcp/drafts/posts/:id` — a blog post's draft body, titles and revision. A
     * trashed post is 409 `E_POST_TRASHED`.
     */
    async showPost(ctx: HttpContext) {
        const post = await findEditablePost(ctx, ctx.params.id);
        return {
            data: {
                post_id: Number(post.id),
                revision: post.draftRevision,
                document: post.draft,
                title: titlePayload(draftTitles(post)),
                has_unpublished_changes: post.hasUnpublishedChanges,
            },
        };
    }

    /**
     * `PUT /api/v1/admin/mcp/drafts/posts/:id` — `{ base_revision, document, title? }`: the same
     * pipeline as the dashboard's draft autosave (`E_POST_STALE` on 409, `E_POST_INVALID`, 413), plus
     * the grant checks: no new external link and DLP on added text and changed titles. Never
     * publishes: a person publishes in the dashboard. Audited `posts.draft_save` when it changed
     * anything (the dashboard's own autosave is not audited; a grant write always is).
     */
    async updatePost(ctx: HttpContext) {
        const actorId = Number(ctx.auth.getUserOrFail().id);
        const payload = await ctx.request.validateUsing(postDraftWriteValidator, { data: untrimmedBody(ctx) });
        const post = await findEditablePost(ctx, ctx.params.id, { lock: true });
        await assertPostRevision(ctx, post, payload.base_revision);
        const { document, warnings } = await validateSubmittedPost(ctx, payload.document, post.draft);
        const before = draftTitles(post);
        const titles = nextDraftTitles(ctx, post, payload.title);
        await assertPostDraftSafe({ document, title: titles }, { document: post.draft, title: before }, ctx.mcp);
        const changed = await writePostDraft(post, document, titles, actorId);
        if (changed) await auditPost(ctx, "posts.draft_save", post.id, { revision: post.draftRevision }, actorId);
        return {
            data: {
                revision: post.draftRevision,
                changed,
                title: titlePayload(titles),
                has_unpublished_changes: post.hasUnpublishedChanges,
                warnings,
            },
        };
    }
}
