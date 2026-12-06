import type { HttpContext } from "@adonisjs/core/http";
import { linkRefKeys, normalizePageDocument, type PageDocument, validatePageDocument } from "@raayti/composer";
import { DateTime } from "luxon";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import ShopPage from "#models/shop_page";
import ShopPageVersion from "#models/shop_page_version";
import User from "#models/user";
import {
    assertRevision,
    composableTemplate,
    draftDocument,
    loadDraft,
    publishDocument,
    validateSubmitted,
} from "#services/composer/design_service";
import { auditComposer, editorOf, requireLock } from "#services/composer/editor_context";
import { refIds, resolveRefs } from "#services/composer/ref_resolver";
import { untrimmedBody } from "#services/composer/untrimmed_body";
import { deletedAdminsById } from "#services/deleted_admins";
import { ActorDirectory } from "#services/members/actor_directory";
import {
    assertPageRevision,
    assertPublishable,
    livePageVersion,
    pageDraftDocument,
    publishPageDocument,
    siteSectionIds,
    validateSubmittedPage,
    writePageDraft,
} from "#services/pages/page_design_service";
import { auditPage, createPage, findEditablePage, liveHashes } from "#services/pages/page_service";
import { businessAddress } from "#services/pages/published_pages";
import { currentTenantId } from "#services/tenant_context";
import { composerPageVersionsView } from "#table_views/composer/page_versions";
import { toComposerPageMeta, toComposerPageSummary, toPageVersion } from "#transformers/pages_transformer";
import {
    composerCreatePageValidator,
    pageBaseRevisionValidator,
    pageDraftWriteValidator,
    pagePublishValidator,
} from "#validators/pages/page_validator";

/** How far ahead a page publish may be scheduled. */
const MAX_SCHEDULE_DAYS = 366;

const listValidator = composerPageVersionsView.compileStrict({ defaultLimit: 20, maxLimit: 100 });

async function liveHashOf(page: ShopPage): Promise<string | null> {
    return (await liveHashes([page])).get(Number(page.id)) ?? null;
}

async function publishersOf(versions: ShopPageVersion[]) {
    const ids = [
        ...new Set(
            versions
                .map((v) => v.publishedBy)
                .filter((id) => id !== null)
                .map(Number),
        ),
    ];
    const users = ids.length ? await User.query().whereIn("id", ids) : [];
    await ActorDirectory.attachUsers(users);
    const byId = new Map<number, Pick<User, "id" | "displayName" | "email">>(users.map((user) => [Number(user.id), user]));
    const deleted = await deletedAdminsById(ids.filter((id) => !byId.has(id)));
    for (const [id, user] of deleted) byId.set(id, user);
    return byId;
}

/**
 * The editor surface of content pages (spec §6.2): list, create, the page draft (its own revision
 * and hash), autosave, discard, per-page publish (optionally together with the main design, in one
 * transaction), scheduling, versions and restore. Every write needs the template's edit lock and the
 * page's `base_revision`; a trashed page answers 409 `E_PAGE_TRASHED`, a missing one 404
 * `E_PAGE_NOT_FOUND`.
 */
export default class ComposerPagesController {
    /** `GET /api/v1/composer/pages` — the pages the switcher lists (not trashed), newest edit first. */
    async index(ctx: HttpContext) {
        await composableTemplate(ctx);
        const pages = await ShopPage.query()
            .where("tenant_id", String(currentTenantId()))
            .whereNull("deleted_at")
            .preload("translations")
            .orderBy("updated_at", "desc")
            .orderBy("id", "desc");
        const hashes = await liveHashes(pages);
        return { data: pages.map((page) => toComposerPageSummary(page, hashes.get(Number(page.id)) ?? null)) };
    }

    /** `POST /api/v1/composer/pages` — create a page from the editor ("New page…"). */
    async store(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const payload = await ctx.request.validateUsing(composerCreatePageValidator);
        const { template, manifest } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const page = await createPage(ctx, template, manifest, payload, Number(user.id));
        await auditPage(ctx, "composer.page.create", page.id, { preset: page.preset, slug: page.slug }, Number(user.id));
        ctx.response.status(201);
        return { data: toComposerPageSummary(page, null) };
    }

    private async draftPayload(ctx: HttpContext, page: ShopPage, document: PageDocument) {
        const { manifest } = await composableTemplate(ctx);
        const { refs } = validatePageDocument(document, manifest);
        const [liveHash, address] = await Promise.all([liveHashOf(page), businessAddress()]);
        return {
            page: toComposerPageMeta(page, liveHash),
            document,
            refs: await resolveRefs(refIds(refs), ctx.i18n.locale),
            revision: page.draftRevision,
            hash: page.draftHash,
            published_version_id: page.publishedVersionId === null ? null : Number(page.publishedVersionId),
            business_address: address,
        };
    }

    /** `GET /api/v1/composer/pages/{id}/design` — the page draft, its refs resolved for display. */
    async show(ctx: HttpContext) {
        const { manifest } = await composableTemplate(ctx);
        const page = await findEditablePage(ctx, ctx.params.id);
        return { data: await this.draftPayload(ctx, page, pageDraftDocument(page, manifest)) };
    }

