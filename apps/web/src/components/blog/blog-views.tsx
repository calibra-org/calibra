import type { PostDocument } from "@raayti/composer/post";
import { cn } from "@raayti/shared";
import { Newspaper, Rss } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import Image from "next/image";

import { JsonLd } from "#/components/seo/json-ld";
import { Breadcrumbs } from "#/components/ui/breadcrumbs";
import { buttonClass } from "#/components/ui/button";
import { EmptyState, Notice } from "#/components/ui/misc";
import {
    type ArchiveKind,
    archiveStructuredData,
    BLOG_FEED_PATH,
    blogStructuredData,
    postContentLocale,
    postImages,
    postPath,
    postStructuredData,
} from "#/lib/blog/seo";
import { absolute } from "#/lib/content-page/seo";
import { type PostProducts, postToc } from "#/lib/content/post-body";
import type {
    Product,
    StorefrontPost,
    StorefrontPostCard,
    StorefrontPostCategory,
    StorefrontPostList,
    StorefrontPostTag,
} from "#/lib/data";
import { formatDate, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";

import { DefaultPostBody } from "./post-body";

/**
 * The blog on the default template (blog spec §7.1), pure Tailwind and server-only: the index with
 * its pages, a category's or tag's archive, and a post. Simpler than bazaar on purpose: no hero, an inline table of contents, plain
 * share links and no client islands.
 */

const TOC_MIN_HEADINGS = 3;

/** The blog index page `page` (`/blog`, `/blog/page/{n}`). */
function pageHref(page: number): string {
    return page > 1 ? routes.blogPage.generate({ page }) : routes.blog.generate();
}

/** An archive's page `page` (`/blog/category/{slug}`, `/blog/tag/{slug}/page/{n}`). */
export function defaultArchiveHref(kind: ArchiveKind, slug: string, page = 1): string {
    if (kind === "category") {
        return page > 1 ? routes.blogCategoryPage.generate({ id: slug, page }) : routes.blogCategory.generate({ id: slug });
    }
    return page > 1 ? routes.blogTagPage.generate({ id: slug, page }) : routes.blogTag.generate({ id: slug });
}

/** Covers loaded with priority at the top of a list: the first row from `lg` holds the likely LCP. */
const EAGER_CARDS = 3;

async function PostCard({ post, priority = false }: { post: StorefrontPostCard; priority?: boolean }) {
    const [t, locale] = await Promise.all([getTranslations("Blog"), getLocale()]);
    return (
        <article className="group relative flex flex-col overflow-hidden rounded-xl border border-border bg-surface transition hover:shadow-md">
            <div className="relative aspect-[16/10] bg-muted">
                {post.cover ? (
                    <Image
                        src={post.cover.url}
                        alt={post.cover.alt ?? ""}
                        fill
                        sizes="(min-width: 1024px) 24rem, (min-width: 640px) 50vw, 100vw"
                        priority={priority}
                        className="object-cover"
                    />
                ) : (
                    <span className="absolute inset-0 grid place-items-center text-muted-foreground">
                        <Newspaper aria-hidden="true" className="size-10" />
                    </span>
                )}
            </div>
            <div className="flex flex-1 flex-col gap-2 p-4">
                {post.primary_category ? (
                    <Link
                        href={defaultArchiveHref("category", post.primary_category.slug)}
                        className="relative z-10 self-start text-xs font-semibold text-accent-ink hover:underline"
                    >
                        {post.primary_category.name}
                    </Link>
                ) : null}
                <h2 className="line-clamp-2 text-base font-bold">
                    <Link
                        href={routes.post.generate({ id: post.slug })}
                        className="after:absolute after:inset-0 hover:text-accent-ink"
                    >
                        {post.title}
                    </Link>
                </h2>
                {post.excerpt ? <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">{post.excerpt}</p> : null}
                <p className="mt-auto text-xs text-muted-foreground">
                    <time dateTime={post.published_at}>{formatDate(post.published_at, locale)}</time>
                    {" · "}
                    {t("readingTime", { minutes: formatNumber(post.reading_minutes, locale) })}
                </p>
            </div>
        </article>
    );
}

/** Previous / next links between a list's pages, with «n / last» between them; nothing for a single page. */
async function ListPager({ page, last, hrefFor }: { page: number; last: number; hrefFor: (page: number) => string }) {
    if (last <= 1) return null;
    const [t, locale] = await Promise.all([getTranslations("Blog"), getLocale()]);
    return (
        <nav aria-label={t("pagination")} className="flex items-center justify-center gap-3 text-sm">
            {page > 1 ? (
                <Link href={hrefFor(page - 1)} rel="prev" className={buttonClass("secondary")}>
                    {t("previousPage")}
                </Link>
            ) : null}
            <span className="text-muted-foreground tabular-nums">
                {formatNumber(page, locale)} / {formatNumber(last, locale)}
            </span>
            {page < last ? (
                <Link href={hrefFor(page + 1)} rel="next" className={buttonClass("secondary")}>
                    {t("nextPage")}
                </Link>
            ) : null}
        </nav>
    );
}

/**
 * `/blog/category/{slug}` and `/blog/tag/{slug}` (and their pages) on the default template: the
 * breadcrumbs through a category's ancestors, the heading with the category's description and post
 * count, the posts and the pager. An archive with no live post yet shows an empty state.
 */
export async function DefaultBlogArchive(
    props:
        | { kind: "category"; archive: StorefrontPostCategory; page: number; list: StorefrontPostList; baseUrl: string | null }
        | { kind: "tag"; archive: StorefrontPostTag; page: number; list: StorefrontPostList; baseUrl: string | null },
) {
    const { kind, archive, page, list, baseUrl } = props;
    const [t, tc, locale] = await Promise.all([getTranslations("Blog"), getTranslations("common"), getLocale()]);
    const title = kind === "tag" ? t("archive.tagHeading", { name: archive.name }) : archive.name;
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
    return (
        <div className="flex flex-col gap-6">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <Breadcrumbs
                items={[
                    { label: t("heading"), href: routes.blog.generate() },
                    ...(category?.parents ?? []).map((parent) => ({
                        label: parent.name,
                        href: defaultArchiveHref("category", parent.slug),
                    })),
                    pageLabel ? { label: title, href: defaultArchiveHref(kind, archive.slug) } : { label: title },
                    ...(pageLabel ? [{ label: pageLabel }] : []),
                ]}
            />
            <header className="flex flex-col gap-1" lang={fallback ? "fa" : undefined} dir={fallback ? "rtl" : undefined}>
                {category ? <p className="text-sm text-muted-foreground">{t("archive.category")}</p> : null}
                <h1 className="text-2xl font-extrabold sm:text-3xl">
                    {title}
                    {pageLabel ? <span className="ms-2 text-base font-medium text-muted-foreground">{pageLabel}</span> : null}
                </h1>
                {category?.description ? (
                    <p className="mt-1 max-w-[68ch] text-sm leading-6 text-muted-foreground">{category.description}</p>
                ) : null}
                {archive.post_count > 0 ? (
                    <p className="text-xs text-muted-foreground">
                        {t("archive.postCount", { count: formatNumber(archive.post_count, locale) })}
                    </p>
                ) : null}
            </header>
            {list.data.length === 0 ? (
                <EmptyState
                    icon={<Newspaper aria-hidden="true" />}
                    title={t("archive.emptyTitle")}
                    body={t("archive.emptyBody")}
                    action={
                        <Link href={routes.blog.generate()} className={buttonClass("secondary")}>
                            {t("archive.emptyAction")}
                        </Link>
                    }
                />
            ) : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {list.data.map((post, index) => (
                        <li key={post.id} className="flex [&>article]:flex-1">
                            <PostCard post={post} priority={index < EAGER_CARDS} />
                        </li>
                    ))}
                </ul>
            )}
            <ListPager
                page={page}
                last={list.meta.last_page}
                hrefFor={(target) => defaultArchiveHref(kind, archive.slug, target)}
            />
        </div>
    );
}

/** `/blog` and `/blog/page/{n}` on the default template. */
export async function DefaultBlogIndex({
    page,
    list,
    baseUrl,
}: {
    page: number;
    list: StorefrontPostList;
    baseUrl: string | null;
}) {
    const [t, tc, locale] = await Promise.all([getTranslations("Blog"), getTranslations("common"), getLocale()]);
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
        <div className="flex flex-col gap-6">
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
                <div>
                    <h1 className="text-2xl font-extrabold sm:text-3xl">
                        {t("heading")}
                        {pageLabel ? <span className="ms-2 text-base font-medium text-muted-foreground">{pageLabel}</span> : null}
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
                </div>
                {locale === "fa" ? (
                    <a
                        href={BLOG_FEED_PATH}
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-accent-ink"
                    >
                        <Rss aria-hidden="true" className="size-4" />
                        {t("rss")}
                    </a>
                ) : null}
            </header>
            {list.data.length === 0 ? (
                <EmptyState
                    icon={<Newspaper aria-hidden="true" />}
                    title={t("empty.title")}
                    body={t("empty.body")}
                    action={
                        <Link href={routes.products.generate()} className={buttonClass("secondary")}>
                            {t("empty.action")}
                        </Link>
                    }
                />
            ) : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {list.data.map((post, index) => (
                        <li key={post.id} className="flex [&>article]:flex-1">
                            <PostCard post={post} priority={index < EAGER_CARDS} />
                        </li>
                    ))}
                </ul>
            )}
            <ListPager page={page} last={list.meta.last_page} hrefFor={pageHref} />
        </div>
    );
}

