import type { PostDocument } from "@raayti/composer/post";
import { Rss } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { JsonLd } from "#/components/seo/json-ld";
import { BLOG_FEED_PATH, postImages, postPath, postStructuredData } from "#/lib/blog/seo";
import { absolute, contentLocale, localizedPath } from "#/lib/content-page/seo";
import { type PostProducts, postLivePicks, postMentionedProducts, postToc } from "#/lib/content/post-body";
import type { Product, StorefrontPost } from "#/lib/data";
import { productImageSrc } from "#/lib/product-image";
import { encodedHref, routes } from "#/lib/routes";

import { QuickPicks } from "../blog/body/blocks";
import { BazaarPostBody } from "../blog/body/post-body";
import { PostCard } from "../blog/post-card";
import { type CommentsCopy, PostComments } from "../blog/post-comments";
import { PostCover } from "../blog/post-cover";
import { PostHeader } from "../blog/post-header";
import { PostNav } from "../blog/post-nav";
import { POST_PRODUCTS_MIN, PostProductsList, PostProductsRail } from "../blog/post-products";
import { PostTags } from "../blog/post-tags";
import { PostTocDisclosure, TOC_ASIDE_MAX, TOC_MIN_HEADINGS } from "../blog/post-toc";
import { ReadingProgress } from "../blog/reading-progress";
import { RelatedPosts } from "../blog/related-posts";
import { PostShareTrigger, ShareBar } from "../blog/share-bar";
import { TocSpy } from "../blog/toc-spy";
import { cn } from "../lib/cn";
import { isSoldOut, productHref } from "../lib/product";
import type { ShellData } from "../shell/load-shell";
import { Breadcrumbs, Container } from "../ui/layout";
import { Notice } from "../ui/notice";
import { FOCUS_RING } from "../ui/styles";

/** A bordered box in the post's side column (from `lg`): a small bold title over its content. */
function AsideBox({ title, id, children }: { title: string; id: string; children: ReactNode }) {
    return (
        <section aria-labelledby={id} className="rounded-card border border-divider bg-surface p-4">
            <p id={id} className="mb-3 border-b border-divider pb-3 text-meta font-bold text-foreground">
                {title}
            </p>
            {children}
        </section>
    );
}

