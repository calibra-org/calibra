import cache from "@adonisjs/cache/services/main";
import {
    normalizePageDocument,
    type PageDocument,
    pageShowsAddress,
    type TemplateManifest,
    validatePageDocument,
} from "@calibra/composer";
import { manifestFor } from "@calibra/composer/registry";

import ShopPage from "#models/shop_page";
import ShopPageSlug from "#models/shop_page_slug";
import ShopPageVersion from "#models/shop_page_version";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { scheduleComposition } from "#services/composer/published_design";
import { type ResolvedRefs, refIds, resolveRefs } from "#services/composer/ref_resolver";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import SettingsService from "#services/settings_service";
import { currentTenantId } from "#services/tenant_context";

/**
 * What shoppers read about content pages (spec §6.1). Three cached loaders, each with its own tag so
 * a write busts only what it changed:
 *
 * - the **index** (`storefrontPageIndex`): live pages' current slugs and their old slugs (the
 *   storefront proxy resolves `/pages/{slug}` exactly against it and 301s old slugs and ids);
 * - one **page** (`storefrontPage(id)` + `storefrontPageRefs`): a live page's published body with its
 *   refs resolved (links to targets shoppers cannot open are left out, so a draft page's title never
 *   leaks), its meta and — only when a shown contact section shows it — the shop's business address;
 *   never a draft, never a `null` cached. `has_en` needs an English title AND English copy in the live
 *   version (an English title alone never puts a Persian body on an English URL);
 * - the **sitemap** (`storefrontSitemap`): live, indexable pages with `lastmod`.
 *
 * A page is live iff `visible`, published once and not trashed. Public payloads are built field by
 * field (an allowlist): drafts, hashes, schedules and actors never leave.
 */

const TTL = "30m";
const GRACE = "24h";

export interface StorefrontPageIndex {
    pages: { id: number; slug: string }[];
    /** Old slug → page id (only for live pages). */
    redirects: Record<string, number>;
}

export interface StorefrontBusinessAddress {
    address_1: string | null;
    address_2: string | null;
    city: string | null;
    state: string | null;
    postcode: string | null;
}

export interface StorefrontPagePayload {
    id: number;
    slug: string;
    title: { fa: string; en?: string };
    seo: Record<"fa" | "en", { title: string | null; description: string | null }>;
    noindex: boolean;
    has_en: boolean;
    preset: string | null;
    og_image: { media_id: number } | null;
    published_at: string;
    business_address: StorefrontBusinessAddress | null;
    document: PageDocument;
    refs: ResolvedRefs;
}

export interface StorefrontPageSitemap {
    base_url: string;
    entries: { slug: string; has_en: boolean; lastmod: string }[];
}

function liveQuery() {
    return ShopPage.query()
        .where("tenant_id", String(currentTenantId()))
        .where("visible", true)
        .whereNotNull("published_version_id")
        .whereNull("deleted_at");
}

async function indexUncached(): Promise<StorefrontPageIndex> {
    const pages = await liveQuery().select("id", "slug").orderBy("id", "asc");
    const ids = pages.map((page) => Number(page.id));
    const redirects: Record<string, number> = {};
    if (ids.length > 0) {
        const current = new Set(pages.map((page) => page.slug));
        const rows = await ShopPageSlug.query().where("tenant_id", String(currentTenantId())).whereIn("page_id", ids);
        for (const row of rows) if (!current.has(row.slug)) redirects[row.slug] = Number(row.pageId);
    }
    return { pages: pages.map((page) => ({ id: Number(page.id), slug: page.slug })), redirects };
}

/** The live pages' slugs and redirects (cached; locale-free). */
export async function loadPageIndex(): Promise<StorefrontPageIndex> {
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.storefront.pageIndex(tenantId),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontPageIndex(tenantId)],
        factory: () => indexUncached(),
    });
}

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

/** The shop's address from General settings (`null` when none of it is set). */
export async function businessAddress(): Promise<StorefrontBusinessAddress | null> {
    const general = await new SettingsService().all("general");
    const address: StorefrontBusinessAddress = {
        address_1: text(general.store_address_1),
        address_2: text(general.store_address_2),
        city: text(general.store_city),
        state: text(general.store_state),
        postcode: text(general.store_postcode),
    };
    return Object.values(address).some((value) => value !== null) ? address : null;
}

