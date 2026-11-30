import cache from "@adonisjs/cache/services/main";
import { normalizeDesign, validateDocument } from "@calibra/composer";
import type { DesignDocument, TemplateManifest } from "@calibra/composer";

import StorefrontDesign from "#models/storefront_design";
import StorefrontDesignVersion from "#models/storefront_design_version";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { type ResolvedRefs, resolveRefs } from "#services/composer/ref_resolver";
import { currentTenantId } from "#services/tenant_context";

/**
 * What shoppers render: the PUBLISHED design only (never the draft), normalized against the current
 * manifest, with its references resolved for the request locale (media → url + size, collections
 * and categories → slug + title; missing ones are simply absent). Cached per tenant × template ×
 * locale and busted on publish / restore (`CacheTags.storefrontDesign`). Slide schedules are applied
 * per request after the cache read, like `/storefront/placements`.
 */
export interface PublishedDesignPayload {
    version: { id: number; number: number; published_at: string };
    document: DesignDocument;
    refs: ResolvedRefs;
}

function uniqueIds(list: { id: number }[]): number[] {
    return [...new Set(list.map((ref) => ref.id))];
}

async function loadUncached(
    template: string,
    manifest: TemplateManifest,
    locale: string,
): Promise<PublishedDesignPayload | null> {
    const tenantId = String(currentTenantId());
    const design = await StorefrontDesign.query().where("template_key", template).where("tenant_id", tenantId).first();
    if (!design || design.publishedVersionId === null) return null;
    const version = await StorefrontDesignVersion.query()
        .where("id", String(design.publishedVersionId))
        .where("tenant_id", tenantId)
        .first();
    if (!version) return null;
    const document = normalizeDesign(version.document, manifest);
    const { refs } = validateDocument(document, manifest);
    const resolved = await resolveRefs(
        { media: uniqueIds(refs.media), collections: uniqueIds(refs.collections), categories: uniqueIds(refs.categories) },
        locale,
    );
    return {
        version: { id: Number(version.id), number: version.number, published_at: version.createdAt.toISO()! },
        document,
        refs: resolved,
    };
}

/** Drops slides outside their schedule window at `now`, switched off, or whose desktop artwork is gone. */
export function applySchedules(payload: PublishedDesignPayload, manifest: TemplateManifest, now: Date): PublishedDesignPayload {
    const time = now.getTime();
    const pages: DesignDocument["pages"] = {};
    for (const [pageKey, page] of Object.entries(payload.document.pages)) {
        const zones: typeof page.zones = {};
        for (const [zoneKey, sections] of Object.entries(page.zones)) {
            zones[zoneKey] = sections.map((section) => {
                const fields = manifest.sections[section.type]?.settings.filter((field) => field.kind === "slides") ?? [];
                if (fields.length === 0) return section;
                const settings = { ...section.settings };
                for (const field of fields) {
                    const slides = Array.isArray(settings[field.key]) ? (settings[field.key] as Record<string, unknown>[]) : [];
                    settings[field.key] = slides.filter((slide) => {
                        const image = (slide.image as { media_id?: number } | undefined)?.media_id;
                        if (image === undefined || !payload.refs.media[String(image)]) return false;
                        if (slide.active === false) return false;
                        const start = typeof slide.starts_at === "string" ? Date.parse(slide.starts_at) : null;
                        const end = typeof slide.ends_at === "string" ? Date.parse(slide.ends_at) : null;
                        return (start === null || start <= time) && (end === null || end > time);
                    });
                }
                return { ...section, settings };
            });
        }
        pages[pageKey] = { ...page, zones };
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
