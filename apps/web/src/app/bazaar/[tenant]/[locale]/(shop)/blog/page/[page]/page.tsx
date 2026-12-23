import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { blogPageParam } from "#/lib/blog/params";
import { blogMetadata } from "#/lib/blog/seo";
import { PageBoundary } from "#/lib/client/page-boundary";
import { getPostList, getPostTaxonomy, getShopOrigin } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { BlogPostsSkeleton } from "#/templates/bazaar/blog/skeletons";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { BlogIndexFrame, BlogIndexView } from "#/templates/bazaar/views/blog-index";

type Params = Promise<{ locale: string; page: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, page: raw } = await params;
    const page = blogPageParam(raw);
    if (page === null) return {};
    const [t, baseUrl, shell] = await Promise.all([getTranslations("bazaar.blog"), getShopOrigin(), getBazaarShell()]);
    return blogMetadata({
        page,
        locale,
        baseUrl,
        title: t("heading"),
        description: t("subtitle"),
        image: shell.brand.logoUrl,
        pageLabel: t("pageOf", { page: formatNumber(page, locale) }),
    });
}

/**
 * `/blog/page/{n}` (bazaar): a later page of the blog. Page 1 is a 301 to `/blog` and a page past the
 * end a 404, both in the proxy; an API 404 here (the index changed since the proxy read it) renders
 * the 404 in the posts' place.
 */
export default async function BlogListPage({ params }: { params: Params }) {
    const { locale, page: raw } = await params;
    setRequestLocale(locale);
    const page = blogPageParam(raw);
    if (page === null) notFound();
    return (
        <BlogIndexFrame page={page}>
            <PageBoundary fallback={<BlogPostsSkeleton page={page} />}>
                <Posts page={page} />
            </PageBoundary>
        </BlogIndexFrame>
    );
}

async function Posts({ page }: { page: number }) {
    const [list, categories, baseUrl] = await Promise.all([getPostList(page), getPostTaxonomy(), getShopOrigin()]);
    if (!list) notFound();
    return <BlogIndexView page={page} list={list} hero={null} categories={categories} baseUrl={baseUrl} />;
}
