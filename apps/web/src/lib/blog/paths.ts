import { routes } from "#/lib/routes";

/**
 * The blog's locale-less hrefs, built from the route table only, so links, redirects, canonicals and
 * sitemap rows share one spelling. Hand them to the locale-aware `Link`; wrap them in `encodedHref`
 * (and `localizedPath`) for a redirect `Location` or a canonical URL.
 */

/** The kinds of blog archive: a category's or a tag's posts. */
export type ArchiveKind = "category" | "tag";

/** The blog index page `page` (`/blog`, `/blog/page/{n}`): 1 is the index itself. */
export function blogIndexHref(page = 1): string {
    return page > 1 ? routes.blogPage.generate({ page }) : routes.blog.generate();
}

/** An archive's page `page` (`/blog/category/{slug}`, `/blog/tag/{slug}/page/{n}`): 1 is the archive itself. */
export function archiveHref(kind: ArchiveKind, slug: string, page = 1): string {
    if (kind === "category") {
        return page > 1 ? routes.blogCategoryPage.generate({ id: slug, page }) : routes.blogCategory.generate({ id: slug });
    }
    return page > 1 ? routes.blogTagPage.generate({ id: slug, page }) : routes.blogTag.generate({ id: slug });
}
