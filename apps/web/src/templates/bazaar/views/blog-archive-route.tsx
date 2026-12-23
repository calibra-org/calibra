import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { archiveIdParam, blogPageParam } from "#/lib/blog/params";
import { type ArchiveKind } from "#/lib/blog/paths";
import { archiveMetadata } from "#/lib/blog/seo";
import { PageBoundary } from "#/lib/client/page-boundary";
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

import { childCategories } from "../blog/category-chips";
import { BlogArchiveSkeleton } from "../blog/skeletons";

import { BlogArchiveView } from "./blog-archive";

/**
 * The bazaar archive routes' shared loading (`/blog/category/{slug}`, `/blog/tag/{slug}` and their
 * `/page/{n}`), so the four page files stay one line each. The proxy rewrote the slug to the id
 * after checking the signed posts index, and refused pages past the archive's end; a race with that
 * index (the category was deleted, the tag lost its last post) renders the 404 in the page's place.
 */

/** The route's page number: `undefined` (no `[page]` segment) is page 1; a malformed one is `null`. */
function pageOf(raw: string | undefined): number | null {
    return raw === undefined ? 1 : blogPageParam(raw);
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

/**
 * An archive page. A malformed id or page number (the proxy's own 404 path included) answers 404
 * before anything streams, so the status is right; the archive then streams into its placeholder.
 */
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
    return (
        <PageBoundary fallback={<BlogArchiveSkeleton kind={kind} page={page} />}>
            <Archive kind={kind} id={id} page={page} />
        </PageBoundary>
    );
}

async function Archive({ kind, id, page }: { kind: ArchiveKind; id: number; page: number }) {
    if (kind === "category") {
        const [category, list, tree, baseUrl] = await Promise.all([
            getPostCategory(id),
            getPostList(page, { category: id }),
            getPostTaxonomy(),
            getShopOrigin(),
        ]);
        if (!category || !list) notFound();
        return (
            <BlogArchiveView
                kind="category"
                archive={category}
                subcategories={childCategories(tree, id)}
                page={page}
                list={list}
                baseUrl={baseUrl}
            />
        );
    }
    const [tag, list, baseUrl] = await Promise.all([getPostTag(id), getPostList(page, { tag: id }), getShopOrigin()]);
    if (!tag || !list) notFound();
    return <BlogArchiveView kind="tag" archive={tag} page={page} list={list} baseUrl={baseUrl} />;
}