    /**
     * `PUT /api/v1/composer/pages/{id}/design` — autosave. Same canonical document = no revision
     * bump, no audit. Links the stored draft already had are only warned about when their target is
     * gone (`link_missing`); a new link to a missing target is a 422.
     */
    async update(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { base_revision: baseRevision, document: input } = await ctx.request.validateUsing(pageDraftWriteValidator, {
            data: untrimmedBody(ctx),
        });
        const { template, manifest, shopName } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const page = await findEditablePage(ctx, ctx.params.id, { lock: true });
        assertPageRevision(ctx, page, baseRevision);
        const { document, warnings } = await validateSubmittedPage(ctx, input, manifest, {
            reservedIds: await siteSectionIds(template, manifest, shopName, Number(user.id)),
            stored: pageDraftDocument(page, manifest),
        });
        if (await writePageDraft(page, document, Number(user.id))) {
            await auditPage(ctx, "composer.page.save", page.id, { revision: page.draftRevision }, Number(user.id));
        }
        const liveHash = await liveHashOf(page);
        return {
            data: {
                document,
                revision: page.draftRevision,
                hash: page.draftHash,
                has_unpublished_changes: liveHash === null || liveHash !== page.draftHash,
                warnings,
            },
        };
    }

    /**
     * `POST /api/v1/composer/pages/{id}/design/discard` — reset the draft to the live version (a page
     * never published has nothing to go back to: its draft stays).
     */
    async discard(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { base_revision: baseRevision } = await ctx.request.validateUsing(pageBaseRevisionValidator);
        const { template, manifest } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const page = await findEditablePage(ctx, ctx.params.id, { lock: true });
        assertPageRevision(ctx, page, baseRevision);
        const live = await livePageVersion(page);
        if (live) {
            const target = normalizePageDocument(live.document, manifest);
            if (await writePageDraft(page, target, Number(user.id))) {
                await auditPage(ctx, "composer.page.discard", page.id, { revision: page.draftRevision }, Number(user.id));
            }
        }
        return { data: await this.draftPayload(ctx, page, pageDraftDocument(page, manifest)) };
    }

    /**
     * `POST /api/v1/composer/pages/{id}/publish` — the page draft goes live as a new version.
     * `design_base_revision` publishes the main draft (theme, footer) in the same transaction;
     * `publish_at` schedules instead (at most a year ahead, the page alone: with `design_base_revision`
     * it is 422 `E_PAGE_SCHEDULE_WITH_DESIGN`; `show` is kept and applied when it goes live); `show`
     * also makes a hidden page visible. The first publish
     * makes the page visible. Refused while the page is empty, still holds placeholders in a locale
     * it has a title in, or has no Persian title.
     */
    async publish(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const actor = Number(user.id);
        const payload = await ctx.request.validateUsing(pagePublishValidator);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const page = await findEditablePage(ctx, ctx.params.id, { lock: true });
        assertPageRevision(ctx, page, payload.base_revision);

        const stored = pageDraftDocument(page, manifest);
        const { document } = await validateSubmittedPage(ctx, stored, manifest, {
            reservedIds: await siteSectionIds(template, manifest, shopName, actor),
            stored,
        });
        assertPublishable(ctx, page, document, manifest);

        if (payload.publish_at) {
            const when = DateTime.fromISO(payload.publish_at, { setZone: true });
            if (!when.isValid || !/(Z|[+-]\d{2}:?\d{2})$/.test(payload.publish_at) || when <= DateTime.utc()) {
                throw new ComposerRuleException(
                    "E_PAGE_SCHEDULE_INVALID",
                    ctx.i18n.t("messages.pages.schedule_invalid", {}, "Choose a time in the future."),
                    422,
                );
            }
            if (when > DateTime.utc().plus({ days: MAX_SCHEDULE_DAYS })) {
                throw new ComposerRuleException(
                    "E_PAGE_SCHEDULE_INVALID",
                    ctx.i18n.t("messages.pages.schedule_too_far", {}, "Choose a time within the next year."),
                    422,
                );
            }
            /**
             * The design's own draft keeps changing after the schedule is set, so "also publish the
             * site-wide changes" cannot be deferred safely: refused instead of silently dropped.
             */
            if (payload.design_base_revision !== undefined) {
                throw new ComposerRuleException(
                    "E_PAGE_SCHEDULE_WITH_DESIGN",
                    ctx.i18n.t(
                        "messages.pages.schedule_with_design",
                        {},
                        "A scheduled publish covers this page only. Publish the site-wide changes now, or separately.",
                    ),
                    422,
                );
            }
            page.scheduledPublishAt = when.toUTC();
            page.scheduledDocument = document;
            page.scheduledBy = actor;
            page.scheduledShow = payload.show === true;
            await page.save();
            await auditPage(
                ctx,
                "composer.page.schedule",
                page.id,
                { publish_at: page.scheduledPublishAt.toISO(), show: page.scheduledShow },
                actor,
            );
            return {
                data: { page: toComposerPageSummary(page, await liveHashOf(page)), version: null, design_version_id: null },
            };
        }

        let designVersionId: number | null = null;
        if (payload.design_base_revision !== undefined) {
            const design = await loadDraft(template, manifest, shopName, actor, true);
            assertRevision(ctx, design, payload.design_base_revision);
            const draft = draftDocument(design, manifest);
            const valid = await validateSubmitted(ctx, draft, manifest, { tolerateMissingLinks: linkRefKeys(draft) });
            const designVersion = await publishDocument(design, valid.document, actor, {
                source: "publish",
                note: payload.note ?? null,
            });
            if (designVersion) {
                designVersionId = Number(designVersion.id);
                await auditComposer(ctx, "composer.publish", design.id, {
                    version: designVersion.number,
                    with_page: Number(page.id),
                });
            }
        }

        const version = await publishPageDocument(page, document, actor, {
            source: "publish",
            note: payload.note ?? null,
            show: payload.show === true,
        });
        if (version) {
            await auditPage(
                ctx,
                "composer.page.publish",
                page.id,
                { version: version.number, show: payload.show === true },
                actor,
            );
        }
        const current = version ?? (await livePageVersion(page));
        const publishers = current ? await publishersOf([current]) : new Map();
        return {
            data: {
                page: toComposerPageSummary(page, current?.documentHash ?? null),
                version: current ? toPageVersion(current, publishers, Number(current.id)) : null,
                design_version_id: designVersionId,
            },
        };
    }

