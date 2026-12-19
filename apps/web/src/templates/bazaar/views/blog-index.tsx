import { useLocale, useTranslations } from "next-intl";

import { JsonLd } from "#/components/seo/json-ld";
import { publicByline } from "#/lib/blog/author";
import { blogIndexHref } from "#/lib/blog/paths";
import { blogStructuredData } from "#/lib/blog/seo";
import type { StorefrontPostCard, StorefrontPostList } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { type CategoryTab, CategoryTabs } from "../blog/category-tabs";
import { EmptyBlog } from "../blog/empty-blog";
import { Masthead } from "../blog/masthead";
import { EAGER_POST_CARDS, PostCard, PostGrid, PostShelf } from "../blog/post-card";
import { BlogSectionHeader } from "../blog/section-header";
import { cn } from "../lib/cn";
import { Breadcrumbs, Container } from "../ui/layout";
import { Pager } from "../ui/pager";

/** A category shelf on the first page: the category and its three newest posts the page does not already show. */
export interface BlogShelf {
    category: CategoryTab;
    posts: StorefrontPostCard[];
}

/** The first page's editorial arrangement, decided by the route (`lib/blog/magazine.ts`). */
export interface BlogFront {
    lead: StorefrontPostCard | null;
    /** Listed beside the lead («تازه‌ها»); empty on a small blog. */
    aside: StorefrontPostCard[];
    /** The rest of the page, newest first («تازه‌ترین‌ها»), whole: shelves never take from it. */
    rest: StorefrontPostCard[];
    shelves: BlogShelf[];
}

/**
 * The magazine (`/blog` and its pages). Page 1 reads like a magazine front: the masthead with the
 * section tabs, the lead story (the pinned post, else the newest) with the next four beside it, up
 * to three category shelves, then the rest of the page newest first and the numbered pager. Later
 * pages: breadcrumbs, a compact masthead and the plain grid. An empty blog shows the masthead and an
 * empty state. JSON-LD: the page as a `CollectionPage` and its breadcrumbs.
 */
export function BlogIndexView({
    page,
    list,
    front,
    categories,
    shopName,
    baseUrl,
}: {
    page: number;
    list: StorefrontPostList;
    /** Page 1 only; `null` on later pages. */
    front: BlogFront | null;
    /** The top-level categories (live ones only; `[]` hides the tabs). */
    categories: readonly CategoryTab[];
    shopName: string;
    baseUrl: string | null;
}) {
    const t = useTranslations("bazaar.blog");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const empty = list.data.length === 0;
    const jsonLd = blogStructuredData({
        page,
        locale,
        baseUrl,
        title: t("heading"),
        labels: { home: tc("home"), blog: t("heading") },
        posts: list.data,
    });
    const tabs = empty ? null : <CategoryTabs categories={categories} />;
    const pager = <Pager numbers page={list.meta.page} lastPage={list.meta.last_page} hrefFor={blogIndexHref} className="mt-4" />;

    if (page > 1 || !front) {
        const pageLabel = t("pageOf", { page: formatNumber(page, locale) });
        return (
            <Container className="flex flex-col gap-8 py-6 lg:gap-10 lg:py-8">
                {jsonLd.map((data, index) => (
                    <JsonLd key={index} data={data} />
                ))}
                <Breadcrumbs size="meta" items={[{ label: t("heading"), href: routes.blog.generate() }, { label: pageLabel }]} />
                <Masthead size="compact" title={t("heading")} meta={pageLabel} rss>
                    {tabs}
                </Masthead>
                {empty ? <EmptyBlog /> : <PostGrid posts={list.data} eager={EAGER_POST_CARDS} headingAs="h2" />}
                {pager}
            </Container>
        );
    }

    const { lead, aside, rest, shelves } = front;
    const byline = lead ? publicByline(lead.author_name, shopName) : null;
    return (
        <Container className="flex flex-col gap-14 py-6 lg:gap-20 lg:py-10">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <div className="flex flex-col gap-8 lg:gap-10">
                <Masthead title={t("heading")} description={t("subtitle")} rss>
                    {tabs}
                </Masthead>
                {empty || !lead ? (
                    <EmptyBlog />
                ) : (
                    <div className={cn("grid gap-y-10", aside.length > 0 && "lg:grid-cols-12 lg:gap-x-8")}>
                        <div className={cn(aside.length > 0 && "lg:col-span-8")}>
                            <PostCard
                                post={lead}
                                variant="lead"
                                layout={aside.length > 0 ? "stacked" : "split"}
                                priority
                                showPinned
                                headingAs="h2"
                                byline={byline?.kind === "shop" ? t("shopByline", { shop: byline.name }) : byline?.name}
                            />
                        </div>
                        {aside.length > 0 ? (
                            <section aria-labelledby="blog-latest" className="flex flex-col lg:col-span-4">
                                <BlogSectionHeader id="blog-latest" title={t("latest")} />
                                <ul className="mt-2 divide-y divide-divider">
                                    {aside.map((post) => (
                                        <li key={post.id} className="py-4 last:pb-0">
                                            <PostCard post={post} variant="list" />
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ) : null}
                    </div>
                )}
            </div>
            {shelves.map((shelf) => (
                <section
                    key={shelf.category.id}
                    aria-labelledby={`blog-shelf-${shelf.category.id}`}
                    className="flex flex-col gap-6"
                >
                    <BlogSectionHeader
                        id={`blog-shelf-${shelf.category.id}`}
                        title={shelf.category.name}
                        href={routes.blogCategory.generate({ id: shelf.category.slug })}
                    />
                    <PostShelf posts={shelf.posts} label={shelf.category.name} />
                </section>
            ))}
            {rest.length > 0 ? (
                <section aria-labelledby="blog-newest" className="flex flex-col gap-6">
                    <BlogSectionHeader id="blog-newest" title={t("newest")} />
                    <PostGrid posts={rest} />
                    {pager}
                </section>
            ) : (
                pager
            )}
        </Container>
    );
}