/** A post on the default template; `preview` is the admin's draft preview (a notice, no JSON-LD, no share links). */
export async function DefaultPostView({
    post,
    products,
    baseUrl,
    shopName,
    shopLogo,
    preview = false,
}: {
    post: StorefrontPost;
    products: PostProducts<Product>;
    baseUrl: string | null;
    shopName: string;
    /** The shop logo: the JSON-LD publisher's logo. */
    shopLogo: string | null;
    preview?: boolean;
}) {
    const [t, tc, locale] = await Promise.all([getTranslations("Blog"), getTranslations("common"), getLocale()]);
    const shown = postContentLocale(post, locale);
    const fallback = shown !== locale;
    const doc = post.document as unknown as PostDocument;
    const toc = postToc(doc, "");
    const url = baseUrl ? absolute(baseUrl, postPath(post.slug, shown)) : null;
    const jsonLd = preview
        ? []
        : postStructuredData({
              post,
              locale,
              baseUrl,
              shopName,
              shopLogo,
              labels: { home: tc("home"), blog: t("heading") },
              images: postImages(post, null),
          });
    const published = formatDate(post.published_at, locale);
    const updated = post.content_updated_at ? formatDate(post.content_updated_at, locale) : "";
    const shares = url
        ? [
              {
                  key: "telegram",
                  href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(post.title)}`,
              },
              { key: "whatsapp", href: `https://wa.me/?text=${encodeURIComponent(`${post.title} ${url}`)}` },
              {
                  key: "x",
                  href: `https://x.com/intent/post?url=${encodeURIComponent(url)}&text=${encodeURIComponent(post.title)}`,
              },
          ]
        : [];
    return (
        <div className="flex flex-col gap-6">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            {preview ? (
                <Notice tone="warning" title={t("preview.title")}>
                    {t("preview.notice")}
                </Notice>
            ) : null}
            <Breadcrumbs
                items={[
                    { label: t("heading"), href: routes.blog.generate() },
                    ...(post.primary_category
                        ? [
                              {
                                  label: post.primary_category.name,
                                  href: defaultArchiveHref("category", post.primary_category.slug),
                              },
                          ]
                        : []),
                    { label: post.title },
                ]}
            />
            <article className="flex flex-col gap-6" lang={fallback ? "fa" : undefined} dir={fallback ? "rtl" : undefined}>
                <header className="mx-auto flex w-full max-w-[68ch] flex-col gap-3">
                    {post.primary_category ? (
                        <Link
                            href={defaultArchiveHref("category", post.primary_category.slug)}
                            className="self-start text-sm font-semibold text-accent-ink hover:underline"
                        >
                            {post.primary_category.name}
                        </Link>
                    ) : null}
                    <h1 className="text-2xl leading-10 font-extrabold sm:text-3xl">{post.title}</h1>
                    {post.excerpt ? <p className="leading-7 text-muted-foreground">{post.excerpt}</p> : null}
                    <p className="text-sm text-muted-foreground">
                        {post.author_name ? `${t("by", { name: post.author_name })} · ` : ""}
                        <time dateTime={post.published_at}>{t("published", { date: published })}</time>
                        {updated && updated !== published ? ` · ${t("updated", { date: updated })}` : ""}
                        {" · "}
                        {t("readingTime", { minutes: formatNumber(post.reading_minutes, locale) })}
                    </p>
                </header>
                {post.cover ? (
                    <Image
                        src={post.cover.url}
                        alt={post.cover.alt ?? ""}
                        width={post.cover.width ?? 1200}
                        height={post.cover.height ?? 800}
                        sizes="(min-width: 1024px) 56rem, 100vw"
                        priority
                        className="mx-auto h-auto w-full max-w-4xl rounded-xl"
                    />
                ) : null}
                {toc.length >= TOC_MIN_HEADINGS ? (
                    <nav aria-label={t("toc")} className="mx-auto w-full max-w-[68ch] rounded-xl border border-border p-4">
                        <p className="mb-2 text-sm font-bold">{t("toc")}</p>
                        <ol className="flex flex-col gap-1 text-sm">
                            {toc.map((entry) => (
                                <li key={entry.id} className={cn(entry.level === 3 && "ps-4")}>
                                    <a href={`#${entry.id}`} className="hover:text-accent-ink">
                                        {entry.text}
                                    </a>
                                </li>
                            ))}
                        </ol>
                    </nav>
                ) : null}
                <DefaultPostBody doc={doc} refs={post.refs} products={products} locale={shown} eagerImage={!post.cover} />
                <footer className="mx-auto flex w-full max-w-[68ch] flex-col gap-4">
                    {post.tags.length > 0 ? (
                        <ul aria-label={t("tags")} className="flex flex-wrap gap-2">
                            {post.tags.map((tag) => (
                                <li key={tag.id}>
                                    <Link
                                        href={defaultArchiveHref("tag", tag.slug)}
                                        className="inline-flex rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:border-accent hover:text-accent-ink"
                                    >
                                        {tag.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                    {!preview && shares.length > 0 ? (
                        <p className="flex flex-wrap items-center gap-3 text-sm">
                            <span className="font-bold text-muted-foreground">{t("share.title")}</span>
                            {shares.map((share) => (
                                <a
                                    key={share.key}
                                    href={share.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-accent-ink underline underline-offset-4 hover:no-underline"
                                >
                                    {t(`share.${share.key}`)}
                                </a>
                            ))}
                        </p>
                    ) : null}
                </footer>
            </article>
            {post.prev || post.next ? (
                <nav aria-label={t("postNav")} className="grid gap-3 border-t border-border pt-6 sm:grid-cols-2">
                    {[
                        { post: post.prev, label: t("prev"), rel: "prev" },
                        { post: post.next, label: t("next"), rel: "next" },
                    ].map((side) =>
                        side.post ? (
                            <Link
                                key={side.rel}
                                href={routes.post.generate({ id: side.post.slug })}
                                rel={side.rel}
                                className={cn(
                                    "flex flex-col gap-1 rounded-xl border border-border p-4 hover:border-accent",
                                    side.rel === "next" && "sm:items-end sm:text-end",
                                )}
                            >
                                <span className="text-xs text-muted-foreground">{side.label}</span>
                                <span className="line-clamp-2 font-bold">{side.post.title}</span>
                            </Link>
                        ) : (
                            <span key={side.rel} className="hidden sm:block" />
                        ),
                    )}
                </nav>
            ) : null}
            {post.related.length > 0 ? (
                <section className="flex flex-col gap-3">
                    <h2 className="text-lg font-bold">{t("related")}</h2>
                    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {post.related.map((related) => (
                            <li key={related.id} className="flex [&>article]:flex-1">
                                <PostCard post={related} />
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
        </div>
    );
}