    /** `DELETE /api/v1/composer/pages/{id}/schedule` — cancel a scheduled publish. */
    async unschedule(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const { template } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const page = await findEditablePage(ctx, ctx.params.id, { lock: true });
        if (page.scheduledPublishAt !== null) {
            page.scheduledPublishAt = null;
            page.scheduledDocument = null;
            page.scheduledBy = null;
            page.scheduledShow = false;
            await page.save();
            await auditPage(ctx, "composer.page.unschedule", page.id, {}, Number(user.id));
        }
        return ctx.response.status(204);
    }

    /** `GET /api/v1/composer/pages/{id}/versions` — paginated, newest first. */
    async versions(ctx: HttpContext) {
        const parsed = await listValidator.validate(ctx.request.qs());
        await composableTemplate(ctx);
        const page = await findEditablePage(ctx, ctx.params.id);
        const builder = ShopPageVersion.query().where("page_id", String(page.id)).where("tenant_id", String(currentTenantId()));
        const { data: rows, meta } = await composerPageVersionsView.run<ShopPageVersion>(builder, parsed);
        const publishers = await publishersOf(rows);
        const current = page.publishedVersionId === null ? null : Number(page.publishedVersionId);
        return { data: rows.map((row) => toPageVersion(row, publishers, current)), meta };
    }

    private async findVersion(ctx: HttpContext, page: ShopPage): Promise<ShopPageVersion> {
        const id = Number(ctx.params.versionId);
        const version = Number.isSafeInteger(id)
            ? await ShopPageVersion.query()
                  .where("id", id)
                  .where("page_id", String(page.id))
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

    /** `GET /api/v1/composer/pages/{id}/versions/{versionId}` — one version with its refs (preview). */
    async version(ctx: HttpContext) {
        const { manifest } = await composableTemplate(ctx);
        const page = await findEditablePage(ctx, ctx.params.id);
        const version = await this.findVersion(ctx, page);
        const document = normalizePageDocument(version.document, manifest);
        const { refs } = validatePageDocument(document, manifest);
        const publishers = await publishersOf([version]);
        const current = page.publishedVersionId === null ? null : Number(page.publishedVersionId);
        return {
            data: {
                ...toPageVersion(version, publishers, current),
                document,
                refs: await resolveRefs(refIds(refs), ctx.i18n.locale),
            },
        };
    }

    /** `POST /api/v1/composer/pages/{id}/versions/{versionId}/restore` — publish a copy, reset the draft. */
    async restore(ctx: HttpContext) {
        const { user } = editorOf(ctx);
        const actor = Number(user.id);
        const { base_revision: baseRevision } = await ctx.request.validateUsing(pageBaseRevisionValidator);
        const { template, manifest, shopName } = await composableTemplate(ctx);
        await requireLock(ctx, template);
        const page = await findEditablePage(ctx, ctx.params.id, { lock: true });
        assertPageRevision(ctx, page, baseRevision);
        const source = await this.findVersion(ctx, page);
        const restored = normalizePageDocument(source.document, manifest);
        const { document } = await validateSubmittedPage(ctx, restored, manifest, {
            reservedIds: await siteSectionIds(template, manifest, shopName, actor),
            stored: restored,
        });
        const version = (await publishPageDocument(page, document, actor, {
            source: "restore",
            restoredFromId: Number(source.id),
        }))!;
        await writePageDraft(page, document, actor);
        await auditPage(ctx, "composer.page.restore", page.id, { version: version.number, restored_from: source.number }, actor);
        return { data: await this.draftPayload(ctx, page, document) };
    }
}
