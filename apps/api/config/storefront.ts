import env from "#start/env";

/**
 * The storefront revalidation webhook target: `<STOREFRONT_INTERNAL_URL>/internal/revalidate`, or
 * `null` when the base is unset or not an http(s) URL (the webhook is then off and the web's
 * safety TTL is the only freshness bound).
 */
function revalidateUrl(base: string | undefined): string | null {
    if (!base || base.trim() === "") return null;
    try {
        const url = new URL("/internal/revalidate", base.trim());
        return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
    } catch {
        return null;
    }
}

/**
 * API → storefront cache revalidation (see `#services/storefront_revalidate/*` and
 * `apps/web/docs/performance.md` §3.4 / §8.5). Mutable on purpose: specs point it at a fake
 * transport and shorten the coalescing window.
 */
export const storefrontConfig = {
    revalidate: {
        /** Full URL of the web app's signed receiver; `null` disables the webhook. */
        url: revalidateUrl(env.get("STOREFRONT_INTERNAL_URL")),
        /** HMAC-SHA256 secret shared with the web app (`STOREFRONT_REVALIDATE_SECRET`). */
        secret: env.get("STOREFRONT_REVALIDATE_SECRET")?.trim() || null,
        /** Writes for one tenant inside this window are merged into one POST. */
        coalesceMs: 250,
        /** Per-request timeout of one POST. */
        timeoutMs: 3000,
        /** Retries of a failed POST through `StorefrontRevalidateJob` (exponential backoff 1s → 1m). */
        maxRetries: 5,
        /**
         * Above this many per-product tags in one POST the whole shop is purged instead (bare
         * `t:{slug}`): an import touching thousands of products is one cheap purge, not a huge body.
         */
        maxTagsPerRequest: 100,
    },
    /**
     * Audience beacons forwarded by the storefront server (`POST /storefront/visits`, `/vitals`) are
     * signed with the same shared secret (`StorefrontBeaconMiddleware`); `null` refuses them all.
     * Mutable: specs set a test secret.
     */
    beacon: {
        secret: env.get("STOREFRONT_REVALIDATE_SECRET")?.trim() || null,
    },
    /**
     * `GET /storefront/pages/index` lists every live page (unlisted ones and old slugs too): with a
     * secret configured only the storefront proxy's signed request gets it (others: 404). `null`
     * (no secret, a bare local setup) serves it unsigned. Mutable: specs set a test secret.
     */
    pagesIndex: {
        secret: env.get("STOREFRONT_REVALIDATE_SECRET")?.trim() || null,
    },
    /**
     * `GET /storefront/posts/index` lists every live post, old slug and archive (the blog twin of the
     * pages index): with a secret configured only the storefront proxy's signed request gets it
     * (`x-raayti-posts-index`; others: 404). `null` serves it unsigned. Mutable: specs set a test secret.
     */
    postsIndex: {
        secret: env.get("STOREFRONT_REVALIDATE_SECRET")?.trim() || null,
    },
    /**
     * Post preview links (`POST /admin/posts/:id/preview-token`, blog spec §3.8) are HMAC-signed with
     * the shared secret; `null` (a bare local setup) turns preview off (409
     * `E_POST_PREVIEW_UNAVAILABLE`, the admin disables the button). Mutable: specs set a test secret.
     */
    postPreview: {
        secret: env.get("STOREFRONT_REVALIDATE_SECRET")?.trim() || null,
    },
};
