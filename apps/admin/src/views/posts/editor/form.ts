import { type ContentLocale, type LocalizedText, readLocalized } from "#/components/localized/content-locale";
import type { AdminPost, AdminPostRelated, AdminPostUpdate } from "#/lib/queries/posts";

/**
 * The post editor's meta form (blog spec §5.3 "Save model"): the inspector's fields, saved with a
 * PATCH from ⌘S or the publish action. The body and the title are not here: they are draft content
 * and autosave. Localized fields hold every stored language and the form edits one, the editing
 * language; only what changed in that language is sent, so the English meta survives a Persian save.
 */
export interface PostMetaValues {
    slug: string;
    excerpt: LocalizedText;
    coverAlt: LocalizedText;
    seoTitle: LocalizedText;
    seoDescription: LocalizedText;
    focusKeyword: LocalizedText;
    cover: { id: number; url: string } | null;
    ogImage: { id: number; url: string } | null;
    noindex: boolean;
    /** Shoppers may comment on the post (the comments already there stay either way). */
    commentsEnabled: boolean;
    /** The author's membership id. */
    authorId: number | null;
    /** The post's categories, in the order they were chosen. */
    categoryIds: number[];
    /** One of `categoryIds` (the category that stands for the post), or `null` with no categories. */
    primaryCategoryId: number | null;
    tagIds: number[];
    /** The posts picked to show under this one, in display order (at most three; empty = automatic). */
    relatedPosts: AdminPostRelated[];
}

/**
 * The primary category to send with `categoryIds`: the chosen one while it is still among them,
 * else the first (as a new post's first category becomes primary), `null` with no categories.
 */
export function primaryAmong(categoryIds: readonly number[], primary: number | null): number | null {
    if (primary !== null && categoryIds.includes(primary)) return primary;
    return categoryIds[0] ?? null;
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index]);
}

function localized(value: { fa: string | null; en: string | null }): LocalizedText {
    return { fa: value.fa ?? "", en: value.en ?? "" };
}

export function postMetaValues(post: AdminPost): PostMetaValues {
    return {
        slug: post.slug,
        excerpt: localized(post.excerpt),
        coverAlt: localized(post.cover_alt),
        seoTitle: { fa: post.seo.fa.title ?? "", en: post.seo.en.title ?? "" },
        seoDescription: { fa: post.seo.fa.description ?? "", en: post.seo.en.description ?? "" },
        focusKeyword: localized(post.focus_keyword),
        cover: post.cover_media_id === null ? null : { id: post.cover_media_id, url: post.cover_url ?? "" },
        ogImage: post.og_image_id === null ? null : { id: post.og_image_id, url: post.og_image_url ?? "" },
        noindex: post.noindex,
        commentsEnabled: post.comments_enabled,
        authorId: post.author_user_id,
        categoryIds: [...post.category_ids],
        primaryCategoryId: post.primary_category_id,
        tagIds: [...post.tag_ids],
        relatedPosts: [...post.related_posts],
    };
}

/** An empty field clears the stored value (`null`), anything else is sent trimmed. */
function nullable(value: string): string | null {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
}

/** `{ [locale]: value }` when the editing language's text changed, else `undefined`. */
function changedText(
    saved: LocalizedText,
    next: LocalizedText,
    locale: ContentLocale,
): Record<string, string | null> | undefined {
    const text = readLocalized(next, locale);
    if (text.trim() === readLocalized(saved, locale).trim()) return undefined;
    return { [locale]: nullable(text) };
}

/** The PATCH body for what differs from `saved`, in `locale` only. */
export function postUpdateBody(saved: PostMetaValues, next: PostMetaValues, locale: ContentLocale): AdminPostUpdate {
    const body: AdminPostUpdate = {};
    if (next.slug !== saved.slug) body.slug = next.slug;

    const excerpt = changedText(saved.excerpt, next.excerpt, locale);
    if (excerpt !== undefined) body.excerpt = excerpt;
    const coverAlt = changedText(saved.coverAlt, next.coverAlt, locale);
    if (coverAlt !== undefined) body.cover_alt = coverAlt;
    const focus = changedText(saved.focusKeyword, next.focusKeyword, locale);
    if (focus !== undefined) body.focus_keyword = focus;

    const seo: { title?: string | null; description?: string | null } = {};
    const title = changedText(saved.seoTitle, next.seoTitle, locale);
    const description = changedText(saved.seoDescription, next.seoDescription, locale);
    if (title !== undefined) seo.title = title[locale] ?? null;
    if (description !== undefined) seo.description = description[locale] ?? null;
    if (Object.keys(seo).length > 0) body.seo = { [locale]: seo } as AdminPostUpdate["seo"];

    if ((next.cover?.id ?? null) !== (saved.cover?.id ?? null)) body.cover_media_id = next.cover?.id ?? null;
    if ((next.ogImage?.id ?? null) !== (saved.ogImage?.id ?? null)) body.og_image_id = next.ogImage?.id ?? null;
    if (next.noindex !== saved.noindex) body.noindex = next.noindex;
    if (next.commentsEnabled !== saved.commentsEnabled) body.comments_enabled = next.commentsEnabled;
    if (next.authorId !== saved.authorId) body.author_user_id = next.authorId;
    if (!sameIds(next.categoryIds, saved.categoryIds)) body.category_ids = [...next.categoryIds];
    const primary = primaryAmong(next.categoryIds, next.primaryCategoryId);
    if (primary !== saved.primaryCategoryId) body.primary_category_id = primary;
    if (!sameIds(next.tagIds, saved.tagIds)) body.tag_ids = [...next.tagIds];
    const relatedIds = next.relatedPosts.map((related) => related.id);
    if (
        !sameIds(
            relatedIds,
            saved.relatedPosts.map((related) => related.id),
        )
    ) {
        body.related_post_ids = relatedIds;
    }
    return body;
}

export function hasChanges(body: AdminPostUpdate): boolean {
    return Object.keys(body).length > 0;
}

/** The API's 422 field names mapped onto the form's, in the editing language. */
export function metaFieldOf(apiField: string, locale: ContentLocale): string | null {
    const map: Record<string, string> = {
        slug: "slug",
        [`excerpt.${locale}`]: `excerpt.${locale}`,
        [`cover_alt.${locale}`]: `coverAlt.${locale}`,
        [`focus_keyword.${locale}`]: `focusKeyword.${locale}`,
        [`seo.${locale}.title`]: `seoTitle.${locale}`,
        [`seo.${locale}.description`]: `seoDescription.${locale}`,
        comments_enabled: "commentsEnabled",
        cover_media_id: "cover",
        og_image_id: "ogImage",
        author_user_id: "authorId",
        category_ids: "categoryIds",
        primary_category_id: "primaryCategoryId",
        tag_ids: "tagIds",
        related_post_ids: "relatedPosts",
    };
    return map[apiField] ?? null;
}
