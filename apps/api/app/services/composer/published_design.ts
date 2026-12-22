import cache from "@adonisjs/cache/services/main";
import { normalizeDesign, validateDocument } from "@raayti/composer";
import type { DesignDocument, PageComposition, TemplateManifest } from "@raayti/composer";

import StorefrontDesign from "#models/storefront_design";
import StorefrontDesignVersion from "#models/storefront_design_version";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { type ResolvedRefs, refIds, resolveRefs } from "#services/composer/ref_resolver";
import { unpublishedDesign } from "#services/composer/unpublished_design";
import { currentTenantId } from "#services/tenant_context";

/**
 * What shoppers render: the PUBLISHED design only (never the draft), normalized against the current
 * manifest, with its references resolved for the request locale (media → url + size, collections
 * and categories → slug + title; missing ones are simply absent). Cached per tenant × template ×
 * locale and busted on publish / restore (`CacheTags.storefrontDesign`). Slide schedules are applied
 * per request after the cache read, so a cached payload never shows a slide past its window.
 */
export interface PublishedDesignPayload {
    /** `null` for the starter home of a shop with sample products, which nobody published. */
    version: { id: number; number: number; published_at: string } | null;
    document: DesignDocument;
    refs: ResolvedRefs;
}

/** The published version, or `null` when the shop never published this template. */
async function publishedVersionOf(template: string): Promise<StorefrontDesignVersion | null> {
    const tenantId = String(currentTenantId());
    const design = await StorefrontDesign.query().where("template_key", template).where("tenant_id", tenantId).first();
    if (!design || design.publishedVersionId === null) return null;
    return StorefrontDesignVersion.query().where("id", String(design.publishedVersionId)).where("tenant_id", tenantId).first();
}

/**
 * Without a published version the answer is `null` (the storefront has the template's defaults in
 * code), except while the sample products are in: then it is the starter home, with no version.
 */
async function loadUncached(
    template: string,
    manifest: TemplateManifest,
    locale: string,
): Promise<PublishedDesignPayload | null> {
    const version = await publishedVersionOf(template);
    const starter = version === null ? await unpublishedDesign(manifest, "") : null;
    if (starter && !starter.isStarter) return null;
    const document = version ? normalizeDesign(version.document, manifest) : starter!.document;
    const { refs } = validateDocument(document, manifest);
    return {
        version: version && { id: Number(version.id), number: version.number, published_at: version.createdAt.toISO()! },
        document,
        refs: await resolveRefs(refIds(refs), locale, { publicOnly: true }),
    };
}

/**
 * One composition with its slides filtered at `now`: slides outside their schedule window, switched
 * off, or whose desktop artwork is gone (`media` holds the resolved media ids) are dropped. Shared by
 * the design and content pages.
 */
export function scheduleComposition(
    composition: PageComposition,
    manifest: TemplateManifest,
    media: Record<string, unknown>,
    now: Date,
): PageComposition {
    const time = now.getTime();
    const zones: PageComposition["zones"] = {};
    for (const [zoneKey, sections] of Object.entries(composition.zones)) {
        zones[zoneKey] = sections.map((section) => {
            const fields = manifest.sections[section.type]?.settings.filter((field) => field.kind === "slides") ?? [];
            if (fields.length === 0) return section;
            const settings = { ...section.settings };
            for (const field of fields) {
                const slides = Array.isArray(settings[field.key]) ? (settings[field.key] as Record<string, unknown>[]) : [];
                settings[field.key] = slides.filter((slide) => {
                    const image = (slide.image as { media_id?: number } | undefined)?.media_id;
                    if (image === undefined || !media[String(image)]) return false;
                    if (slide.active === false) return false;
                    const start = typeof slide.starts_at === "string" ? Date.parse(slide.starts_at) : null;
                    const end = typeof slide.ends_at === "string" ? Date.parse(slide.ends_at) : null;
                    return (start === null || start <= time) && (end === null || end > time);
                });
            }
            return { ...section, settings };
        });
    }
    return { ...composition, zones };
}

/** Drops slides outside their schedule window at `now`, switched off, or whose desktop artwork is gone. */
export function applySchedules(payload: PublishedDesignPayload, manifest: TemplateManifest, now: Date): PublishedDesignPayload {
    const pages: DesignDocument["pages"] = {};
    for (const [pageKey, page] of Object.entries(payload.document.pages)) {
        pages[pageKey] = scheduleComposition(page, manifest, payload.refs.media, now);
    }
    return { ...payload, document: { ...payload.document, pages } };
}

export async function loadPublishedDesign(
    template: string,
    manifest: TemplateManifest,
    locale: string,
    now: Date,
): Promise<PublishedDesignPayload | null> {
    const tenantId = currentTenantId();
    const payload = await cache.getOrSet({
        key: CacheKeys.storefront.design(tenantId, template, locale),
        ttl: "30m",
        grace: "24h",
        tags: [CacheTags.storefrontDesign(tenantId)],
        factory: () => loadUncached(template, manifest, locale),
    });
    return payload ? applySchedules(payload, manifest, now) : null;
}
