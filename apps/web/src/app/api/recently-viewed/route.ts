import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { failure, PRIVATE_NO_STORE, requestLocale } from "#/lib/bff-route";
import { toCardProduct } from "#/lib/client/card-product";
import { sessionToken } from "#/lib/session";

/** The most products one read returns (the account page lists up to 50). */
const MAX_LIMIT = 50;

/**
 * `GET /api/recently-viewed?locale=…[&limit=…]` — the signed-in shopper's recently viewed products,
 * newest first, as card data: `{ data: CardProduct[] }`. A guest gets `{ data: null }` without an
 * API call (their list lives in the browser). Personal: never stored by a shared cache.
 */
export async function GET(request: NextRequest) {
    const locale = requestLocale(request);
    if (!(await sessionToken())) return NextResponse.json({ data: null }, { headers: PRIVATE_NO_STORE });
    const requested = Number.parseInt(request.nextUrl.searchParams.get("limit") ?? "", 10);
    const limit = Number.isFinite(requested) ? Math.min(MAX_LIMIT, Math.max(1, requested)) : 12;
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/account/recently-viewed", { params: { query: { limit } } });
        return NextResponse.json(
            { data: (data?.data ?? []).map((row) => toCardProduct(row.product)) },
            { headers: PRIVATE_NO_STORE },
        );
    } catch (error) {
        return failure(error, "account", locale);
    }
}

/**
 * `POST /api/recently-viewed` `{ "product_id": 12 }` — record a signed-in shopper's product view.
 * A plain route handler rather than a server action: server actions run one at a time per page, so
 * a view recorded on every product page would queue in front of the shopper's add-to-cart. Best
 * effort: always 204 (guests keep their list in the browser and need no call at all).
 */
export async function POST(request: NextRequest) {
    /** JSON only: a cross-site page cannot send it without a CORS preflight, so it cannot record views for a visitor. */
    if (!request.headers.get("content-type")?.startsWith("application/json")) return new NextResponse(null, { status: 415 });
    try {
        const body = (await request.json()) as { product_id?: unknown };
        const productId = Number(body.product_id);
        if (Number.isInteger(productId) && productId > 0 && (await sessionToken())) {
            const api = await apiServer({ tenantFromHost: true });
            await api.storefront.POST("/api/v1/account/recently-viewed", { body: { items: [{ product_id: productId }] } });
        }
    } catch {
        /** A missed view never bothers the shopper. */
    }
    return new NextResponse(null, { status: 204 });
}
