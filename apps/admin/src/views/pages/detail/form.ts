import { type ContentLocale, type LocalizedText, readLocalized } from "#/components/localized/content-locale";
import type { AdminPage, AdminPageUpdate } from "#/lib/queries/pages";

/**
 * The page settings form (spec §8 "Settings"): the title, slug, SEO, noindex and the OG image.
 * The localized fields hold every stored language and the form edits one, the editing language
 * (`docs/localized-content.md`). Pure helpers so the PATCH body is unit-tested: only what changed
 * in the editing language is sent, and the API treats a repeat of the stored values as a no-op.
 */
export interface PageSettingsValues {
    title: LocalizedText;
    slug: string;
    seoTitle: LocalizedText;
    seoDescription: LocalizedText;
    noindex: boolean;
    ogImage: { id: number; url: string } | null;
}

type SeoLocales = NonNullable<AdminPageUpdate["seo"]>;
type SeoFields = NonNullable<SeoLocales["fa"]>;

export function pageSettingsValues(page: AdminPage): PageSettingsValues {
    const seo = page.seo as Record<string, { title?: string | null; description?: string | null } | undefined>;
    const seoTitle: Record<string, string> = {};
    const seoDescription: Record<string, string> = {};
    for (const [locale, fields] of Object.entries(seo)) {
        seoTitle[locale] = fields?.title ?? "";
        seoDescription[locale] = fields?.description ?? "";
    }
    return {
        title: { ...page.title },
        slug: page.slug,
        seoTitle,
        seoDescription,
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
 * The PATCH body for the fields that differ from `saved`, in `locale` only. Other languages are
 * never in the body: the API keeps what a PATCH leaves out, so the stored English title, its page
 * version and its SEO survive every save. (A `title.en` of `null` or `""` is what deletes the
 * English version; this builder can only send that while editing English itself.)
 */
export function pageUpdateBody(saved: PageSettingsValues, next: PageSettingsValues, locale: ContentLocale): AdminPageUpdate {
    const body: AdminPageUpdate = {};
    const nextTitle = readLocalized(next.title, locale).trim();
    if (nextTitle !== readLocalized(saved.title, locale)) {
        body.title = { [locale]: nextTitle === "" ? null : nextTitle } as AdminPageUpdate["title"];
    }

    if (next.slug !== saved.slug) body.slug = next.slug;

    const seo: SeoFields = {};
    const seoTitle = readLocalized(next.seoTitle, locale);
    const seoDescription = readLocalized(next.seoDescription, locale);
    if (seoTitle.trim() !== readLocalized(saved.seoTitle, locale)) seo.title = nullable(seoTitle);
    if (seoDescription.trim() !== readLocalized(saved.seoDescription, locale)) seo.description = nullable(seoDescription);
    if (Object.keys(seo).length > 0) body.seo = { [locale]: seo } as SeoLocales;

    if (next.noindex !== saved.noindex) body.noindex = next.noindex;
    if ((next.ogImage?.id ?? null) !== (saved.ogImage?.id ?? null)) body.og_image_id = next.ogImage?.id ?? null;
    return body;
}

/** Whether a PATCH body would change anything. */
export function hasChanges(body: AdminPageUpdate): boolean {
    return Object.keys(body).length > 0;
}
