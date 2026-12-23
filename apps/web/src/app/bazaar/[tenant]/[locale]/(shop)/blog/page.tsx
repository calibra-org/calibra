import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { blogMetadata } from "#/lib/blog/seo";
import { PageBoundary } from "#/lib/client/page-boundary";
import { getPostList, getPostTaxonomy, getShopOrigin } from "#/lib/data";
import { BlogPostsSkeleton } from "#/templates/bazaar/blog/skeletons";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { BlogIndexFrame, BlogIndexView } from "#/templates/bazaar/views/blog-index";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale } = await params;
    const [t, baseUrl, shell] = await Promise.all([getTranslations("bazaar.blog"), getShopOrigin(), getBazaarShell()]);
    return blogMetadata({
        page: 1,
        locale,
        baseUrl,
        title: t("heading"),
        description: t("subtitle"),
        image: shell.brand.logoUrl,
    });
}

/**
 * `/blog` (bazaar): the blog's first page, the pinned post as its hero. Cached per shop and locale,
 * tagged `posts` + `posttax` (blog spec §7.6). The heading waits for nothing; the posts stream under it.
 */
export default async function BlogPage({ params }: { params: Params }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <BlogIndexFrame page={1}>
            <PageBoundary fallback={<BlogPostsSkeleton page={1} />}>
                <FirstPosts />
            </PageBoundary>
        </BlogIndexFrame>
    );
}

async function FirstPosts() {
    const [list, pinned, categories, baseUrl] = await Promise.all([
        getPostList(1),
        getPostList(1, { pinned: true }),
        getPostTaxonomy(),
        getShopOrigin(),
    ]);
    if (!list) notFound();
    return <BlogIndexView page={1} list={list} hero={pinned?.data[0] ?? null} categories={categories} baseUrl={baseUrl} />;
}
