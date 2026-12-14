import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { DefaultBlogIndex } from "#/components/blog/blog-views";
import { blogPageParam } from "#/lib/blog/params";
import { blogMetadata } from "#/lib/blog/seo";
import { getPostList, getShopOrigin } from "#/lib/data";
import { formatNumber } from "#/lib/format";

type Params = Promise<{ locale: string; page: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, page: raw } = await params;
    const page = blogPageParam(raw);
    if (page === null) return {};
    const [t, baseUrl] = await Promise.all([getTranslations("Blog"), getShopOrigin()]);
    return blogMetadata({
        page,
        locale,
        baseUrl,
        title: t("heading"),
        description: t("subtitle"),
        pageLabel: t("pageOf", { page: formatNumber(page, locale) }),
    });
}

/** `/blog/page/{n}` on the default template (the proxy 301s page 1 and 404s pages past the end). */
export default async function BlogListPage({ params }: { params: Params }) {
    const { locale, page: raw } = await params;
    setRequestLocale(locale);
    const page = blogPageParam(raw);
    if (page === null) notFound();
    const [list, baseUrl] = await Promise.all([getPostList(page), getShopOrigin()]);
    if (!list) notFound();
    return <DefaultBlogIndex page={page} list={list} baseUrl={baseUrl} />;
}
