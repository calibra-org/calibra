import { Rss } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { JsonLd } from "#/components/seo/json-ld";
import { blogIndexHref } from "#/lib/blog/paths";
import { BLOG_FEED_PATH, blogStructuredData } from "#/lib/blog/seo";
import type { StorefrontPostCard, StorefrontPostList } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { BlogHero } from "../blog/blog-hero";
import { CategoryChips, type CategoryChip } from "../blog/category-chips";
import { EmptyBlog } from "../blog/empty-blog";
import { LIST_PAGE, LIST_TITLE } from "../blog/frame";
import { EAGER_POST_CARDS, PostGrid } from "../blog/post-card";
import { cn } from "../lib/cn";
import { Breadcrumbs, Container } from "../ui/layout";
import { Pager } from "../ui/pager";
import { FOCUS_RING } from "../ui/styles";

/**
 * The blog's page around its posts (`/blog` and `/blog/page/{n}`): breadcrumbs, heading, subtitle and
 * the feed link. None of it waits for a post, so it is on screen at once and `children`
 * (`BlogIndexView`, or its placeholder) lands under it.
 */
export function BlogIndexFrame({ page, children }: { page: number; children: ReactNode }) {
    const t = useTranslations("bazaar.blog");
    const locale = useLocale();
    const pageLabel = page > 1 ? t("pageOf", { page: formatNumber(page, locale) }) : null;
    return (
        <Container className={LIST_PAGE}>
            <Breadcrumbs
                items={
                    pageLabel
                        ? [{ label: t("heading"), href: routes.blog.generate() }, { label: pageLabel }]
                        : [{ label: t("heading") }]
                }
            />
            <header className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className={LIST_TITLE}>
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
            {children}
        </Container>
    );
}

/**
 * The posts of a blog page, inside {@link BlogIndexFrame}: the top-level categories as chips, the
 * pinned post as a hero on the first page, a grid of twelve posts a page and the pager. The hero's
 * post is not repeated in the grid below it. An empty blog shows an empty state. JSON-LD: the page
 * as a `CollectionPage` and its breadcrumbs.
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
    const jsonLd = blogStructuredData({
        page,
        locale,
        baseUrl,
        title: t("heading"),
        labels: { home: tc("home"), blog: t("heading") },
        posts: list.data,
    });
    return (
        <>
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            {list.data.length > 0 ? <CategoryChips categories={categories} /> : null}
            {list.data.length === 0 ? (
                <EmptyBlog />
            ) : (
                <>
                    {hero ? <BlogHero post={hero} /> : null}
                    {posts.length > 0 ? <PostGrid posts={posts} eager={hero ? 0 : EAGER_POST_CARDS} /> : null}
                    <Pager page={list.meta.page} lastPage={list.meta.last_page} hrefFor={blogIndexHref} />
                </>
            )}
        </>
    );
}
