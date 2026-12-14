import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { archiveIdParam, blogPageParam } from "#/lib/blog/params";
import { type ArchiveKind } from "#/lib/blog/paths";
import { archiveMetadata } from "#/lib/blog/seo";
import { getPostCategory, getPostList, getPostTag, getShopOrigin, type StorefrontPostCategory } from "#/lib/data";
import { formatNumber } from "#/lib/format";

import { DefaultBlogArchive } from "./blog-views";

/**
 * The default template's archive routes (`/blog/category/{slug}`, `/blog/tag/{slug}` and their
 * `/page/{n}`), shared so the four page files stay thin. The proxy already rewrote the slug to the
 * id and refused pages past the end; an API 404 (a race with that index) renders the 404.
 */

function pageOf(raw: string | undefined): number | null {
    return raw === undefined ? 1 : blogPageParam(raw);
}

export async function defaultArchiveMetadata(
    kind: ArchiveKind,
    params: { locale: string; id: string; page?: string },
): Promise<Metadata> {
    const id = archiveIdParam(params.id);
    const page = pageOf(params.page);
    if (id === null || page === null) return {};
    const archive = kind === "category" ? await getPostCategory(id) : await getPostTag(id);
    if (!archive) return {};
    const [t, baseUrl] = await Promise.all([getTranslations("Blog"), getShopOrigin()]);
    return archiveMetadata({
        kind,
        archive,
        page,
        locale: params.locale,
        baseUrl,
        title: kind === "tag" ? t("archive.tagHeading", { name: archive.name }) : archive.name,
        fallbackDescription: kind === "tag" ? t("archive.tagDescription", { name: archive.name }) : t("subtitle"),
        image: kind === "category" ? ((archive as StorefrontPostCategory).cover?.url ?? null) : null,
        pageLabel: t("pageOf", { page: formatNumber(page, params.locale) }),
    });
}

export async function DefaultArchiveRoute({
    kind,
    params,
}: {
    kind: ArchiveKind;
    params: { locale: string; id: string; page?: string };
}) {
    setRequestLocale(params.locale);
    const id = archiveIdParam(params.id);
    const page = pageOf(params.page);
    if (id === null || page === null) notFound();
    if (kind === "category") {
        const [category, list, baseUrl] = await Promise.all([
            getPostCategory(id),
            getPostList(page, { category: id }),
            getShopOrigin(),
        ]);
        if (!category || !list) notFound();
        return <DefaultBlogArchive kind="category" archive={category} page={page} list={list} baseUrl={baseUrl} />;
    }
    const [tag, list, baseUrl] = await Promise.all([getPostTag(id), getPostList(page, { tag: id }), getShopOrigin()]);
    if (!tag || !list) notFound();
    return <DefaultBlogArchive kind="tag" archive={tag} page={page} list={list} baseUrl={baseUrl} />;
}
