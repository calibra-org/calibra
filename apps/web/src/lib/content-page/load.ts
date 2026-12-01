import "server-only";
import { normalizePageDocument, type PageDocument } from "@calibra/composer";
import { manifestFor } from "@calibra/composer/registry";
import { PAGE_ID_PATTERN } from "@calibra/links";
import type { StorefrontSchemas } from "@calibra/sdk";
import { cache } from "react";

import { previewedVersion } from "#/composer/runtime/resolve-design";
import type { EditState, ResolvedRefs } from "#/composer/runtime/types";
import { getPageDraft, getPageVersion, getPublishedPage } from "#/lib/data";

import type { SeoPage } from "./seo";

type Schemas = StorefrontSchemas["schemas"];
export type BusinessAddress = Schemas["StorefrontBusinessAddress"];

/**
 * One content page, ready to render (docs/pages.md §7.1, route flow). The proxy already resolved
 * the slug, so the route only ever sees an id:
 *
 * - in the editor's canvas frame with a valid session (`edit`): the page's DRAFT, or one of its
 *   published versions (`?_cmpv=<id>&_cmpt=page`), never cached;
 * - otherwise the LIVE version from the cached `publishedPage` loader (tags `page:{id}` +
 *   `pagerefs`): `null` when the page is not live (a race with a hide), so the route answers 404.
 */
export interface ContentPage {
    id: number;
    source: "draft" | "version" | "published";
    slug: string;
    title: Schemas["ComposerLocalizedText"];
    seo: Schemas["PageSeo"];
    noindex: boolean;
    hasEn: boolean;
    /** When the live version was published ("last updated"); `null` for a page never published. */
    publishedAt: string | null;
    businessAddress: BusinessAddress | null;
    /** The Open Graph image's media id (its URL is in `refs.media`). */
    ogImageId: number | null;
    preset: string | null;
    document: PageDocument;
    refs: ResolvedRefs;
}

/** The page id of a route param (`/pages/[id]`), or `null` for anything else (`__shell__`, junk). */
export function pageIdParam(raw: string): number | null {
    return PAGE_ID_PATTERN.test(raw) ? Number(raw) : null;
}

const hasText = (value: string | null | undefined) => Boolean(value?.trim());

/** A page document read from the editor API, normalized against its template (never throws). */
function normalized(raw: PageDocument): PageDocument {
    const manifest = manifestFor(raw.template);
    return manifest ? normalizePageDocument(raw, manifest) : raw;
}

async function editorPage(id: number): Promise<ContentPage | null> {
    const draft = await getPageDraft(id);
    if (!draft) return null;
    const versionId = await previewedVersion("page");
    const version = versionId > 0 ? await getPageVersion(id, versionId) : null;
    const meta = draft.page;
    return {
        id,
        source: version ? "version" : "draft",
        slug: meta.slug,
        title: meta.title,
        seo: meta.seo,
        noindex: false,
        hasEn: hasText(meta.title.en),
        publishedAt: meta.published_at,
        businessAddress: draft.business_address,
        ogImageId: null,
        preset: meta.preset,
        document: normalized(version ? version.document : draft.document),
        refs: version ? version.refs : draft.refs,
    };
}

/**
 * The page a `/pages/{id}` render shows: the editor's draft (or version preview) when `edit` is set,
 * else the live page. Once per request (React `cache`).
 */
export const loadContentPage = cache(async (id: number, edit: EditState | null): Promise<ContentPage | null> => {
    if (edit) {
        const draft = await editorPage(id);
        if (draft) return draft;
    }
    const page = await getPublishedPage(id);
    if (!page) return null;
    return {
        id: page.id,
        source: "published",
        slug: page.slug,
        title: page.title,
        seo: page.seo,
        noindex: page.noindex,
        hasEn: page.has_en,
        publishedAt: page.published_at,
        businessAddress: page.business_address,
        ogImageId: page.og_image?.media_id ?? null,
        preset: page.preset,
        document: page.document,
        refs: page.refs,
    };
});

/** The page as the SEO helpers read it (`lib/content-page/seo.ts`). */
export function seoPageOf(page: ContentPage): SeoPage {
    return {
        slug: page.slug,
        title: page.title,
        seo: page.seo,
        noindex: page.noindex,
        has_en: page.hasEn,
        published_at: page.publishedAt ?? "",
    };
}
