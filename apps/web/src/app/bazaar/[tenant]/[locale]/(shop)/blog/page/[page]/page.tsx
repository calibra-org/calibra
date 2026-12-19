import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { blogPageParam } from "#/lib/blog/params";
import { blogMetadata } from "#/lib/blog/seo";
import { getPostList, getPostTaxonomy, getShopOrigin } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { BlogIndexView } from "#/templates/bazaar/views/blog-index";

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
 * the 404 too, after the data was awaited, as content pages do.
 */
export default async function BlogListPage({ params }: { params: Params }) {
    const { locale, page: raw } = await params;
    setRequestLocale(locale);
    const page = blogPageParam(raw);
    if (page === null) notFound();
    const [list, categories, baseUrl, shell] = await Promise.all([
        getPostList(page),
        getPostTaxonomy(),
        getShopOrigin(),
        getBazaarShell(),
    ]);
    if (!list) notFound();
    return (
        <BlogIndexView
            page={page}
            list={list}
            front={null}
            categories={categories}
            shopName={shell.brand.name}
            baseUrl={baseUrl}
        />
    );
}
