import type { PostDocument, PublishWarningInput } from "@raayti/composer/post";

import { type ContentLocale, type LocalizedText, readLocalized } from "#/components/localized/content-locale";

/**
 * The publish dialog's pre-flight list and the sidebar's readiness meter (blog spec §5.3). The checks
 * themselves are `@raayti/composer/post`'s (the API counts the same ones for the posts list); this
 * module adds the editor's side: reading them off the meta form as typed.
 */
export {
    AUTO_EXCERPT_MIN_CHARS,
    headingOrderIssues,
    imagesWithoutAlt,
    postHasContent,
    type PublishBlockerCode,
    publishBlockers,
    type PublishWarning,
    type PublishWarningCode,
    type PublishWarningInput,
    publishWarnings,
    type Readiness,
    readiness,
    READINESS_CHECKS,
} from "@raayti/composer/post";

/** The meta form's fields the readiness checks read (the editor's `PostMetaValues`). */
export interface ReadinessValues {
    cover?: { id?: number } | null;
    excerpt?: LocalizedText;
    seoDescription?: LocalizedText;
    categoryIds?: readonly number[];
}

/**
 * The one input both the sidebar's readiness meter and the publish dialog check, so they always list
 * the same items: the meta form as typed (not as saved) and the body as the editor holds it, in
 * `locale` (the shop's main language: what publishing makes live).
 */
export function readinessInput(values: ReadinessValues, document: PostDocument, locale: ContentLocale): PublishWarningInput {
    return {
        document,
        coverMediaId: values.cover?.id ?? null,
        excerpt: readLocalized(values.excerpt, locale),
        categoryIds: values.categoryIds ?? [],
        seoDescription: readLocalized(values.seoDescription, locale),
    };
}
