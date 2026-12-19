import type { PostDocument } from "@raayti/composer/post";
import { Rss } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { JsonLd } from "#/components/seo/json-ld";
import { BLOG_FEED_PATH, postImages, postPath, postStructuredData } from "#/lib/blog/seo";
import { absolute, contentLocale, localizedPath } from "#/lib/content-page/seo";
import { type PostProducts, postLivePicks, postMentionedProducts, postToc } from "#/lib/content/post-body";
import type { Product, StorefrontPost } from "#/lib/data";
import { productImageSrc } from "#/lib/product-image";
import { encodedHref, routes } from "#/lib/routes";

import { QuickPicks } from "../blog/body/blocks";
import { BazaarPostBody } from "../blog/body/post-body";
import { PostCover } from "../blog/post-cover";
import { PostHeader } from "../blog/post-header";
import { PostNav } from "../blog/post-nav";
import { PostProductsAside, PostProductsRail } from "../blog/post-products";
import { PostTags } from "../blog/post-tags";
import { PostTocAside, PostTocDisclosure, TOC_ASIDE_MAX, TOC_MIN_HEADINGS } from "../blog/post-toc";
import { ReadingProgress } from "../blog/reading-progress";
import { RelatedPosts } from "../blog/related-posts";
import { PostShareTrigger, ShareBar } from "../blog/share-bar";
import { cn } from "../lib/cn";
import { isSoldOut, productHref } from "../lib/product";
import type { ShellData } from "../shell/load-shell";
import { Breadcrumbs, Container } from "../ui/layout";
import { Notice } from "../ui/notice";
import { FOCUS_RING } from "../ui/styles";

/** The reading column every part of the post shares (header, body, end matter): one axis, centred. */
const COLUMN = "mx-auto w-full max-w-[40rem] min-w-0 xl:col-start-2";

/**
 * A post (`/blog/{slug}`; blog spec §4). One centred axis: the header, the body and the end matter
 * share a 40rem column, the cover is wider (up to 64rem) on the same centre, and from `xl` the table
 * of contents (H2s only when the full one is long; the post's products under it when there is no
 * picks summary) sits sticky in the end gutter, 3rem from the text. The breadcrumbs sit on the same
 * axis, the post's title their current crumb.
 * Below `xl` the table of contents is one collapsible list: the writer's marker block when there is
 * one, otherwise under the cover. A guide with two picks or more opens with the picks summary after
 * its lede. The end matter: tags, the products the post names, sharing and the RSS line; then the
 * previous / next posts and «بیشتر بخوانید» (never repeating the previous / next post). An English URL of a post written only in Persian shows
 * it in a `lang="fa" dir="rtl"` region. `preview` is the admin's draft preview: a notice instead of
 * the JSON-LD and the share controls.
 */
