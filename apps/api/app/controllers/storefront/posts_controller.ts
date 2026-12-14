import type { HttpContext } from "@adonisjs/core/http";
import { MAX_PINNED_POSTS, POST_ID_PATTERN } from "@raayti/composer/post";

import { storefrontConfig } from "#config/storefront";
import { verifyPostPreviewToken } from "#services/posts/post_preview";
import { postNotFound } from "#services/posts/post_rules";
import {
    loadPostCategory,
    loadPostFeed,
    loadPostIndex,
    loadPostList,
    loadPostPreview,
    loadPostSitemap,
    loadPostTag,
    loadPostTaxonomy,
    loadPublishedPost,
    pagesFor,
    type PostListQuery,
    type StorefrontPostIndex,
} from "#services/posts/published_posts";
import { verifyRevalidateSignature } from "#services/storefront_revalidate/signature";
import { maybeTenantId } from "#services/tenant_context";

/** The header the storefront proxy signs its posts index request with. */
export const POSTS_INDEX_SIGNATURE_HEADER = "x-raayti-posts-index";

const TENANT_HEADER = "x-raayti-tenant";

/** A list page number: a positive integer without leading zeros (Latin digits only). */
const PAGE_NUMBER = /^[1-9]\d{0,5}$/;

/** The single value of a query parameter (`?a=1&a=2` is refused as `null`). */
function single(value: unknown): string | null | undefined {
    if (value === undefined) return undefined;
    return typeof value === "string" ? value : null;
}

function idOf(raw: string): number | null {
    return POST_ID_PATTERN.test(raw) ? Number(raw) : null;
}

function hasArchiveId(archives: StorefrontPostIndex["categories"], id: number): boolean {
    return Object.values(archives).some((archive) => archive.id === id);
}

/**
 * Parses a list query against the cached index: `page` (1-based), at most one of `category` (id),
 * `tag` (id) or `pinned=true`. Anything malformed, an unknown archive or a page past an archive's
 * end is `null` (a 404 with nothing cached); other query parameters are ignored and never keyed.
 * The pinned list has no index entry, so its pages are bounded by the pin cap instead: a page no
 * pinned list can reach is refused before any query.
 */
function parseListQuery(qs: Record<string, unknown>, index: StorefrontPostIndex): PostListQuery | null {
    const page = single(qs.page);
    const category = single(qs.category);
    const tag = single(qs.tag);
    const pinned = single(qs.pinned);
    if (page === null || category === null || tag === null || pinned === null) return null;
    if (page !== undefined && !PAGE_NUMBER.test(page)) return null;
    if (pinned !== undefined && !["true", "1", "false", "0"].includes(pinned)) return null;
    const query: PostListQuery = { page: page === undefined ? 1 : Number(page) };
    const filters = [category !== undefined, tag !== undefined, pinned === "true" || pinned === "1"].filter(Boolean);
    if (filters.length > 1) return null;
    if (category !== undefined) {
        const id = idOf(category);
        if (id === null || !hasArchiveId(index.categories, id)) return null;
        const pages = Object.values(index.categories).find((archive) => archive.id === id)!.pages;
        if (query.page > pages) return null;
        query.category = id;
    } else if (tag !== undefined) {
        const id = idOf(tag);
        if (id === null || !hasArchiveId(index.tags, id)) return null;
        const pages = Object.values(index.tags).find((archive) => archive.id === id)!.pages;
        if (query.page > pages) return null;
        query.tag = id;
    } else if (pinned === "true" || pinned === "1") {
        if (query.page > pagesFor(MAX_PINNED_POSTS)) return null;
        query.pinned = true;
    } else if (query.page > index.blog_pages) {
        return null;
    }
    return query;
}

/**
 * The public blog (blog spec §3.6). Every read but the preview is cached and runs no SQL on a hit
 * (lazy-tenant paths). Ids and archives are checked against the cached index before any other read,
 * and anything that does not exist (a post that is not live, a page past the end, a malformed query)
 * is a 404 that is never cached, so enumerating ids or pages costs one cached index read each.
 */
