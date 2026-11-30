import type { HttpContext } from "@adonisjs/core/http";
import { normalizeDesign, validateDocument } from "@calibra/composer";
import vine from "@vinejs/vine";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import StorefrontDesignVersion from "#models/storefront_design_version";
import User from "#models/user";
import {
    assertRevision,
    composableTemplate,
    loadDraft,
    publishDocument,
    validateSubmitted,
    writeDraft,
} from "#services/composer/design_service";
import { auditComposer, editorOf, requireLock } from "#services/composer/editor_context";
import { resolveRefs } from "#services/composer/ref_resolver";
import { deletedAdminsById } from "#services/deleted_admins";
import { currentTenantId } from "#services/tenant_context";
import { composerVersionsView } from "#table_views/composer/design_versions";
import { toDesignVersion, toVersionSummary } from "#transformers/composer_transformer";

const listValidator = composerVersionsView.compileStrict({ defaultLimit: 20, maxLimit: 100 });
const restoreValidator = vine.compile(vine.object({ base_revision: vine.number().withoutDecimals().min(0) }));

async function publishersOf(
    versions: StorefrontDesignVersion[],
): Promise<Map<number, Pick<User, "id" | "displayName" | "email">>> {
    const ids = [
        ...new Set(
            versions
                .map((v) => v.publishedBy)
                .filter((id) => id !== null)
                .map(Number),
        ),
    ];
    const users = ids.length ? await User.query().whereIn("id", ids) : [];
    const byId = new Map<number, Pick<User, "id" | "displayName" | "email">>(users.map((user) => [Number(user.id), user]));
    const deleted = await deletedAdminsById(ids.filter((id) => !byId.has(id)));
    for (const [id, user] of deleted) byId.set(id, user);
    return byId;
}

/**
 * Published versions of the shop's design: the list, one version's document (session-gated preview),
 * and the one-click rollback, which publishes a copy as a NEW version and resets the draft to it.
 */
export default class ComposerVersionsController {
    /** `GET /api/v1/composer/versions` — paginated, newest first. */
    async index(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const parsed = await listValidator.validate(ctx.request.qs());
        const { template, manifest, shopName } = await composableTemplate(ctx);
        const design = await loadDraft(template, manifest, shopName, Number(user.id));
        const builder = StorefrontDesignVersion.query()
            .where("template_key", template)
            .where("tenant_id", String(currentTenantId()));
        const { data: rows, meta } = await composerVersionsView.run<StorefrontDesignVersion>(builder, parsed);
        const publishers = await publishersOf(rows);
        const current = design.publishedVersionId === null ? null : Number(design.publishedVersionId);
        return { data: rows.map((row) => toDesignVersion(row, publishers, current)), meta };
    }

    private async find(ctx: HttpContext, template: string): Promise<StorefrontDesignVersion> {
        const id = Number(ctx.params.id);
        const version = Number.isSafeInteger(id)
            ? await StorefrontDesignVersion.query()
                  .where("id", id)
                  .where("template_key", template)
                  .where("tenant_id", String(currentTenantId()))
                  .first()
            : null;
        if (!version) {
            throw new ComposerRuleException(
                "E_NOT_FOUND",
                ctx.i18n.t("messages.errors.composer.version_not_found", {}, "Version not found."),
                404,
            );
        }
        return version;
    }

    /**
     * `GET /api/v1/composer/versions/:id` — one version with its document and its references resolved
     * for the request locale (the editor's read-only preview renders it like the draft).
     */
    async show(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        const design = await loadDraft(template, manifest, shopName, Number(user.id));
        const version = await this.find(ctx, template);
        const publishers = await publishersOf([version]);
        const current = design.publishedVersionId === null ? null : Number(design.publishedVersionId);
        const document = normalizeDesign(version.document, manifest);
        const { refs } = validateDocument(document, manifest);
        const unique = (list: { id: number }[]) => [...new Set(list.map((ref) => ref.id))];
        const resolved = await resolveRefs(
            { media: unique(refs.media), collections: unique(refs.collections), categories: unique(refs.categories) },
            ctx.i18n.locale,
        );
        return {
            data: { ...toDesignVersion(version, publishers, current), document, refs: resolved },
        };
    }

    /** `POST /api/v1/composer/versions/:id/restore` — publish a copy of an old version, reset the draft. */
    async restore(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { base_revision: baseRevision } = await ctx.request.validateUsing(restoreValidator);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const design = await loadDraft(template, manifest, shopName, Number(user.id), true);
        assertRevision(ctx, design, baseRevision);
        const source = await this.find(ctx, template);
        /**
         * Re-validated like a publish: a version can name media, collections or categories deleted
         * since, or break a rule the manifest has tightened. Normalizing first drops what the
         * current registry no longer knows; anything still invalid is a 422 with its issues.
         */
        const { document } = await validateSubmitted(ctx, normalizeDesign(source.document, manifest), manifest);
        const version = (await publishDocument(design, document, Number(user.id), {
            source: "restore",
            restoredFromId: Number(source.id),
        }))!;
        await writeDraft(design, document, Number(user.id));
        await auditComposer(ctx, "composer.restore", design.id, { version: version.number, restored_from: source.number });
        ctx.response.status(201);
        return { data: { version: toVersionSummary(version)!, document, revision: design.draftRevision } };
    }
}