export function PostView({
    post,
    products,
    shell,
    baseUrl,
    preview = false,
}: {
    post: StorefrontPost;
    products: PostProducts<Product>;
    shell: ShellData;
    baseUrl: string | null;
    preview?: boolean;
}) {
    const t = useTranslations("bazaar.blog");
    const tc = useTranslations("bazaar.common");
    const locale = useLocale();
    const shown = contentLocale(post, locale);
    const fallback = shown !== locale;
    const doc = post.document as unknown as PostDocument;
    const toc = postToc(doc, "");
    const withToc = toc.length >= TOC_MIN_HEADINGS;
    const hasMarker = (doc?.content ?? []).some((block) => block?.type === "tocMarker");
    const picks = postLivePicks(doc, products, "");
    const mentioned = postMentionedProducts(doc, products);
    const url = baseUrl ? absolute(baseUrl, postPath(post.slug, shown)) : null;
    const jsonLd = preview
        ? []
        : postStructuredData({
              post,
              locale,
              baseUrl,
              shopName: shell.brand.name,
              shopLogo: shell.brand.logoUrl,
              labels: { home: tc("home"), blog: t("heading") },
              images: postImages(post, null),
              mentions: mentioned.flatMap((product) =>
                  product.name
                      ? [
                            {
                                name: product.name,
                                url: localizedPath(encodedHref(productHref(product)), shown),
                                image: productImageSrc(product),
                                price: product.effective_price ?? null,
                                inStock: !isSoldOut(product),
                            },
                        ]
                      : [],
              ),
          });
    /** The side outline keeps to the H2s when the full one would not fit a screen beside the text. */
    const asideToc = toc.length > TOC_ASIDE_MAX ? toc.filter((entry) => entry.level === 2) : toc;
    /** The side product list repeats the picks summary when there is one, so it shows only without it. */
    const asideProducts = picks.length >= 2 ? [] : mentioned;
    const aside = withToc || asideProducts.length >= 2;
    const neighbours = new Set([post.prev?.slug, post.next?.slug].filter(Boolean));
    const related = post.related.filter((card) => !neighbours.has(card.slug));
    return (
        <Container className="pt-4 lg:pt-6">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <ReadingProgress />
            {preview ? (
                <Notice tone="warning" title={t("preview.title")} className="mb-4">
                    {t("preview.notice")}
                </Notice>
            ) : null}
            <article
                className={cn(
                    "group/post grid grid-cols-1 gap-x-12 xl:grid-cols-[minmax(0,1fr)_minmax(0,40rem)_minmax(0,1fr)]",
                    shown === "fa" && "[font-synthesis-style:none]",
                )}
                data-aside={aside ? "yes" : "no"}
                lang={fallback ? "fa" : undefined}
                dir={fallback ? "rtl" : undefined}
            >
                <div className={cn(COLUMN, "pt-2 lg:pt-4")}>
                    <Breadcrumbs
                        size="meta"
                        className="mb-8 lg:mb-10"
                        currentClassName="inline-block max-w-[8.5rem] truncate align-bottom sm:max-w-[18rem]"
                        items={[
                            { label: t("heading"), href: routes.blog.generate() },
                            ...(post.primary_category
                                ? [
                                      {
                                          label: post.primary_category.name,
                                          href: routes.blogCategory.generate({ id: post.primary_category.slug }),
                                      },
                                  ]
                                : []),
                            { label: post.title },
                        ]}
                    />
                    <PostHeader
                        post={post}
                        brand={shell.brand}
                        share={preview ? undefined : <PostShareTrigger url={url} title={post.title} />}
                    />
                </div>
                {post.cover ? (
                    <div className="mx-auto mt-8 w-full max-w-[64rem] lg:mt-10 xl:col-span-3">
                        <PostCover cover={post.cover} />
                    </div>
                ) : null}
                <div className={cn(COLUMN, "mt-8 lg:mt-10")}>
                    {withToc && !hasMarker ? <PostTocDisclosure entries={toc} className="mb-8 xl:hidden" /> : null}
                    <BazaarPostBody
                        doc={doc}
                        refs={post.refs}
                        products={products}
                        locale={shown}
                        eagerImage={!post.cover}
                        intro={<QuickPicks picks={picks} />}
                    />
                    <div className="mt-14 flex flex-col gap-10 border-t border-divider pt-8">
                        <PostTags tags={post.tags} />
                        <PostProductsRail products={mentioned} />
                        {preview ? null : <ShareBar url={url} title={post.title} />}
                        {locale === "fa" ? (
                            <p className="-mt-4 text-meta text-muted-foreground">
                                <a
                                    href={BLOG_FEED_PATH}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 rounded-control hover:text-accent-ink hover:underline hover:underline-offset-[0.4em]",
                                        FOCUS_RING,
                                    )}
                                >
                                    <Rss aria-hidden="true" className="size-3.5" />
                                    {t("rssLine")}
                                </a>
                            </p>
                        ) : null}
                    </div>
                </div>
                {aside ? (
                    <aside
                        className={cn(
                            "hidden w-[14rem] flex-col gap-8 self-start justify-self-start overflow-y-auto overscroll-contain xl:col-start-3 xl:flex",
                            "sticky top-[calc(var(--sticky-top)+2rem)] max-h-[calc(100dvh-var(--sticky-top)-4rem)] scrollbar-thin",
                            post.cover ? "xl:row-start-3" : "xl:row-start-2",
                            "mt-10",
                        )}
                    >
                        {withToc ? <PostTocAside entries={asideToc} /> : null}
                        <PostProductsAside
                            products={asideProducts}
                            className={withToc ? "border-t border-divider pt-6" : undefined}
                        />
                    </aside>
                ) : null}
            </article>
            <div className="mx-auto mt-16 flex w-full max-w-[64rem] flex-col gap-14 border-t border-divider pt-12 lg:mt-20">
                <PostNav prev={post.prev} next={post.next} />
                <RelatedPosts posts={related} />
            </div>
        </Container>
    );
}
