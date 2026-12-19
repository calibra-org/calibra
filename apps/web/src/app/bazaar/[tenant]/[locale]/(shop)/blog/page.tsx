import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { arrangeShelves, leadPost, leadRow, MAX_SHELVES, shelfCategories } from "#/lib/blog/magazine";
import { blogMetadata } from "#/lib/blog/seo";
import { getPostList, getPostTaxonomy, getShopOrigin } from "#/lib/data";
import { getBazaarShell } from "#/templates/bazaar/shell/load-shell";
import { BlogIndexView } from "#/templates/bazaar/views/blog-index";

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
 * `/blog` (bazaar): the magazine's front page. The lead story is the pinned post (else the newest),
 * the next four sit beside it, and up to three category shelves follow, their lists read in parallel
 * once the lead row is known (each a cached `postList`; a shelf that fails or cannot fill three
 * fresh posts is left out, never the page). No post shows twice: a shelf takes only posts this page
 * does not already show, and «تازه‌ترین‌ها» lists the rest of the page whole, newest first. Cached per shop and locale, tagged `posts` + `posttax`
 * (blog spec §7.6).
 */
export default async function BlogPage({ params }: { params: Params }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [list, pinned, categories, baseUrl, shell] = await Promise.all([
        getPostList(1),
        getPostList(1, { pinned: true }),
        getPostTaxonomy(),
        getShopOrigin(),
        getBazaarShell(),
    ]);
    if (!list) notFound();
    const row = leadRow(list.data, leadPost(list.data, pinned?.data ?? []));
    const shown = new Set([...(row.lead ? [row.lead.id] : []), ...row.aside.map((post) => post.id)]);
    const shelfOf = row.shelves ? shelfCategories(categories, MAX_SHELVES) : [];
    const shelfLists = await Promise.all(shelfOf.map((category) => getPostList(1, { category: category.id }).catch(() => null)));
    const { shelves, rest } = arrangeShelves({
        categories: shelfOf,
        lists: shelfLists.map((shelf) => shelf?.data ?? null),
        shown,
        rest: row.rest,
    });
    return (
        <BlogIndexView
            page={1}
            list={list}
            front={{ lead: row.lead, aside: row.aside, rest, shelves }}
            categories={categories}
            shopName={shell.brand.name}
            baseUrl={baseUrl}
        />
    );
}
