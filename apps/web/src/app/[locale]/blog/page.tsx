import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { DefaultBlogIndex } from "#/components/blog/blog-views";
import { blogMetadata } from "#/lib/blog/seo";
import { getPostList, getShopOrigin } from "#/lib/data";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale } = await params;
    const [t, baseUrl] = await Promise.all([getTranslations("Blog"), getShopOrigin()]);
    return blogMetadata({ page: 1, locale, baseUrl, title: t("heading"), description: t("subtitle") });
}

/** `/blog` on the default template: the blog's first page. */
export default async function BlogPage({ params }: { params: Params }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [list, baseUrl] = await Promise.all([getPostList(1), getShopOrigin()]);
    if (!list) notFound();
    return <DefaultBlogIndex page={1} list={list} baseUrl={baseUrl} />;
}
