import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

import { forgetPostIndex } from "#/lib/blog/proxy-posts";
import { forgetPageIndex } from "#/lib/content-page/proxy-pages";
import { MAX_BODY_BYTES, readDelivery } from "#/lib/revalidate/guard";
import { claimDelivery, releaseDelivery, sharedLedger } from "#/lib/revalidate/shared-ledger";
import { ReplayGuard, SIGNATURE_HEADER, verifySignature } from "#/lib/revalidate/verify";
import { forgetTenantSlug } from "#/lib/tenant/tenant-lookup";

/** Delivery ids seen by this process (replay protection inside the signature window). */
const replays = new ReplayGuard();

/** Never stored, never framed, never indexed: this is a machine endpoint. */
const HEADERS = { "cache-control": "private, no-store", "x-robots-tag": "noindex" } as const;

function answer(status: number, body: Record<string, unknown> | null = null): NextResponse {
    return body === null
        ? new NextResponse(null, { status, headers: HEADERS })
        : NextResponse.json(body, { status, headers: HEADERS });
}

/** The body as text, or `null` when it is larger than {@link MAX_BODY_BYTES} (read as a stream, abandoned past the limit). */
async function readBody(request: Request): Promise<string | null> {
    if (!request.body) return "";
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
}

/**
 * `POST /internal/revalidate` — the API's cache-bust webhook (docs/performance.md §3.4, §8.5). After
 * a write commits, the API posts the shop's slug and the tags it invalidates; each tag is expired at
 * once (`revalidateTag(tag, { expire: 0 })`: the next request reads fresh data, nobody is served the
 * old price). Reachable only on the internal network: the proxy skips `/internal/*` and Caddy answers
 * 404 for it on every public host.
 *
 * A delivery is applied only when:
 * - the HMAC-SHA256 signature (`x-raayti-signature: t=…,v1=…` over `t + "." + body`) matches the
 *   shared `STOREFRONT_REVALIDATE_SECRET`, in constant time;
 * - its timestamp is within ±300 s of this server's clock;
 * - its id was not seen in the last 10 minutes by this replica or, through the shared store, by any
 *   other (a repeat is answered 200 `duplicate` and not re-run, so a sender's retry after a lost
 *   response is harmless and a captured delivery cannot be replayed against another replica);
 * - every tag is a known tag of the named shop (`t:{slug}`, `t:{slug}:{kind}`, `t:{slug}:{product|reviews}:{id}`).
 *   The secret is shared by every shop, so this guards against a sender bug, not a leaked secret.
 *
 * Answers: 204 applied, 200 duplicate, 400 bad body, 401 bad signature, 403 foreign tag, 413 too
 * large, 503 not configured or the cache could not record the expiry (the sender retries).
 */
export async function POST(request: Request): Promise<NextResponse> {
    const secret = process.env.STOREFRONT_REVALIDATE_SECRET;
    if (!secret || secret.length < 32) return answer(503, { error: "not-configured" });
    const body = await readBody(request);
    if (body === null) return answer(413, { error: "too-large" });
    const failure = verifySignature(secret, request.headers.get(SIGNATURE_HEADER), body, Math.floor(Date.now() / 1000));
    if (failure) return answer(401, { error: failure });
    const read = readDelivery(body);
    if (!read.ok) return answer(read.reason === "foreign-tag" ? 403 : 400, { error: read.reason });
    const { delivery } = read;
    const ledger = sharedLedger();
    if (!(await claimDelivery(replays, ledger, delivery.id, Date.now()))) return answer(200, { status: "duplicate" });
    /**
     * The shared ledger first (every replica's handlers read it): when Redis is configured but did not
     * take the write, answer 503 so the API retries. This replica has applied the expiry locally already.
     */
    if (ledger && !(await ledger.write(delivery.tags, { expire: 0 }).catch(() => false))) {
        await releaseDelivery(replays, ledger, delivery.id);
        return answer(503, { error: "cache-unavailable" });
    }
    /** A whole-shop or tenant-profile bust also drops the proxy's cached tenant lookup on this replica. */
    if (delivery.tags.some((tag) => tag === `t:${delivery.tenantSlug}` || tag === `t:${delivery.tenantSlug}:tenant`)) {
        forgetTenantSlug(delivery.tenantSlug);
    }
    /** A whole-shop or page-index bust drops the proxy's cached page index on this replica. */
    if (delivery.tags.some((tag) => tag === `t:${delivery.tenantSlug}` || tag === `t:${delivery.tenantSlug}:pages`)) {
        forgetPageIndex(delivery.tenantSlug);
    }
    /** A whole-shop or posts-index bust drops the proxy's cached posts index on this replica. */
    if (delivery.tags.some((tag) => tag === `t:${delivery.tenantSlug}` || tag === `t:${delivery.tenantSlug}:postindex`)) {
        forgetPostIndex(delivery.tenantSlug);
    }
    try {
        for (const tag of delivery.tags) revalidateTag(tag, { expire: 0 });
    } catch {
        await releaseDelivery(replays, ledger, delivery.id);
        return answer(503, { error: "cache-unavailable" });
    }
    return answer(204);
}
