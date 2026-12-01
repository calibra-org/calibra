import type { HttpContext } from "@adonisjs/core/http";
import {
    hasScheduledSlides,
    linkRefKeys,
    normalizePageDocument,
    type Issue,
    type PageDocument,
    pageHasLocaleContent,
    publishIssues,
    type TemplateManifest,
    validatePageDesign,
} from "@calibra/composer";
import { DateTime } from "luxon";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import ShopPage from "#models/shop_page";
import ShopPageVersion from "#models/shop_page_version";
import { CacheInvalidation } from "#services/cache_invalidation";
import { draftDocument, loadDraft } from "#services/composer/design_service";
import { apiRefResolver } from "#services/composer/ref_resolver";
import { pageNotPublishable, pageTitleRequired } from "#services/pages/page_rules";
import { pageDocumentHash, titleLocales, translationOf } from "#services/pages/page_service";
import { currentTenantId } from "#services/tenant_context";

/**
 * Pages: the body side (spec §3, §6.1). A page's draft is a `PageDocument` on its own row, with its
 * own revision and hash, published as its own numbered versions. The editor validates it against
 * the content page of the manifest, with section ids clear of the main draft's site ids (the editor
 * shows both in one view) and links already in the stored draft tolerated when their target is gone.
 */

const tenant = () => String(currentTenantId());

/** The site section ids of the main draft (a page's section ids must be clear of them). */
export async function siteSectionIds(
    template: string,
    manifest: TemplateManifest,
    shopName: string,
    actorId: number,
): Promise<Set<string>> {
    const design = await loadDraft(template, manifest, shopName, actorId);
    const document = draftDocument(design, manifest);
    const ids = new Set<string>();
    for (const list of Object.values(document.site.zones)) for (const section of list) ids.add(section.id);
    return ids;
}

/** The draft as the editor gets it (normalized against the current manifest). */
export function pageDraftDocument(page: ShopPage, manifest: TemplateManifest): PageDocument {
    return normalizePageDocument(page.draft, manifest);
}

/** 409 `E_COMPOSER_STALE` unless `baseRevision` is the page draft's revision. */
export function assertPageRevision(ctx: HttpContext, page: ShopPage, baseRevision: number): void {
    if (page.draftRevision === baseRevision) return;
    throw new ComposerRuleException(
        "E_COMPOSER_STALE",
        ctx.i18n.t("messages.errors.composer.stale", {}, "This design was changed somewhere else."),
        409,
        { revision: page.draftRevision },
    );
}

/** Validates a submitted page document (413 too large / 422 with issues) and returns the canonical one. */
export async function validateSubmittedPage(
    ctx: HttpContext,
    input: unknown,
    manifest: TemplateManifest,
    options: { reservedIds: ReadonlySet<string>; stored: PageDocument | null },
): Promise<{ document: PageDocument; warnings: Issue[] }> {
    const result = await validatePageDesign(input, manifest, apiRefResolver, {
        reservedIds: options.reservedIds,
        tolerateMissingLinks: linkRefKeys(options.stored),
    });
    if (result.errors.some((issue) => issue.code === "document_too_large")) {
        throw new ComposerRuleException(
            "E_COMPOSER_TOO_LARGE",
            ctx.i18n.t("messages.errors.composer.too_large", {}, "This design is too large to save."),
            413,
            { issues: result.errors },
        );
    }
    if (!result.ok) {
        throw new ComposerRuleException(
            "E_COMPOSER_INVALID",
            ctx.i18n.t("messages.errors.composer.invalid", {}, "Some of these changes can't be saved."),
            422,
            { issues: result.errors.slice(0, 50) },
        );
    }
    return { document: result.document, warnings: result.warnings };
}

/** Writes a new page draft. Returns whether anything changed (same canonical hash = no-op). */
export async function writePageDraft(page: ShopPage, document: PageDocument, actorId: number | null): Promise<boolean> {
    const hash = pageDocumentHash(document);
    if (hash === page.draftHash) return false;
    page.draft = document;
    page.draftHash = hash;
    page.draftRevision += 1;
    page.updatedBy = actorId;
    page.updatedAt = DateTime.utc();
    await page.save();
    return true;
}

/** The page's live version, if any. */
export async function livePageVersion(page: ShopPage): Promise<ShopPageVersion | null> {
    if (page.publishedVersionId === null) return null;
    return ShopPageVersion.query()
        .where("id", String(page.publishedVersionId))
        .where("page_id", String(page.id))
        .where("tenant_id", tenant())
        .first();
}

async function nextVersionNumber(page: ShopPage): Promise<number> {
    const row = await ShopPageVersion.query()
        .where("page_id", String(page.id))
        .where("tenant_id", tenant())
        .max("number as max")
        .first();
    return Number(row?.$extras.max ?? 0) + 1;
}

/**
 * The publish rules: a Persian title (422 `E_PAGE_TITLE_REQUIRED`), and no `publishIssues` in the
 * page's title locales (422 `E_PAGE_NOT_PUBLISHABLE` + `issues`: empty, placeholders left).
 */
export function assertPublishable(
    ctx: HttpContext | null,
    page: ShopPage,
    document: PageDocument,
    manifest: TemplateManifest,
): void {
    if (!translationOf(page, "fa")?.title?.trim()) throw pageTitleRequired(ctx);
    const issues = publishIssues(document, manifest, titleLocales(page));
    if (issues.length > 0) throw pageNotPublishable(ctx, issues);
}

export interface PagePublishOptions {
    source: "publish" | "restore" | "schedule";
    note?: string | null;
    restoredFromId?: number | null;
    /** Also turn "Visible on store" on (the dialog's "Publish and show"). */
    show?: boolean;
}

/**
 * Publishes `document` as the page's new live version (a no-op returning `null` when it equals the
 * live one and nothing else changes). The first publish makes the page visible; `show` does too. A
 * pending schedule is cleared. Busts the page (and, when its liveness changed, everything that
 * links to it).
 */
export async function publishPageDocument(
    page: ShopPage,
    document: PageDocument,
    actorId: number | null,
    options: PagePublishOptions,
): Promise<ShopPageVersion | null> {
    const hash = pageDocumentHash(document);
    const wasLive = page.isLive;
    const current = await livePageVersion(page);
    const first = page.publishedVersionId === null;
    const showChange = options.show === true && !page.visible;
    if (current && current.documentHash === hash && options.source === "publish" && !showChange) return null;
    let version = current;
    if (!current || current.documentHash !== hash || options.source !== "publish") {
        version = await ShopPageVersion.create({
            pageId: page.id,
            number: await nextVersionNumber(page),
            document,
            documentHash: hash,
            hasEn: pageHasLocaleContent(document, "en"),
            hasSlideWindows: hasScheduledSlides(document),
            source: options.source,
            restoredFromId: options.restoredFromId ?? null,
            note: options.note ?? null,
            publishedBy: actorId,
            createdAt: DateTime.utc(),
        });
        page.publishedVersionId = version.id;
        page.publishedAt = DateTime.utc();
    }
    if (first || options.show) page.visible = true;
    page.scheduledPublishAt = null;
    page.scheduledDocument = null;
    page.scheduledBy = null;
    page.scheduledShow = false;
    page.updatedBy = actorId;
    await page.save();
    await CacheInvalidation.pagePublished(currentTenantId(), Number(page.id), { livenessChanged: page.isLive !== wasLive });
    return version;
}
