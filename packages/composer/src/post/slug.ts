/**
 * Post slug rules. They live in `@raayti/links` (the admin depends on it, not on the composer) and
 * are re-exported here so `@raayti/composer/post` is the one import for the API and the storefront.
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
