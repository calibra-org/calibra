import type { HttpContext } from "@adonisjs/core/http";
import { defaultDesign, linkRefKeys, normalizeDesign, validateDocument } from "@calibra/composer";
import type { DesignDocument } from "@calibra/composer";
import vine from "@vinejs/vine";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import {
    assertRevision,
    changeSummary,
    composableTemplate,
    draftDocument,
    hasUnpublishedChanges,
    loadDraft,
    publishDocument,
    publishedVersion,
    validateSubmitted,
    writeDraft,
} from "#services/composer/design_service";
import { auditComposer, editorOf, requireLock } from "#services/composer/editor_context";
import { refIds, resolveRefs } from "#services/composer/ref_resolver";
import { themeFromBranding } from "#services/composer/theme_projection";
import { untrimmedBody } from "#services/composer/untrimmed_body";
import { loadStorefrontPlacements } from "#services/merchandising/banner_service";
import { toVersionSummary } from "#transformers/composer_transformer";

const revisionField = vine.number().withoutDecimals().min(0);
const saveValidator = vine.compile(vine.object({ base_revision: revisionField, document: vine.any() }));
const baseValidator = vine.compile(vine.object({ base_revision: revisionField }));
const publishValidator = vine.compile(
    vine.object({ base_revision: revisionField, note: vine.string().trim().maxLength(200).optional().nullable() }),
);

/**
 * The private draft (only editors ever see it) and its publish. Reads are open to any valid editor
 * session; every write additionally needs this tab to hold the lock and the caller's
 * `base_revision` to be current (409 `E_COMPOSER_STALE` otherwise), and is validated in full
 * against the template's registry (422 `E_COMPOSER_INVALID` with `{ code, path }` issues).
 */
export default class ComposerDesignController {
    /**
     * `GET /api/v1/composer/design` — the draft (materialized from the default composition and the
     * shop's branding on first use), its revision, the published version, whether they differ, the
     * referenced entities resolved for display, and the legacy banner placements the default banner
     * sections still read.
     */
    async show(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        const design = await loadDraft(template, manifest, shopName, Number(user.id));
        const document = draftDocument(design, manifest);
        const { refs, warnings } = validateDocument(document, manifest);
        const [published, unpublished, resolved, placements] = await Promise.all([
            publishedVersion(design),
            hasUnpublishedChanges(design),
            resolveRefs(refIds(refs), ctx.i18n.locale),
            loadStorefrontPlacements(ctx.i18n.locale, new Date()),
        ]);
        return {
            data: {
                template,
                document,
                revision: design.draftRevision,
                published_version: toVersionSummary(published),
                has_unpublished_changes: unpublished,
                warnings,
                refs: resolved,
                legacy: { placements },
            },
        };
    }

    /**
     * `PUT /api/v1/composer/design` — autosave. Same canonical document as stored → 200 with the
     * unchanged revision, no audit row. Otherwise the revision bumps and the save is audited with a
     * summary (pages touched, theme changed), never the document.
     */
    async update(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { base_revision: baseRevision, document: input } = await ctx.request.validateUsing(saveValidator, {
            data: untrimmedBody(ctx),
        });
        const { template, manifest, shopName } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const design = await loadDraft(template, manifest, shopName, Number(user.id), true);
        assertRevision(ctx, design, baseRevision);
        const before = draftDocument(design, manifest);
        const { document, warnings } = await validateSubmitted(ctx, input, manifest, {
            tolerateMissingLinks: linkRefKeys(before),
        });
        const changed = await writeDraft(design, document, Number(user.id));
        if (changed) {
            await auditComposer(ctx, "composer.draft.save", design.id, {
                revision: design.draftRevision,
                ...changeSummary(before, document),
            });
        }
        return {
            data: {
                document,
                revision: design.draftRevision,
                warnings,
                has_unpublished_changes: await hasUnpublishedChanges(design),
            },
        };
    }

    /** `POST /api/v1/composer/design/discard` — reset the draft to what shoppers see now. */
    async discard(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { base_revision: baseRevision } = await ctx.request.validateUsing(baseValidator);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const design = await loadDraft(template, manifest, shopName, Number(user.id), true);
        assertRevision(ctx, design, baseRevision);
        const published = await publishedVersion(design);
        const target: DesignDocument = published
            ? normalizeDesign(published.document, manifest)
            : defaultDesign(manifest, await themeFromBranding(manifest, shopName));
        const changed = await writeDraft(design, target, Number(user.id));
        if (changed) await auditComposer(ctx, "composer.draft.discard", design.id, { revision: design.draftRevision });
        return {
            data: {
                document: target,
                revision: design.draftRevision,
                warnings: [],
                has_unpublished_changes: await hasUnpublishedChanges(design),
            },
        };
    }

    /**
     * `POST /api/v1/composer/publish` — the draft goes live as a new version (theme projected into
     * the public branding, storefront caches busted). Publishing what is already live is a no-op:
     * 200 with the current version, nothing written.
     */
    async publish(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { base_revision: baseRevision, note } = await ctx.request.validateUsing(publishValidator);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const design = await loadDraft(template, manifest, shopName, Number(user.id), true);
        assertRevision(ctx, design, baseRevision);
        /** Re-validated: a referenced image or collection may have gone since the last save. */
        const draft = draftDocument(design, manifest);
        const { document } = await validateSubmitted(ctx, draft, manifest, { tolerateMissingLinks: linkRefKeys(draft) });
        const version = await publishDocument(design, document, Number(user.id), { source: "publish", note: note ?? null });
        if (!version) {
            const current = await publishedVersion(design);
            if (!current) throw new ComposerRuleException("E_COMPOSER_STALE", "Nothing to publish.", 409);
            return { data: { version: toVersionSummary(current)!, created: false } };
        }
        await auditComposer(ctx, "composer.publish", design.id, { version: version.number, revision: design.draftRevision });
        ctx.response.status(201);
        return { data: { version: toVersionSummary(version)!, created: true } };
    }
}
