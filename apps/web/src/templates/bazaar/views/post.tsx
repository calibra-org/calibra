import type { PostDocument } from "@raayti/composer/post";
import { useLocale, useTranslations } from "next-intl";

import { JsonLd } from "#/components/seo/json-ld";
import { postContentLocale, postPath, postStructuredData } from "#/lib/blog/seo";
import { absolute } from "#/lib/content-page/seo";
import { type PostProducts, postToc } from "#/lib/content/post-body";
import type { Product, StorefrontPost } from "#/lib/data";
import { routes } from "#/lib/routes";

import { BazaarPostBody } from "../blog/body/post-body";
import { PostCover } from "../blog/post-cover";
import { PostHeader } from "../blog/post-header";
import { PostNav } from "../blog/post-nav";
import { PostTags } from "../blog/post-tags";
import { PostTocAside, PostTocDisclosure, TOC_MIN_HEADINGS } from "../blog/post-toc";
import { RelatedPosts } from "../blog/related-posts";
import { ShareBar } from "../blog/share-bar";
import type { ShellData } from "../shell/load-shell";
import { Breadcrumbs, Container, Separator } from "../ui/layout";
import { Notice } from "../ui/notice";

/** The share images of a post, best first: its Open Graph image, its cover, the shop logo. */
export function postImages(post: StorefrontPost, logoUrl: string | null): string[] {
    const og = post.og_image ? post.refs.media[String(post.og_image.media_id)]?.url : undefined;
    return [og, post.cover?.url, logoUrl ?? undefined].filter(
        (url, index, all): url is string => !!url && all.indexOf(url) === index,
    );
}

/**
 * A post (`/blog/{slug}`; blog spec §7.4): breadcrumbs, the head (category, title, standfirst,
 * author, dates, reading time), the cover, the body in a 68-character column with the sticky table
 * of contents beside it from `lg` (three headings or more; a disclosure above the body below `lg`),
 * then tags, sharing, the previous / next posts and related posts. An English URL of a post written
 * only in Persian shows it in a `lang="fa" dir="rtl"` region. `preview` is the admin's draft preview:
 * a notice instead of the JSON-LD and the share bar.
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
    const shown = postContentLocale(post, locale);
    const fallback = shown !== locale;
    const doc = post.document as unknown as PostDocument;
    const toc = postToc(doc, "");
    const withToc = toc.length >= TOC_MIN_HEADINGS;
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
          });
    return (
        <Container className="flex flex-col gap-5 py-4 pb-bottom-nav lg:gap-8 lg:py-6">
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
                                  href: routes.blogCategory.generate({ id: post.primary_category.slug }),
                              },
                          ]
                        : []),
                    { label: post.title },
                ]}
            />
            <article
                className="flex flex-col gap-6 lg:gap-8"
                lang={fallback ? "fa" : undefined}
                dir={fallback ? "rtl" : undefined}
            >
                <PostHeader post={post} />
                {post.cover ? <PostCover cover={post.cover} /> : null}
                <div className={withToc ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-10" : undefined}>
                    <div className="flex min-w-0 flex-col gap-6">
                        {withToc ? (
                            <div className="mx-auto w-full max-w-[68ch] lg:hidden">
                                <PostTocDisclosure entries={toc} />
                            </div>
                        ) : null}
                        <BazaarPostBody doc={doc} refs={post.refs} products={products} locale={shown} />
                        <div className="mx-auto flex w-full max-w-[68ch] flex-col gap-5">
                            <PostTags tags={post.tags} />
                            {preview ? null : <ShareBar url={url} title={post.title} />}
                        </div>
                    </div>
                    {withToc ? (
                        <aside className="hidden lg:block">
                            <PostTocAside entries={toc} />
                        </aside>
                    ) : null}
                </div>
            </article>
            <Separator />
            <PostNav prev={post.prev} next={post.next} />
            <RelatedPosts posts={post.related} />
        </Container>
    );
}
