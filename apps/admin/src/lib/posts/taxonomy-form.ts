import { normalizePageSlug } from "@raayti/links";

import { type ContentLocale, type LocalizedText, readLocalized } from "#/components/localized/content-locale";
import { ProxyError } from "#/lib/queries/api-client";
import type {
    AdminPostCategory,
    AdminPostCategoryCreate,
    AdminPostCategoryUpdate,
    AdminPostTag,
    AdminPostTagUpdate,
} from "#/lib/queries/post-taxonomy";

/**
 * The blog taxonomy forms (blog spec §5.4, §5.5): a post category's sheet (name, address,
 * description, cover, search title and description, noindex; the parent only when creating, since
 * only the tree moves a category) and a tag's (name, address). One language at a time: a save sends
 * only what changed in the editing language, so the other languages stay as stored.
 */

/** The post category sheet's values. */
export interface PostCategoryValues {
    name: LocalizedText;
    slug: string;
    description: LocalizedText;
    seoTitle: LocalizedText;
    seoDescription: LocalizedText;
    cover: { id: number; url: string } | null;
    noindex: boolean;
    /** Where a new category goes; ignored for an existing one (the tree moves it). */
    parentId: number | null;
}

/** The API's caps, in characters (`post_rules.ts`). */
export const POST_TAXONOMY_MAX = {
    categoryName: 80,
    description: 500,
    seoTitle: 120,
    seoDescription: 320,
    tagName: 60,
    slug: 200,
} as const;

function localized(value: { fa?: string | null; en?: string | null } | undefined): LocalizedText {
    return { fa: value?.fa ?? "", en: value?.en ?? "" };
}

/** The sheet's starting values: the stored category, or an empty one under `parentId`. */
export function postCategoryValues(category: AdminPostCategory | null, parentId: number | null = null): PostCategoryValues {
    if (category === null) {
        return {
            name: { fa: "", en: "" },
            slug: "",
            description: { fa: "", en: "" },
            seoTitle: { fa: "", en: "" },
            seoDescription: { fa: "", en: "" },
            cover: null,
            noindex: false,
            parentId,
        };
    }
    return {
        name: localized(category.name),
        slug: category.slug,
        description: localized(category.description),
        seoTitle: { fa: category.seo.fa.title ?? "", en: category.seo.en.title ?? "" },
        seoDescription: { fa: category.seo.fa.description ?? "", en: category.seo.en.description ?? "" },
        cover: category.cover_media_id === null ? null : { id: category.cover_media_id, url: category.cover_url ?? "" },
        noindex: category.noindex,
        parentId: category.parent_id,
    };
}

/** An empty field clears the stored value (`null`), anything else is sent trimmed. */
function nullable(value: string): string | null {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
}

function text(value: LocalizedText, locale: ContentLocale): string {
    return readLocalized(value, locale).trim();
}

/** A typed address in the stored shape (the page-slug rules), or `null` to let the API derive one from the name. */
function slugOrNull(slug: string): string | null {
    const normalized = normalizePageSlug(slug).replace(/-+$/, "");
    return normalized.length === 0 ? null : normalized;
}

/** `POST post-categories`: the editing language's text, the parent, and an address only when one was typed. */
export function postCategoryCreateBody(values: PostCategoryValues, locale: ContentLocale): AdminPostCategoryCreate {
    const seo = { title: nullable(text(values.seoTitle, locale)), description: nullable(text(values.seoDescription, locale)) };
    return {
        name: { fa: text(values.name, locale) },
        slug: slugOrNull(values.slug),
        parent_id: values.parentId,
        description: { [locale]: nullable(text(values.description, locale)) },
        seo: { [locale]: seo },
        cover_media_id: values.cover?.id ?? null,
        noindex: values.noindex,
    } as AdminPostCategoryCreate;
}

/** `PATCH post-categories/:id`: only what differs from `saved`, in `locale` only. */
export function postCategoryUpdateBody(
    saved: PostCategoryValues,
    next: PostCategoryValues,
    locale: ContentLocale,
): AdminPostCategoryUpdate {
    const body: AdminPostCategoryUpdate = {};
    const name = text(next.name, locale);
    if (name !== text(saved.name, locale) && name.length > 0) body.name = { [locale]: name };
    const slug = slugOrNull(next.slug);
    if (slug !== null && slug !== saved.slug) body.slug = slug;
    const description = text(next.description, locale);
    if (description !== text(saved.description, locale)) body.description = { [locale]: nullable(description) };
    const seo: { title?: string | null; description?: string | null } = {};
    const seoTitle = text(next.seoTitle, locale);
    const seoDescription = text(next.seoDescription, locale);
    if (seoTitle !== text(saved.seoTitle, locale)) seo.title = nullable(seoTitle);
    if (seoDescription !== text(saved.seoDescription, locale)) seo.description = nullable(seoDescription);
    if (Object.keys(seo).length > 0) body.seo = { [locale]: seo };
    if ((next.cover?.id ?? null) !== (saved.cover?.id ?? null)) body.cover_media_id = next.cover?.id ?? null;
    if (next.noindex !== saved.noindex) body.noindex = next.noindex;
    return body;
}

/** The post tag sheet's values. */
export interface PostTagValues {
    name: LocalizedText;
    slug: string;
}

export function postTagValues(tag: AdminPostTag): PostTagValues {
    return { name: localized(tag.name), slug: tag.slug };
}

/** `PATCH post-tags/:id`: the changed name (editing language) and address. */
export function postTagUpdateBody(saved: PostTagValues, next: PostTagValues, locale: ContentLocale): AdminPostTagUpdate {
    const body: AdminPostTagUpdate = {};
    const name = text(next.name, locale);
    if (name !== text(saved.name, locale) && name.length > 0) body.name = { [locale]: name };
    const slug = slugOrNull(next.slug);
    if (slug !== null && slug !== saved.slug) body.slug = slug;
    return body;
}

/**
 * The tag that already has the name a rename asked for (422 `E_POST_TAG_NAME_TAKEN`, `meta.tag_id`),
 * so the sheet can offer to merge into it; `null` for any other failure.
 */
export function takenTagId(error: unknown): number | null {
    if (!(error instanceof ProxyError)) return null;
    const errors = (error.body as { errors?: unknown } | undefined)?.errors;
    if (!Array.isArray(errors)) return null;
    for (const item of errors as Array<{ code?: unknown; rule?: unknown; meta?: { tag_id?: unknown } }>) {
        if (item.code !== "E_POST_TAG_NAME_TAKEN" && item.rule !== "E_POST_TAG_NAME_TAKEN") continue;
        const id = Number(item.meta?.tag_id);
        return Number.isSafeInteger(id) && id > 0 ? id : null;
    }
    return null;
}

/**
 * The categories a new one may sit under: every category whose children would still be within
 * `maxLevels` (a 3-level tree takes children under levels 1 and 2 only).
 */
export function parentCandidates(rows: readonly AdminPostCategory[], maxLevels: number): AdminPostCategory[] {
    return rows.filter((row) => row.depth + 1 < maxLevels);
}