async function pageUncached(id: number, locale: string): Promise<StorefrontPagePayload | null> {
    const page = await liveQuery().where("id", id).preload("translations").first();
    if (!page) return null;
    const manifest = manifestFor(page.templateKey);
    const version = await ShopPageVersion.query()
        .where("id", String(page.publishedVersionId))
        .where("page_id", String(page.id))
        .where("tenant_id", String(currentTenantId()))
        .first();
    if (!version) return null;
    const document: PageDocument = manifest
        ? normalizePageDocument(version.document, manifest)
        : (version.document as PageDocument);
    const ids = manifest
        ? refIds(validatePageDocument(document, manifest).refs)
        : { media: [], collections: [], categories: [], links: [] };
    if (page.ogImageId !== null) ids.media = [...new Set([...ids.media, Number(page.ogImageId)])];
    const [refs, address] = await Promise.all([
        resolveRefs(ids, locale, { publicOnly: true }),
        pageShowsAddress(document) ? businessAddress() : Promise.resolve(null),
    ]);
    const fa = page.translations.find((row) => row.locale === "fa");
    const en = page.translations.find((row) => row.locale === "en");
    const hasEn = Boolean(en?.title?.trim()) && version.hasEn;
    return {
        id: Number(page.id),
        slug: page.slug,
        title: hasEn ? { fa: fa?.title ?? "", en: en!.title } : { fa: fa?.title ?? "" },
        seo: {
            fa: { title: fa?.seoTitle ?? null, description: fa?.seoDescription ?? null },
            en: { title: hasEn ? (en?.seoTitle ?? null) : null, description: hasEn ? (en?.seoDescription ?? null) : null },
        },
        noindex: page.noindex,
        has_en: hasEn,
        preset: page.preset,
        og_image: page.ogImageId !== null && refs.media[String(page.ogImageId)] ? { media_id: Number(page.ogImageId) } : null,
        published_at: (page.publishedAt ?? version.createdAt).toISO()!,
        business_address: address,
        document,
        refs,
    };
}

/**
 * A live page's payload in `locale`, or `null` (never cached: the controller checks the cached index
 * first, so an unknown id costs no page query). Slide schedules are applied after the cache read.
 */
export async function loadPublishedPage(id: number, locale: string, now: Date): Promise<StorefrontPagePayload | null> {
    const tenantId = currentTenantId();
    const payload = await cache.getOrSet({
        key: CacheKeys.storefront.page(tenantId, id, locale),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontPage(tenantId, id), CacheTags.storefrontPageRefs(tenantId)],
        factory: async (ctx) => (await pageUncached(id, locale)) ?? ctx.skip(),
    });
    if (!payload) return null;
    const manifest: TemplateManifest | null = manifestFor(payload.document.template);
    if (!manifest) return payload;
    return {
        ...payload,
        document: { ...payload.document, page: scheduleComposition(payload.document.page, manifest, payload.refs.media, now) },
    };
}

async function sitemapUncached(): Promise<StorefrontPageSitemap> {
    const tenantId = currentTenantId();
    const pages = await liveQuery().where("noindex", false).preload("translations").orderBy("id", "asc");
    const base = await storefrontUrlFor(await shopIdentity(tenantId));
    const englishVersions = new Set<number>();
    if (pages.length > 0) {
        const rows = await ShopPageVersion.query()
            .where("tenant_id", String(tenantId))
            .whereIn(
                "id",
                pages.map((page) => String(page.publishedVersionId)),
            )
            .where("has_en", true)
            .select("page_id");
        for (const row of rows) englishVersions.add(Number(row.pageId));
    }
    return {
        base_url: base,
        entries: pages.map((page) => ({
            slug: page.slug,
            has_en:
                Boolean(page.translations.find((row) => row.locale === "en")?.title?.trim()) &&
                englishVersions.has(Number(page.id)),
            lastmod: (page.publishedAt ?? page.updatedAt).toISO()!,
        })),
    };
}

/** The sitemap data (cached; locale-free). */
export async function loadPageSitemap(): Promise<StorefrontPageSitemap> {
    const tenantId = currentTenantId();
    return cache.getOrSet({
        key: CacheKeys.storefront.pageSitemap(tenantId),
        ttl: TTL,
        grace: GRACE,
        tags: [CacheTags.storefrontSitemap(tenantId)],
        factory: () => sitemapUncached(),
    });
}
