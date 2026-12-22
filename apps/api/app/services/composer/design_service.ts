import type { HttpContext } from "@adonisjs/core/http";
import { canonicalJson, normalizeDesign, validateDesign } from "@raayti/composer";
import type { DesignDocument, Issue, TemplateManifest, ValidateOptions } from "@raayti/composer";
import { manifestFor } from "@raayti/composer/registry";
import { DateTime } from "luxon";

import { ComposerRuleException } from "#exceptions/domain_exceptions";
import StorefrontDesign from "#models/storefront_design";
import StorefrontDesignVersion from "#models/storefront_design_version";
import { CacheInvalidation } from "#services/cache_invalidation";
import { apiRefResolver } from "#services/composer/ref_resolver";
import { projectTheme } from "#services/composer/theme_projection";
import { sha256 } from "#services/composer/tokens";
import { unpublishedDesign } from "#services/composer/unpublished_design";
import { currentTenantId, currentTrx } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";

/**
 * Draft → publish → versions for a tenant × template design. One draft row (lazily materialized
 * from the template's default composition + the shop's current branding, so the first draft equals
 * what shoppers see), append-only published versions, a rollback that is a new version. Every write
 * is an optimistic compare on `draft_revision`; a write that changes nothing (same canonical hash)
 * bumps nothing and audits nothing.
 */

/** The current tenant's template and its manifest; refused when the template is not composable. */
export async function composableTemplate(
    ctx: HttpContext,
): Promise<{ template: string; manifest: TemplateManifest; shopName: string }> {
    const tenant = await resolveTenantByRef(String(currentTenantId()));
    const manifest = manifestFor(tenant?.templateKey);
    if (!tenant || !manifest) {
        throw new ComposerRuleException(
            "E_COMPOSER_NOT_COMPOSABLE",
            ctx.i18n.t("messages.errors.composer.not_composable", {}, "This shop's template can't be customized yet."),
            409,
        );
    }
    return { template: tenant.templateKey, manifest, shopName: tenant.name };
}

export function documentHash(document: DesignDocument): string {
    return sha256(canonicalJson(document));
}

/**
 * The draft row, created on first use. `lock` row-locks it for the rest of the request (every write
 * path), so two writes of the same draft serialize.
 */
export async function loadDraft(
    template: string,
    manifest: TemplateManifest,
    shopName: string,
    actorId: number | null,
    lock = false,
): Promise<StorefrontDesign> {
    const tenantId = String(currentTenantId());
    const find = () => {
        const query = StorefrontDesign.query().where("template_key", template).where("tenant_id", tenantId);
        return lock ? query.forUpdate().first() : query.first();
    };
    const existing = await find();
    if (existing) return existing;
    const { document: draft } = await unpublishedDesign(manifest, shopName);
    const now = DateTime.utc().toSQL()!;
    await currentTrx()
        .table("storefront_designs")
        .insert({
            tenant_id: tenantId,
            template_key: template,
            draft: JSON.stringify(draft),
            draft_revision: 0,
            draft_hash: documentHash(draft),
            draft_updated_at: now,
            draft_updated_by: actorId,
            created_at: now,
            updated_at: now,
        })
        .onConflict(["tenant_id", "template_key"])
        .ignore();
    return (await find())!;
}

/** The draft as the editor gets it (normalized against the current manifest). */
export function draftDocument(design: StorefrontDesign, manifest: TemplateManifest): DesignDocument {
    return normalizeDesign(design.draft, manifest);
}

function stale(ctx: HttpContext, design: StorefrontDesign): never {
    throw new ComposerRuleException(
        "E_COMPOSER_STALE",
        ctx.i18n.t("messages.errors.composer.stale", {}, "This design was changed somewhere else."),
        409,
        { revision: design.draftRevision },
    );
}

export function assertRevision(ctx: HttpContext, design: StorefrontDesign, baseRevision: number): void {
    if (design.draftRevision !== baseRevision) stale(ctx, design);
}

/**
 * Validates a submitted document (422 with issues / 413 too large) and returns the canonical one.
 * Pass `tolerateMissingLinks: linkRefKeys(storedDraft)`: a link the stored draft already had whose
 * target was deleted since is a `link_missing` warning, never a failed save.
 */
export async function validateSubmitted(
    ctx: HttpContext,
    input: unknown,
    manifest: TemplateManifest,
    options: ValidateOptions = {},
): Promise<{ document: DesignDocument; warnings: Issue[] }> {
    const result = await validateDesign(input, manifest, apiRefResolver, options);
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

/** Writes a new draft document. Returns whether anything changed (same canonical hash = no-op). */
export async function writeDraft(design: StorefrontDesign, document: DesignDocument, actorId: number | null): Promise<boolean> {
    const hash = documentHash(document);
    if (hash === design.draftHash) return false;
    design.draft = document;
    design.draftHash = hash;
    design.draftRevision += 1;
    design.draftUpdatedAt = DateTime.utc();
    design.draftUpdatedBy = actorId;
    await design.save();
    return true;
}

/**
 * Which pages and what kind of change a save carried (the audit summary, never the document):
 * pages touched, the theme, and the site-wide regions (the footer).
 */
export function changeSummary(before: DesignDocument, after: DesignDocument): { pages: string[]; theme: boolean; site: boolean } {
    const pages = Object.keys(after.pages).filter((key) => canonicalJson(after.pages[key]) !== canonicalJson(before.pages[key]));
    return {
        pages,
        theme: canonicalJson(after.theme) !== canonicalJson(before.theme),
        site: canonicalJson(after.site) !== canonicalJson(before.site),
    };
}

export async function publishedVersion(design: StorefrontDesign): Promise<StorefrontDesignVersion | null> {
    if (design.publishedVersionId === null) return null;
    return StorefrontDesignVersion.query()
        .where("id", String(design.publishedVersionId))
        .where("tenant_id", String(currentTenantId()))
        .first();
}

/** Whether the draft differs from what shoppers see (the published version, else the default). */
export async function hasUnpublishedChanges(design: StorefrontDesign): Promise<boolean> {
    const published = await publishedVersion(design);
    if (published) return published.documentHash !== design.draftHash;
    return true;
}

async function nextNumber(template: string): Promise<number> {
    const row = await StorefrontDesignVersion.query()
        .where("template_key", template)
        .where("tenant_id", String(currentTenantId()))
        .max("number as max")
        .first();
    return Number(row?.$extras.max ?? 0) + 1;
}

/**
 * Publishes `document` as a new version (or returns `null` when it equals the published one), points
 * the shop at it, projects the theme into the public branding and busts the storefront caches.
 */
export async function publishDocument(
    design: StorefrontDesign,
    document: DesignDocument,
    actorId: number | null,
    options: { source: "publish" | "restore"; note?: string | null; restoredFromId?: number | null },
): Promise<StorefrontDesignVersion | null> {
    const hash = documentHash(document);
    const current = await publishedVersion(design);
    if (current && current.documentHash === hash && options.source === "publish") return null;
    const version = await StorefrontDesignVersion.create({
        templateKey: design.templateKey,
        number: await nextNumber(design.templateKey),
        document,
        documentHash: hash,
        source: options.source,
        restoredFromId: options.restoredFromId ?? null,
        note: options.note ?? null,
        publishedBy: actorId,
        createdAt: DateTime.utc(),
    });
    design.publishedVersionId = version.id;
    await design.save();
    await projectTheme(document.theme);
    await CacheInvalidation.designPublished(currentTenantId());
    return version;
}
