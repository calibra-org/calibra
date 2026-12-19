import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { archiveIdParam, blogPageParam } from "#/lib/blog/params";
import { type ArchiveKind } from "#/lib/blog/paths";
import { archiveMetadata } from "#/lib/blog/seo";
import {
    getPostCategory,
    getPostList,
    getPostTag,
    getPostTaxonomy,
    getShopOrigin,
    type StorefrontPostCategory,
} from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";

import { childCategories, topCategoryOf } from "../blog/category-tabs";

import { BlogArchiveView } from "./blog-archive";

/**
 * The bazaar archive routes' shared loading (`/blog/category/{slug}`, `/blog/tag/{slug}` and their
 * `/page/{n}`), so the four page files stay one line each. The proxy rewrote the slug to the id
 * after checking the signed posts index, and refused pages past the archive's end; a race with that
 * index (the category was deleted, the tag lost its last post) renders the 404 after the data was
 * awaited, as content pages do.
 */

/** The route's page number: `undefined` (no `[page]` segment) is page 1; a malformed one is `null`. */
function pageOf(raw: string | undefined): number | null {
    return raw === undefined ? 1 : blogPageParam(raw);
}

/** The magazine's newest posts for an archive that has none of its own yet; `[]` on a failure (the empty state still renders). */
async function latestPosts() {
    const list = await getPostList(1).catch(() => null);
    return list?.data.slice(0, 3) ?? [];
}

async function archiveOf(kind: ArchiveKind, id: number) {
    return kind === "category" ? getPostCategory(id) : getPostTag(id);
}

export async function archiveRouteMetadata(
    kind: ArchiveKind,
    params: { locale: string; id: string; page?: string },
): Promise<Metadata> {
    const id = archiveIdParam(params.id);
    const page = pageOf(params.page);
    if (id === null || page === null) return {};
    const archive = await archiveOf(kind, id);
    if (!archive) return {};
    const [t, baseUrl, shell] = await Promise.all([getTranslations("bazaar.blog"), getShopOrigin(), getBazaarShell()]);
    const cover = kind === "category" ? (archive as StorefrontPostCategory).cover?.url : undefined;
    return archiveMetadata({
        kind,
        archive,
        page,
        locale: params.locale,
        baseUrl,
        title: kind === "tag" ? t("archive.tagHeading", { name: archive.name }) : archive.name,
        fallbackDescription: kind === "tag" ? t("archive.tagDescription", { name: archive.name }) : t("subtitle"),
        image: cover ?? shell.brand.logoUrl,
        pageLabel: t("pageOf", { page: formatNumber(page, params.locale) }),
    });
}

export async function ArchiveRoute({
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
        const [category, list, tree, baseUrl] = await Promise.all([
            getPostCategory(id),
            getPostList(page, { category: id }),
            getPostTaxonomy(),
            getShopOrigin(),
        ]);
        if (!category || !list) notFound();
        const latest = list.data.length === 0 ? await latestPosts() : [];
        return (
            <BlogArchiveView
                kind="category"
                archive={category}
                nav={{ sections: tree, activeSection: topCategoryOf(tree, id), subcategories: childCategories(tree, id) }}
                page={page}
                list={list}
                latest={latest}
                baseUrl={baseUrl}
            />
        );
    }
    const [tag, list, baseUrl] = await Promise.all([getPostTag(id), getPostList(page, { tag: id }), getShopOrigin()]);
    if (!tag || !list) notFound();
    const latest = list.data.length === 0 ? await latestPosts() : [];
    return <BlogArchiveView kind="tag" archive={tag} page={page} list={list} latest={latest} baseUrl={baseUrl} />;
}