export default class StorefrontPostsController {
    /**
     * `GET /api/v1/storefront/posts/index` — live slugs, old-slug redirects and archives with page
     * counts (the proxy resolves `/blog/...` against it). With the shared secret configured only the
     * storefront proxy's signed request is served (`x-raayti-posts-index`, HMAC over
     * `t + "." + "posts-index|" + tenant header`, ±300 s); anything else is a 404.
     */
    async index(ctx: HttpContext) {
        const secret = storefrontConfig.postsIndex.secret;
        if (secret) {
            const ref = ctx.request.header(TENANT_HEADER) ?? "";
            const header = ctx.request.header(POSTS_INDEX_SIGNATURE_HEADER);
            if (!verifyRevalidateSignature(`posts-index|${ref}`, header, secret, Math.floor(Date.now() / 1000))) {
                throw postNotFound(ctx);
            }
        }
        return { data: await loadPostIndex() };
    }

    /** `GET /api/v1/storefront/posts` — one page of cards (`page`, `category` | `tag` | `pinned`). */
    async list(ctx: HttpContext) {
        const query = parseListQuery(ctx.request.qs(), await loadPostIndex());
        if (!query) throw postNotFound(ctx);
        const list = await loadPostList(query, ctx.i18n.locale);
        if (!list) throw postNotFound(ctx);
        return list;
    }

    /** `GET /api/v1/storefront/posts/{id}` — one live post, or 404. */
    async show(ctx: HttpContext) {
        const id = idOf(String(ctx.params.id ?? ""));
        if (id === null) throw postNotFound(ctx);
        const index = await loadPostIndex();
        if (!Object.values(index.posts).includes(id)) throw postNotFound(ctx);
        const post = await loadPublishedPost(id, ctx.i18n.locale);
        if (!post) throw postNotFound(ctx);
        return { data: post };
    }

    /** `GET /api/v1/storefront/posts/categories` — the category tree with live post counts. */
    async categories(ctx: HttpContext) {
        return { data: await loadPostTaxonomy(ctx.i18n.locale) };
    }

    /** `GET /api/v1/storefront/posts/categories/{id}` — one category's archive header, or 404. */
    async category(ctx: HttpContext) {
        const id = idOf(String(ctx.params.id ?? ""));
        if (id === null || !hasArchiveId((await loadPostIndex()).categories, id)) throw postNotFound(ctx);
        const category = await loadPostCategory(id, ctx.i18n.locale);
        if (!category) throw postNotFound(ctx);
        return { data: category };
    }

    /** `GET /api/v1/storefront/posts/tags/{id}` — one tag's archive header (a tag with live posts), or 404. */
    async tag(ctx: HttpContext) {
        const id = idOf(String(ctx.params.id ?? ""));
        if (id === null || !hasArchiveId((await loadPostIndex()).tags, id)) throw postNotFound(ctx);
        const tag = await loadPostTag(id, ctx.i18n.locale);
        if (!tag) throw postNotFound(ctx);
        return { data: tag };
    }

    /** `GET /api/v1/storefront/posts/sitemap` — live, indexable posts and archives with `lastmod`. */
    async sitemap() {
        return { data: await loadPostSitemap() };
    }

    /** `GET /api/v1/storefront/posts/feed` — the RSS data: the latest live posts in Persian. */
    async feed() {
        return { data: await loadPostFeed() };
    }

    /**
     * `GET /api/v1/storefront/posts/preview?token=` — a post's DRAFT for the preview link (blog spec
     * §3.8). Never cached (`private, no-store`, `noindex`); 404 for a missing, altered, expired or
     * foreign token, or a post in the trash.
     */
    async preview(ctx: HttpContext) {
        ctx.response.header("Cache-Control", "private, no-store");
        ctx.response.header("X-Robots-Tag", "noindex");
        const token = single(ctx.request.qs().token);
        const tenantId = maybeTenantId();
        const postId = tenantId === null ? null : verifyPostPreviewToken(token ?? null, tenantId);
        if (postId === null) throw postNotFound(ctx);
        const post = await loadPostPreview(postId, ctx.i18n.locale);
        if (!post) throw postNotFound(ctx);
        return { data: post };
    }
}
