import { useLocale, useTranslations } from "next-intl";

import { JsonLd } from "#/components/seo/json-ld";
import { archiveHref, type ArchiveKind } from "#/lib/blog/paths";
import { archiveStructuredData } from "#/lib/blog/seo";
import { contentLocale } from "#/lib/content-page/seo";
import type { StorefrontPostCard, StorefrontPostCategory, StorefrontPostList, StorefrontPostTag } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { routes } from "#/lib/routes";

import { PostImage } from "../blog/body/post-image";
import { type CategoryTab, CategoryTabs } from "../blog/category-tabs";
import { EmptyBlog } from "../blog/empty-blog";
import { Masthead } from "../blog/masthead";
import { EAGER_POST_CARDS, PostCard, PostGrid } from "../blog/post-card";
import { cn } from "../lib/cn";
import { type Crumb, Breadcrumbs, Container } from "../ui/layout";
import { ShopLink } from "../ui/link";
import { Pager } from "../ui/pager";
import { FOCUS_RING } from "../ui/styles";

/** The heading an archive's metadata and breadcrumbs use: a category's name, a tag's name after «برچسب:». */
export function useArchiveTitle(kind: ArchiveKind, name: string): string {
    const t = useTranslations("bazaar.blog.archive");
    return kind === "tag" ? t("tagHeading", { name }) : name;
}

/** What a category archive adds: the magazine's sections (tabs), the one to mark, and its subcategories. */
interface CategoryNav {
    /** The top-level categories (the tabs). */
    sections: readonly CategoryTab[];
    /** The tab to mark: this category or its top-level ancestor. */
    activeSection: number | null;
    subcategories: readonly CategoryTab[];
}

/**
 * A category's or tag's archive (`/blog/category/{slug}`, `/blog/tag/{slug}` and their pages).
 * A category: breadcrumbs through its ancestors, its cover as a wide band when it has one, the
 * masthead (kicker, name, description, post count), the magazine's section tabs with its section
 * marked and its subcategories as quiet links; page 1 opens with its newest post as a lead beside its
 * cover. A tag: the masthead with «#name», no tabs, no lead. Then the grid and the numbered pager.
 * An archive with no live post yet shows an empty state with the magazine's newest posts. JSON-LD:
 * the page as a `CollectionPage` and its breadcrumbs. A name written only in Persian keeps
 * `lang="fa"` on English pages.
 */
export function BlogArchiveView(
    props:
        | {
              kind: "category";
              archive: StorefrontPostCategory;
              nav: CategoryNav;
              page: number;
              list: StorefrontPostList;
              /** The magazine's newest posts, for an empty archive. */
              latest: readonly StorefrontPostCard[];
              baseUrl: string | null;
          }
        | {
              kind: "tag";
              archive: StorefrontPostTag;
              page: number;
              list: StorefrontPostList;
              latest: readonly StorefrontPostCard[];
              baseUrl: string | null;
          },
) {
    const { kind, archive, page, list, latest, baseUrl } = props;
    const t = useTranslations("bazaar.blog");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const title = useArchiveTitle(kind, archive.name);
    const fallback = contentLocale(archive, locale) !== locale;
    const pageLabel = page > 1 ? t("pageOf", { page: formatNumber(page, locale) }) : null;
    const category = props.kind === "category" ? props.archive : null;
    const nav = props.kind === "category" ? props.nav : null;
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
        ...(pageLabel ? [{ label: title, href: archiveHref(kind, archive.slug, 1) }, { label: pageLabel }] : [{ label: title }]),
    ];
    const empty = list.data.length === 0;
    /** A category's first page leads with its newest post; an archive of one post shows it as that lead too, never a lone grid card. */
    const lead = page === 1 && (list.data.length === 1 || (kind === "category" && list.data.length > 1)) ? list.data[0]! : null;
    const grid = lead ? list.data.slice(1) : list.data;
    const count = archive.post_count > 0 ? t("archive.postCount", { count: formatNumber(archive.post_count, locale) }) : null;
    const name =
        kind === "tag" ? (
            <>
                <span className="text-muted-foreground/50">#</span>
                {archive.name}
            </>
        ) : (
            archive.name
        );
    return (
        <Container className="flex flex-col gap-8 py-6 pb-bottom-nav lg:gap-10 lg:py-8">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <Breadcrumbs size="meta" items={crumbs} />
            {category?.cover && page === 1 ? (
                <div className="relative isolate -mx-4 -mt-2 aspect-[21/9] overflow-hidden bg-muted media-shimmer sm:mx-0 sm:rounded-banner lg:-mt-4">
                    <PostImage
                        src={category.cover.url}
                        alt={category.cover.alt ?? ""}
                        width={category.cover.width}
                        height={category.cover.height}
                        sizes="(min-width: 1344px) 84rem, 100vw"
                        priority
                        className="absolute inset-0 size-full object-cover"
                    />
                </div>
            ) : null}
            <Masthead
                kicker={kind === "category" ? t("archive.categoryKicker") : t("archive.tagKicker")}
                title={name}
                description={category?.description}
                lede
                meta={pageLabel ? [count, pageLabel].filter(Boolean).join(" · ") : count}
                size={page > 1 ? "compact" : "large"}
                lang={fallback ? "fa" : undefined}
                className={cn(!nav && "border-b border-divider pb-8")}
            >
                {nav && nav.subcategories.length > 0 ? (
                    <nav aria-label={t("subcategories")} className="-mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-meta text-muted-foreground">{t("subcategories")}:</span>
                        {nav.subcategories.map((sub) => (
                            <ShopLink
                                key={sub.id}
                                href={routes.blogCategory.generate({ id: sub.slug })}
                                className={cn(
                                    "rounded-pill bg-muted px-3 py-1 text-meta font-medium text-foreground transition-colors hover:bg-accent-soft hover:text-accent-ink",
                                    FOCUS_RING,
                                )}
                            >
                                {sub.name}
                            </ShopLink>
                        ))}
                    </nav>
                ) : null}
                {nav ? <CategoryTabs categories={nav.sections} activeId={nav.activeSection ?? archive.id} /> : null}
            </Masthead>
            {empty ? (
                <EmptyBlog variant="archive" others={latest} />
            ) : (
                <>
                    {lead ? <PostCard post={lead} variant="lead" layout="split" priority headingAs="h2" /> : null}
                    {grid.length > 0 ? (
                        <PostGrid
                            posts={grid}
                            eager={lead ? 0 : EAGER_POST_CARDS}
                            headingAs="h2"
                            className={cn(lead && "mt-6")}
                        />
                    ) : null}
                    <Pager
                        numbers
                        page={list.meta.page}
                        lastPage={list.meta.last_page}
                        hrefFor={(target) => archiveHref(kind, archive.slug, target)}
                        className="mt-4"
                    />
                </>
            )}
        </Container>
    );
}
