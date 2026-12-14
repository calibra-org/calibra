import { useLocale, useTranslations } from "next-intl";

import { JsonLd } from "#/components/seo/json-ld";
import { type ArchiveKind, archiveStructuredData, postContentLocale } from "#/lib/blog/seo";
import type { StorefrontPostCategory, StorefrontPostList, StorefrontPostTag } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { CategoryChips, type CategoryChip } from "../blog/category-chips";
import { EmptyBlog } from "../blog/empty-blog";
import { EAGER_POST_CARDS, PostGrid } from "../blog/post-card";
import { type Crumb, Breadcrumbs, Container } from "../ui/layout";
import { Pager } from "../ui/pager";

/** An archive's page `page` (`/blog/category/{slug}`, `/blog/tag/{slug}/page/{n}`): 1 is the archive itself. */
export function archivePageHref(kind: ArchiveKind, slug: string, page: number): string {
    if (kind === "category") {
        return page > 1 ? routes.blogCategoryPage.generate({ id: slug, page }) : routes.blogCategory.generate({ id: slug });
    }
    return page > 1 ? routes.blogTagPage.generate({ id: slug, page }) : routes.blogTag.generate({ id: slug });
}

/** The heading an archive shows: a category's name, a tag's name after «برچسب:». */
export function useArchiveTitle(kind: ArchiveKind, name: string): string {
    const t = useTranslations("bazaar.blog.archive");
    return kind === "tag" ? t("tagHeading", { name }) : name;
}

/**
 * A category's or tag's archive (`/blog/category/{slug}`, `/blog/tag/{slug}` and their pages): the
 * breadcrumbs (through a category's ancestors), the heading with the category's description and the
 * live post count, a category's subcategories as chips, a grid of twelve posts a page and the pager.
 * An archive with no live post yet (a new category) shows an empty state. JSON-LD: the page as a
 * `CollectionPage` and its breadcrumbs. A name written only in Persian keeps `lang="fa"` on English
 * pages.
 */
export function BlogArchiveView(
    props:
        | {
              kind: "category";
              archive: StorefrontPostCategory;
              subcategories: readonly CategoryChip[];
              page: number;
              list: StorefrontPostList;
              baseUrl: string | null;
          }
        | {
              kind: "tag";
              archive: StorefrontPostTag;
              page: number;
              list: StorefrontPostList;
              baseUrl: string | null;
          },
) {
    const { kind, archive, page, list, baseUrl } = props;
    const t = useTranslations("bazaar.blog");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const title = useArchiveTitle(kind, archive.name);
    const fallback = postContentLocale(archive, locale) !== locale;
    const pageLabel = page > 1 ? t("pageOf", { page: formatNumber(page, locale) }) : null;
    const category = props.kind === "category" ? props.archive : null;
    const jsonLd = archiveStructuredData({
        kind,
        archive,
        page,
        locale,
        baseUrl,
        title,
        labels: { home: tc("home"), blog: t("heading") },
        posts: list.data,
    });
    const crumbs: Crumb[] = [
        { label: t("heading"), href: routes.blog.generate() },
        ...(category?.parents ?? []).map((parent) => ({
            label: parent.name,
            href: routes.blogCategory.generate({ id: parent.slug }),
        })),
        pageLabel ? { label: title, href: archivePageHref(kind, archive.slug, 1) } : { label: title },
        ...(pageLabel ? [{ label: pageLabel }] : []),
    ];
    return (
        <Container className="flex flex-col gap-5 py-4 pb-bottom-nav lg:gap-8 lg:py-6">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <Breadcrumbs items={crumbs} />
            <header className="flex flex-col gap-1" lang={fallback ? "fa" : undefined} dir={fallback ? "rtl" : undefined}>
                {kind === "category" ? (
                    <p className="text-body-sm font-medium text-muted-foreground">{t("archive.category")}</p>
                ) : null}
                <h1 className="text-headline font-black text-foreground lg:text-display">
                    {title}
                    {pageLabel ? <span className="ms-2 text-title-sm font-medium text-muted-foreground">{pageLabel}</span> : null}
                </h1>
                {category?.description ? (
                    <p className="max-w-[68ch] text-body leading-7 text-muted-foreground">{category.description}</p>
                ) : null}
                {archive.post_count > 0 ? (
                    <p className="text-body-sm text-muted-foreground">
                        {t("archive.postCount", { count: formatNumber(archive.post_count, locale) })}
                    </p>
                ) : null}
            </header>
            {props.kind === "category" ? <CategoryChips categories={props.subcategories} activeId={archive.id} /> : null}
            {list.data.length === 0 ? (
                <EmptyBlog archive />
            ) : (
                <>
                    <PostGrid posts={list.data} eager={EAGER_POST_CARDS} />
                    <Pager
                        page={list.meta.page}
                        lastPage={list.meta.last_page}
                        hrefFor={(target) => archivePageHref(kind, archive.slug, target)}
                    />
                </>
            )}
        </Container>
    );
}
