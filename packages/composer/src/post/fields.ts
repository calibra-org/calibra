/**
 * The text caps of a post's own fields and of its taxonomy, in characters (code points), and the
 * count caps a request is checked against: what the API's validators enforce and the admin's inputs
 * stop at. The body's caps are in `model.ts`.
 */

/** A post's title, excerpt, SEO texts, focus keyword, cover alt text and the note a publish leaves in its version history. */
export const POST_FIELD_MAX = {
    title: 160,
    excerpt: 320,
    seoTitle: 120,
    seoDescription: 320,
    focusKeyword: 80,
    coverAlt: 200,
    versionNote: 200,
} as const;

/** A category's name, description and SEO texts, and a tag's name. */
export const POST_TAXONOMY_FIELD_MAX = {
    categoryName: 80,
    categoryDescription: 500,
    seoTitle: 120,
    seoDescription: 320,
    tagName: 60,
} as const;

/** Most posts one bulk request may name. */
export const POST_BULK_MAX = 100;

/** Categories one post may be filed under. */
export const MAX_CATEGORIES_PER_POST = 5;

/** Tags one post may carry. */
export const MAX_TAGS_PER_POST = 20;

/** Posts an editor may pick to show under a post (the storefront fills the rest automatically). */
export const MAX_RELATED_POSTS = 3;

/** Pinned posts per shop (the `pins/reorder` cap too); the admin's pinned tab asks for this many. */
export const MAX_PINNED_POSTS = 50;

/**
 * The longest slug a request may send for a post, a category or a tag. It is then normalized and
 * cut to the stored `POST_SLUG_MAX` (`@raayti/links`), so this only bounds the raw input.
 */
export const POST_SLUG_INPUT_MAX = 200;
