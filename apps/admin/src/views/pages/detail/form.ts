import type { AdminPage, AdminPageUpdate } from "#/lib/queries/pages";

/**
 * The page settings form (spec §8 "Settings"): titles, slug, SEO per locale, noindex and the OG
 * image. Pure helpers so the PATCH body is unit-tested: only what changed is sent, and the API
 * treats a repeat of the stored values as a no-op anyway.
 */
export interface PageSettingsValues {
    titleFa: string;
    titleEn: string;
    slug: string;
    seoFaTitle: string;
    seoFaDescription: string;
    seoEnTitle: string;
    seoEnDescription: string;
    noindex: boolean;
    ogImage: { id: number; url: string } | null;
}

export function pageSettingsValues(page: AdminPage): PageSettingsValues {
    return {
        titleFa: page.title.fa,
        titleEn: page.title.en ?? "",
        slug: page.slug,
        seoFaTitle: page.seo.fa.title ?? "",
        seoFaDescription: page.seo.fa.description ?? "",
        seoEnTitle: page.seo.en.title ?? "",
        seoEnDescription: page.seo.en.description ?? "",
        noindex: page.noindex,
        ogImage: page.og_image === null ? null : { id: page.og_image.media_id, url: page.og_image_url ?? "" },
    };
}

/** An empty field clears the stored value (`null`), anything else is sent trimmed. */
function nullable(value: string): string | null {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
}

/**
 * The PATCH body for the fields that differ from `saved`. Clearing the English title sends
 * `title.en: null` (the API drops the English row with its SEO); English SEO is only sent while an
 * English title is kept, because the API ignores it otherwise.
 */
export function pageUpdateBody(saved: PageSettingsValues, next: PageSettingsValues): AdminPageUpdate {
    const body: AdminPageUpdate = {};
    const title: NonNullable<AdminPageUpdate["title"]> = {};
    if (next.titleFa.trim() !== saved.titleFa) title.fa = next.titleFa.trim();
    if (next.titleEn.trim() !== saved.titleEn) title.en = nullable(next.titleEn);
    if (Object.keys(title).length > 0) body.title = title;

    if (next.slug !== saved.slug) body.slug = next.slug;

    const seo: NonNullable<AdminPageUpdate["seo"]> = {};
    const fa: NonNullable<NonNullable<AdminPageUpdate["seo"]>["fa"]> = {};
    if (next.seoFaTitle.trim() !== saved.seoFaTitle) fa.title = nullable(next.seoFaTitle);
    if (next.seoFaDescription.trim() !== saved.seoFaDescription) fa.description = nullable(next.seoFaDescription);
    if (Object.keys(fa).length > 0) seo.fa = fa;
    if (next.titleEn.trim().length > 0) {
        const en: NonNullable<NonNullable<AdminPageUpdate["seo"]>["en"]> = {};
        if (next.seoEnTitle.trim() !== saved.seoEnTitle) en.title = nullable(next.seoEnTitle);
        if (next.seoEnDescription.trim() !== saved.seoEnDescription) en.description = nullable(next.seoEnDescription);
        if (Object.keys(en).length > 0) seo.en = en;
    }
    if (Object.keys(seo).length > 0) body.seo = seo;

    if (next.noindex !== saved.noindex) body.noindex = next.noindex;
    if ((next.ogImage?.id ?? null) !== (saved.ogImage?.id ?? null)) body.og_image_id = next.ogImage?.id ?? null;
    return body;
}

/** Whether a PATCH body would change anything. */
export function hasChanges(body: AdminPageUpdate): boolean {
    return Object.keys(body).length > 0;
}
