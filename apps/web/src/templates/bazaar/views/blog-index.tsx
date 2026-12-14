import { Rss } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { JsonLd } from "#/components/seo/json-ld";
import { BLOG_FEED_PATH, blogStructuredData } from "#/lib/blog/seo";
import type { StorefrontPostCard, StorefrontPostList } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { BlogHero } from "../blog/blog-hero";
import { CategoryChips, type CategoryChip } from "../blog/category-chips";
import { EmptyBlog } from "../blog/empty-blog";
import { EAGER_POST_CARDS, PostGrid } from "../blog/post-card";
import { cn } from "../lib/cn";
import { Breadcrumbs, Container } from "../ui/layout";
import { Pager } from "../ui/pager";
import { FOCUS_RING } from "../ui/styles";

/** The blog index page `page` (`/blog`, `/blog/page/{n}`): 1 is the index itself. */
export function blogPageHref(page: number): string {
    return page > 1 ? routes.blogPage.generate({ page }) : routes.blog.generate();
}

/**
 * The blog (`/blog` and its pages): the heading, the top-level categories as chips, the pinned post as
 * a hero on the first page, a grid of twelve posts a page and the pager. The hero's post is not repeated in the grid below it. An empty
 * blog shows an empty state. JSON-LD: the page as a `CollectionPage` and its breadcrumbs.
 */
export function BlogIndexView({
    page,
    list,
    hero,
    categories,
    baseUrl,
}: {
    page: number;
    list: StorefrontPostList;
    hero: StorefrontPostCard | null;
    /** The top-level categories (live ones only; `[]` hides the chips). */
    categories: readonly CategoryChip[];
    baseUrl: string | null;
}) {
    const t = useTranslations("bazaar.blog");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const posts = hero ? list.data.filter((post) => post.id !== hero.id) : list.data;
    const pageLabel = page > 1 ? t("pageOf", { page: formatNumber(page, locale) }) : null;
    const jsonLd = blogStructuredData({
        page,
        locale,
        baseUrl,
        title: t("heading"),
        labels: { home: tc("home"), blog: t("heading") },
        posts: list.data,
    });
    return (
        <Container className="flex flex-col gap-5 py-4 pb-bottom-nav lg:gap-8 lg:py-6">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <Breadcrumbs
                items={
                    page > 1
                        ? [{ label: t("heading"), href: routes.blog.generate() }, { label: pageLabel! }]
                        : [{ label: t("heading") }]
                }
            />
            <header className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className="text-headline font-black text-foreground lg:text-display">
                        {t("heading")}
                        {pageLabel ? (
                            <span className="ms-2 text-title-sm font-medium text-muted-foreground">{pageLabel}</span>
                        ) : null}
                    </h1>
                    <p className="text-body text-muted-foreground">{t("subtitle")}</p>
                </div>
                {locale === "fa" ? (
                    <a
                        href={BLOG_FEED_PATH}
                        className={cn(
                            "inline-flex items-center gap-1.5 rounded-control px-1 py-1 text-body-sm font-medium text-muted-foreground hover:text-accent-ink",
                            FOCUS_RING,
                        )}
                    >
                        <Rss aria-hidden="true" className="size-4" />
                        {t("rss")}
                    </a>
                ) : null}
            </header>
            {list.data.length > 0 ? <CategoryChips categories={categories} /> : null}
            {list.data.length === 0 ? (
                <EmptyBlog />
            ) : (
                <>
                    {hero ? <BlogHero post={hero} /> : null}
                    {posts.length > 0 ? <PostGrid posts={posts} eager={hero ? 0 : EAGER_POST_CARDS} /> : null}
                    <Pager page={list.meta.page} lastPage={list.meta.last_page} hrefFor={blogPageHref} />
                </>
            )}
        </Container>
    );
}
