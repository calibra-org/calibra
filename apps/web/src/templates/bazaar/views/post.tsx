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

/** Past this many outline entries the side column drops its products, so it never outgrows a screen. */
const ASIDE_TOC_WITH_PRODUCTS = 8;

/** A bordered box in the post's side column (from `lg`): a small bold title over its content. */
function AsideBox({ title, id, children }: { title: string; id: string; children: ReactNode }) {
    return (
        <section aria-labelledby={id} className="rounded-card border border-divider bg-surface p-2 pt-4">
            <p id={id} className="mb-1 px-2 text-meta font-bold text-foreground">
                {title}
            </p>
            {children}
        </section>
    );
}

/**
 * A post (`/blog/{slug}`; blog spec §4), laid out like a shop magazine: the breadcrumbs over two
 * columns. The article is one thin-bordered sheet (header, cover, body, end matter); from `lg` a side
 * column beside it pins the numbered outline with its reading progress (H2s only when the full one
 * is long) and, while they fit one screen, up to three of the post's products. It sits under the
 * header and glides with it when the desktop nav row slides away, instead of jumping. Below `lg` the
 * sheet loses its border, the table of contents is one collapsible list (the writer's marker block
 * when there is one, otherwise under the cover) and the top reading bar shows instead. A guide with
 * two picks or more opens with the picks summary after its lede. The end matter: tags, the products
 * the post names, sharing and the RSS line; then the comments (read in the browser, so the shell
 * stays cached); then the previous / next posts and the related posts as cards. An English URL of a post written only in Persian shows it in a `lang="fa" dir="rtl"`
 * region. `preview` is the admin's draft preview: a notice instead of the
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
                  product.name && !product.is_sample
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
    /** The side products stay only while they fit one screen under the outline. */
    const asideProducts = asideToc.length <= ASIDE_TOC_WITH_PRODUCTS ? mentioned : [];
    const aside = withToc || asideProducts.length >= POST_PRODUCTS_MIN;
    return (
        <Container className="pt-4 pb-4 lg:pt-6">
            {jsonLd.map((data, index) => (
                <JsonLd key={index} data={data} />
            ))}
            <ReadingProgress phoneOnly={withToc} />
            <div className="mx-auto w-full max-w-[72rem]">
                {preview ? (
                    <Notice tone="warning" title={t("preview.title")} className="mb-4">
                        {t("preview.notice")}
                    </Notice>
                ) : null}
                <Breadcrumbs
                    size="meta"
                    className="mb-4 lg:mb-5"
                    currentClassName="inline-block max-w-[11rem] truncate align-bottom sm:max-w-[30rem] lg:max-w-[46rem]"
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
                        <aside aria-label={t("asideLabel")} className="hidden lg:block">
                            <div className="sticky top-[calc(var(--sticky-top)+1rem)] flex flex-col gap-4 transition-[top] duration-250 ease-(--ease-out-expo) motion-reduce:transition-none">
                                {withToc ? (
                                    <nav aria-label={t("toc")} className="rounded-card border border-divider bg-surface">
                                        <TocSpy entries={asideToc} steps={{ title: t("toc"), locale }} />
                                    </nav>
                                ) : null}
                                {asideProducts.length >= POST_PRODUCTS_MIN ? (
                                    <AsideBox title={t("postProducts")} id="aside-products">
                                        <PostProductsList products={asideProducts} />
                                    </AsideBox>
                                ) : null}
                            </div>
                        </aside>
                    ) : null}
                </div>
                <div className="mt-8 flex flex-col gap-10 lg:mt-10">
                    <PostNav prev={post.prev} next={post.next} />
                    <RelatedPosts posts={related} />
                </div>
            </div>
        </Container>
    );
}
