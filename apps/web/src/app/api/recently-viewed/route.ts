import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { sessionToken } from "#/lib/session";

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