/**
 * A post (`/blog/{slug}`; blog spec §4), laid out like a shop magazine: the breadcrumbs over two
 * columns. The article is one thin-bordered sheet (header, cover, body, end matter) at most 52rem
 * wide; from `lg` a side column beside it holds the table of contents (H2s only when the full one is
 * long), the products the post names and the related posts as thumbnail rows, sticky while it fits
 * the screen. Below `lg` the sheet loses its border, the table of contents is one collapsible list
 * (the writer's marker block when there is one, otherwise under the cover) and the related posts
 * follow the article as cards. A guide with two picks or more opens with the picks summary after its
 * lede. The end matter: tags, the products the post names, sharing and the RSS line; then the
 * comments (read in the browser, so the shell stays cached); then the previous / next posts. An
 * English URL of a post written only in Persian shows it in a `lang="fa" dir="rtl"` region. `preview` is the admin's draft preview: a notice instead of the
 * JSON-LD and the share controls.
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
    const asideToc = toc.length > TOC_ASIDE_MAX ? toc.filter((entry) => entry.level === 2) : toc;
    const neighbours = new Set([post.prev?.slug, post.next?.slug].filter(Boolean));
    const related = post.related.filter((card) => !neighbours.has(card.slug));
    const aside = withToc || mentioned.length >= POST_PRODUCTS_MIN || related.length > 0;
    return (
        <Container className="pt-4 pb-4 lg:pt-6">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <ReadingProgress />
            <div className="mx-auto w-full max-w-[72rem]">
                {preview ? (
                    <Notice tone="warning" title={t("preview.title")} className="mb-4">
                        {t("preview.notice")}
                    </Notice>
                ) : null}
                <Breadcrumbs
                    size="meta"
                    className="mb-4 lg:mb-5"
                    currentClassName="inline-block max-w-[8.5rem] truncate align-bottom sm:max-w-[22rem]"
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
                <div
                    className={cn(
                        "grid grid-cols-1 gap-6",
                        aside && "lg:grid-cols-[minmax(0,1fr)_17rem] xl:grid-cols-[minmax(0,1fr)_18.5rem]",
                    )}
                >
                    <article
                        className={cn(
                            "group/post min-w-0 sm:rounded-card sm:border sm:border-divider sm:bg-surface sm:p-6 lg:p-8 xl:px-10",
                            shown === "fa" && "[font-synthesis-style:none]",
                        )}
                        lang={fallback ? "fa" : undefined}
                        dir={fallback ? "rtl" : undefined}
                    >
                        <PostHeader
                            post={post}
                            brand={shell.brand}
                            share={preview ? undefined : <PostShareTrigger url={url} title={post.title} />}
                            withComments={!preview}
                        />
                        {post.cover ? (
                            <div className="mt-6">
                                <PostCover cover={post.cover} />
                            </div>
                        ) : null}
                        <div className="mt-6 lg:mt-8">
                            {withToc && !hasMarker ? <PostTocDisclosure entries={toc} className="mb-6 lg:hidden" /> : null}
                            <BazaarPostBody
                                doc={doc}
                                refs={post.refs}
                                products={products}
                                locale={shown}
                                eagerImage={!post.cover}
                                intro={<QuickPicks picks={picks} />}
                            />
                        </div>
                        <div className="mt-10 flex flex-col gap-8 border-t border-divider pt-6">
                            <PostTags tags={post.tags} />
                            <PostProductsRail products={mentioned} />
                            {preview ? null : <ShareBar url={url} title={post.title} />}
                            {locale === "fa" ? (
                                <p className="-mt-3 text-meta text-muted-foreground">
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
                        {preview ? null : (
                            <div className="mt-10">
                                <PostComments
                                    postId={post.id}
                                    enabled={post.comments_enabled}
                                    initialCount={post.comment_count}
                                    copy={t.raw("comments") as CommentsCopy}
                                    shopName={shell.brand.name}
                                />
                            </div>
                        )}
                    </article>
                    {aside ? (
                        <aside
                            aria-label={t("asideLabel")}
                            className={cn(
                                "hidden flex-col gap-4 self-start lg:flex",
                                "sticky top-[calc(var(--sticky-top)+1rem)] max-h-[calc(100dvh-var(--sticky-top)-2rem)] overflow-y-auto overscroll-contain scrollbar-thin",
                            )}
                        >
                            {withToc ? (
                                <AsideBox title={t("toc")} id="aside-toc">
                                    <TocSpy entries={asideToc} />
                                </AsideBox>
                            ) : null}
                            {mentioned.length >= POST_PRODUCTS_MIN ? (
                                <AsideBox title={t("postProducts")} id="aside-products">
                                    <PostProductsList products={mentioned} />
                                </AsideBox>
                            ) : null}
                            {related.length > 0 ? (
                                <AsideBox title={t("related")} id="aside-related">
                                    <ul className="-my-1 flex flex-col divide-y divide-divider">
                                        {related.map((card) => (
                                            <li key={card.id} className="py-1">
                                                <PostCard post={card} variant="row" headingAs="h3" />
                                            </li>
                                        ))}
                                    </ul>
                                </AsideBox>
                            ) : null}
                        </aside>
                    ) : null}
                </div>
                <div className="mt-8 flex flex-col gap-10 lg:mt-10">
                    <PostNav prev={post.prev} next={post.next} />
                    <div className={cn(aside && "lg:hidden")}>
                        <RelatedPosts posts={related} />
                    </div>
                </div>
            </div>
        </Container>
    );
}
