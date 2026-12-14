import { BLOG_SEGMENT, postSlugPath } from "@raayti/links";
import type { Locale } from "@raayti/shared/i18n";

import { type ContentLocale, displayLocalized, type LocalizedText } from "#/components/localized/content-locale";
import type { StatusTone } from "#/components/StatusBadge";
import { apiErrorItems, apiErrorReferences } from "#/lib/api-errors";
import type { AdminPostReference, PostDisplayStatus } from "#/lib/queries/posts";
import { storefrontUrl } from "#/lib/storefront-url";

/**
 * Pure helpers behind the admin Posts screens (blog spec §5.8): titles, addresses, the status pill
 * and the API's error envelopes. Kept out of the components so they are unit-tested.
 */

/**
 * The title a list, dialog or header shows: `locale`'s (the shop's main language, from
 * `useEditingLocale().mainLocale`), else the main language's fallback chain. An empty title (a post
 * whose draft title was cleared) reads as `untitled`.
 */
export function postTitle(title: LocalizedText, locale: ContentLocale, untitled = ""): string {
    const text = displayLocalized(title, locale, locale).trim();
    return text === "" ? untitled : text;
}

/** The readable (decoded) storefront path of a post slug, for display only: `/blog/راهنمای-خرید`. */
export function postPath(slug: string): string {
    return `/${BLOG_SEGMENT}/${slug}`;
}

/** The address a shopper opens for a post (see `storefrontUrl`). */
export function storefrontPostUrl(origin: string | null | undefined, slug: string, locale: Locale): string | null {
    return storefrontUrl(origin, postSlugPath(slug), locale);
}

/** The pill tone per display status. */
export function statusTone(status: PostDisplayStatus): StatusTone {
    switch (status) {
        case "published":
            return "success";
        case "scheduled":
            return "info";
        case "hidden":
            return "warning";
        case "trashed":
            return "danger";
        case "draft":
            return "neutral";
    }
}

/**
 * Whether a post is live or scheduled: what shoppers see (or will at a set time), so trashing it
 * or changing its live meta needs `posts.publish` (§3.2.1). A hidden post is not live.
 */
export function isLiveAffecting(status: PostDisplayStatus): boolean {
    return status === "published" || status === "scheduled";
}

/**
 * Whether shoppers can read the post now: published once, visible and not in the trash. A live post
 * with a scheduled update shows «scheduled» as its status but is still live, so this reads the
 * fields, not `display_status`.
 */
export function isLivePost(row: { deleted_at: string | null; visible: boolean; published_at: string | null }): boolean {
    return row.deleted_at === null && row.visible && row.published_at !== null;
}

/**
 * Whether restoring a trashed post brings it back live (it was published and visible when it was
 * trashed): the API treats that as undoing the trash, so it needs `posts.publish` too (§3.2.1).
 */
export function restoresLive(row: { deleted_at: string | null; visible: boolean; published_at: string | null }): boolean {
    return row.deleted_at !== null && row.visible && row.published_at !== null;
}

/** The references a refused permanent delete (409 `E_POST_REFERENCED`) carried. */
export function referencesFromError(error: unknown): AdminPostReference[] | null {
    return apiErrorReferences<AdminPostReference>(error, "E_POST_REFERENCED");
}

/**
 * The 422 field errors of a post write (VineJS shape plus the `E_POST_*` field rules), keyed by the
 * API's field name (`slug`, `seo.fa.title`, `category_ids`, …). The messages are the API's, already
 * localized; the first one per field wins.
 */
export function postFieldErrors(error: unknown): Record<string, string> {
    const out: Record<string, string> = {};
    for (const item of apiErrorItems(error)) {
        if (typeof item.field !== "string" || typeof item.message !== "string") continue;
        if (out[item.field] === undefined) out[item.field] = item.message;
    }
    return out;
}

/**
 * The names of the places a post is linked from, one per document (the shop design, a page,
 * another post), in first-seen order: the draft and live copies of one document count once.
 */
export function referencePlaces(references: readonly AdminPostReference[], locale: ContentLocale): string[] {
    const seen = new Map<string, string>();
    for (const ref of references) {
        const key = ref.post_id !== null ? `post:${ref.post_id}` : ref.page_id !== null ? `page:${ref.page_id}` : "design";
        if (!seen.has(key)) seen.set(key, displayLocalized(ref.label, locale, locale));
    }
    return [...seen.values()];
}
