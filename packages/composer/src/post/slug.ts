/**
 * Post slug rules. They live in `@raayti/links`, which owns the URL rules of every link kind, and
 * are re-exported here so `@raayti/composer/post` is the one import for a post's model.
 */
export {
    BLOG_SEGMENT,
    isValidPostSlug,
    nextFreePostSlug,
    normalizePostSlug,
    POST_ID_PATTERN,
    POST_SLUG_MAX,
    postSlugPath,
    postSlugProblem,
    RESERVED_POST_SLUGS,
} from "@raayti/links";
