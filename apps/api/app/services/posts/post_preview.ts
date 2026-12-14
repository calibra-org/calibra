import type { HttpContext } from "@adonisjs/core/http";
import { BLOG_SEGMENT } from "@raayti/composer/post";

import { storefrontConfig } from "#config/storefront";
import { PageRuleException } from "#exceptions/domain_exceptions";
import { signHmacSha256, verifyHmacSha256 } from "#services/payments/psp_signature";
import { shopUrlFor } from "#services/platform/shop_url";
import { POST_PREVIEW_TTL_SECONDS } from "#services/posts/post_rules";

/**
 * Post preview links (blog spec §3.8): a short-lived token that lets the storefront show a post's
 * DRAFT at `/blog/_preview/<id>?t=<token>`. The token is `v1.<postId>.<exp>.<hex HMAC-SHA256>` over
 * `post-preview|<tenant id>|<post id>|<exp>` with the secret the API shares with the storefront, so
 * it names one post of one shop until `exp` (unix seconds) and cannot be altered or moved to another
 * shop. The storefront never checks it itself: it forwards it to the API's preview read, which calls
 * {@link verifyPostPreviewToken}. Without a configured secret preview is off.
 */

const TOKEN = /^v1\.([1-9]\d{0,17})\.(\d{1,12})\.([0-9a-f]{64})$/;

function payload(tenantId: bigint | number | string, postId: number, exp: number): string {
    return `post-preview|${String(tenantId)}|${postId}|${exp}`;
}

/** 409 `E_POST_PREVIEW_UNAVAILABLE`: no shared secret is configured. */
export function previewUnavailable(ctx: HttpContext | null): PageRuleException {
    const text = "Post preview isn't available for this shop.";
    return new PageRuleException(
        "E_POST_PREVIEW_UNAVAILABLE",
        ctx ? ctx.i18n.t("messages.posts.preview_unavailable", {}, text) : text,
        409,
    );
}

/** Whether preview links can be minted here (the shared secret is set). */
export function previewAvailable(): boolean {
    return storefrontConfig.postPreview.secret !== null;
}

/** Mints a token for `postId` of `tenantId`, valid {@link POST_PREVIEW_TTL_SECONDS} from `nowSeconds`. */
export function mintPostPreviewToken(
    ctx: HttpContext | null,
    tenantId: bigint | number | string,
    postId: number,
    nowSeconds = Math.floor(Date.now() / 1000),
): { token: string; expiresAt: number } {
    const secret = storefrontConfig.postPreview.secret;
    if (!secret) throw previewUnavailable(ctx);
    const exp = nowSeconds + POST_PREVIEW_TTL_SECONDS;
    return { token: `v1.${postId}.${exp}.${signHmacSha256(payload(tenantId, postId, exp), secret)}`, expiresAt: exp };
}

/**
 * The post id a token grants a preview of in `tenantId`, or `null` when it is malformed, altered,
 * minted for another shop, expired, or preview is off.
 */
export function verifyPostPreviewToken(
    token: string | null | undefined,
    tenantId: bigint | number | string,
    nowSeconds = Math.floor(Date.now() / 1000),
): number | null {
    const secret = storefrontConfig.postPreview.secret;
    if (!secret || !token) return null;
    const match = TOKEN.exec(token);
    if (!match) return null;
    const postId = Number(match[1]);
    const exp = Number(match[2]);
    if (!Number.isSafeInteger(postId) || exp <= nowSeconds) return null;
    return verifyHmacSha256(payload(tenantId, postId, exp), match[3], secret) ? postId : null;
}

/** The storefront URL that opens the preview (the shop's own host). */
export function postPreviewUrl(shopSlug: string, postId: number, token: string): string {
    return `${shopUrlFor(shopSlug)}/${BLOG_SEGMENT}/_preview/${postId}?t=${encodeURIComponent(token)}`;
}
