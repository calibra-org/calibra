import "server-only";
import type { StorefrontSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { cacheLife, cacheTag } from "next/cache";

import { isNotFound } from "#/lib/errors";

import { publicApi, type TenantKey } from "./client";
import { LOCAL_ONLY_TAG, tagsFor, tenantTag } from "./tags";

type Schemas = StorefrontSchemas["schemas"];
export type StorefrontPost = Schemas["StorefrontPost"];
export type StorefrontPostCard = Schemas["StorefrontPostCard"];
export type StorefrontPostList = Schemas["StorefrontPostList"];
export type StorefrontPostCategory = Schemas["StorefrontPostCategory"];
export type StorefrontPostCategoryNode = Schemas["StorefrontPostCategoryNode"];
export type StorefrontPostTag = Schemas["StorefrontPostTag"];
export type StorefrontPostFeed = Schemas["StorefrontPostFeed"];
export type StorefrontPostSitemap = Schemas["StorefrontPostSitemap"];

/**
 * One list page of the blog: the index, one category's or tag's archive, or the pinned posts. At
 * most one filter (the API refuses two); `page` is 1-based. The proxy has already refused pages past
 * an archive's end, so every key here names a page that exists.
 */
export interface PostListQuery {
    page: number;
    category?: number;
    tag?: number;
    pinned?: boolean;
}

/**
 * The public blog reads (blog spec §7.3): `'use cache: remote'`, the shop and locale as the first
 * arguments, tagged `t:{slug}` plus the kinds the payload holds (§7.6). A "not found" answer is a
 * race with a hide, a trash or an archive emptying (the proxy only rewrites what the live index
 * lists): it is kept a minute in this replica only ({@link LOCAL_ONLY_TAG}), never shared. Any other
 * failure throws and is never cached.
 */

/** A list page's cards (`GET /storefront/posts`), or `null` when the API answers 404 (an archive that just emptied). */
export async function postList(tenant: TenantKey, locale: Locale, query: PostListQuery): Promise<StorefrontPostList | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "posts"), tenantTag(tenant.slug, "posttax")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/posts", {
            params: {
                query: {
                    page: query.page,
                    ...(query.category !== undefined ? { category: query.category } : {}),
                    ...(query.tag !== undefined ? { tag: query.tag } : {}),
                    ...(query.pinned ? { pinned: true } : {}),
                },
            },
        });
        if (data) return data;
    } catch (error) {
        if (!isNotFound(error)) throw error;
    }
    cacheTag(LOCAL_ONLY_TAG);
    return null;
}

/**
 * A LIVE post's published body and meta (`GET /storefront/posts/{id}`), or `null`. Tagged with the
 * post's own tag, `postrefs` (the refs in its body) and `posts` (its prev / next / related cards).
 */
export async function publishedPost(tenant: TenantKey, locale: Locale, id: number): Promise<StorefrontPost | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(
        ...tagsFor(
            tenant.slug,
            tenantTag(tenant.slug, "post", id),
            tenantTag(tenant.slug, "postrefs"),
            tenantTag(tenant.slug, "posts"),
        ),
    );
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/posts/{id}", {
            params: { path: { id } },
        });
        if (data?.data) return data.data;
    } catch (error) {
        if (!isNotFound(error)) throw error;
    }
    cacheTag(LOCAL_ONLY_TAG);
    return null;
}

/** The public category tree with live post counts (`GET /storefront/posts/categories`). */
export async function postTaxonomy(tenant: TenantKey, locale: Locale): Promise<StorefrontPostCategoryNode[]> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "posttax")));
    const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/posts/categories");
    if (!data?.data) throw new Error(`postTaxonomy(): no categories for "${tenant.slug}"`);
    return data.data;
}

/** One category's archive header (`GET /storefront/posts/categories/{id}`), or `null`. */
export async function postCategory(tenant: TenantKey, locale: Locale, id: number): Promise<StorefrontPostCategory | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "posttax")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/posts/categories/{id}", {
            params: { path: { id } },
        });
        if (data?.data) return data.data;
    } catch (error) {
        if (!isNotFound(error)) throw error;
    }
    cacheTag(LOCAL_ONLY_TAG);
    return null;
}

/** One tag's archive header (`GET /storefront/posts/tags/{id}`), or `null`. */
export async function postTag(tenant: TenantKey, locale: Locale, id: number): Promise<StorefrontPostTag | null> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "posttax")));
    try {
        const { data } = await publicApi(tenant, locale).storefront.GET("/api/v1/storefront/posts/tags/{id}", {
            params: { path: { id } },
        });
        if (data?.data) return data.data;
    } catch (error) {
        if (!isNotFound(error)) throw error;
    }
    cacheTag(LOCAL_ONLY_TAG);
    return null;
}

/** The RSS feed data (`GET /storefront/posts/feed`): Persian only in v1, so it takes no locale. */
export async function postFeed(tenant: TenantKey): Promise<StorefrontPostFeed> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "posts")));
    const { data } = await publicApi(tenant, "fa").storefront.GET("/api/v1/storefront/posts/feed");
    if (!data?.data) throw new Error(`postFeed(): no feed for "${tenant.slug}"`);
    return data.data;
}

/** The blog's sitemap entries (`GET /storefront/posts/sitemap`), tagged with the shop's `sitemap`. */
export async function postSitemap(tenant: TenantKey): Promise<StorefrontPostSitemap> {
    "use cache: remote";
    cacheLife("shop");
    cacheTag(...tagsFor(tenant.slug, tenantTag(tenant.slug, "sitemap")));
    const { data } = await publicApi(tenant, "fa").storefront.GET("/api/v1/storefront/posts/sitemap");
    if (!data?.data) throw new Error(`postSitemap(): no sitemap for "${tenant.slug}"`);
    return data.data;
}
