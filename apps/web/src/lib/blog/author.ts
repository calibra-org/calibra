/**
 * The public byline rule lives in `@raayti/composer/post` (`byline.ts`, with its tests), shared with
 * the API: a real name prints as the author, a login handle, role word or nothing as the shop's
 * editorial desk. Re-exported here so the blog's modules keep one import path.
 */
export { isPublicAuthorName, publicByline, type PublicByline } from "@raayti/composer/post";
