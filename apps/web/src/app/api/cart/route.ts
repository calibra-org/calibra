import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { failure, PRIVATE_NO_STORE, requestLocale } from "#/lib/bff-route";
import { cartToken, sessionToken } from "#/lib/session";

/**
 * `GET /api/cart?locale=…` — the shopper's cart as `{ data: Cart | null }`: the client cache's
 * read path (`useCart().refetch()`, the refetch after the tab was hidden a while, checkout's reload
 * after a refusal). Like a render, it never creates a cart: no cart cookie and no session answers
 * `null` without calling the API. A failure is a translated `ActionFailure` with the API's status.
 */
export async function GET(request: NextRequest) {
    const locale = requestLocale(request);
    const [cart, session] = await Promise.all([cartToken(), sessionToken()]);
    if (!cart && !session) return NextResponse.json({ data: null }, { headers: PRIVATE_NO_STORE });
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/cart");
        return NextResponse.json({ data: data?.data ?? null }, { headers: PRIVATE_NO_STORE });
    } catch (error) {
        return failure(error, "cart", locale);
    }
}

/**
 * `POST /api/cart?locale=…` — open this browser's cart before its first add-to-cart, answering
 * `{ data: Cart }` (empty for a guest). The API creates a guest cart on its first cart request and
 * hands back the `cart_token` cookie, which `apiServer()` mirrors onto the shop domain here, in a
 * route handler, rather than inside the add-to-cart server action: Next empties the browser's whole
 * router cache whenever a server action sets a cookie, and every visible eager link then downloaded
 * its page again (≈ 650 KB on the first add, verification finding 4). A browser that already has a
 * cart (or a session) gets it back unchanged. Same-origin JSON only (`Sec-Fetch-Site`), so another
 * site cannot plant a cart in a shopper's browser.
 */
export async function POST(request: NextRequest) {
    const locale = requestLocale(request);
    if (request.headers.get("sec-fetch-site") !== "same-origin") {
        return NextResponse.json({ data: null }, { status: 403, headers: PRIVATE_NO_STORE });
    }
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/cart");
        return NextResponse.json({ data: data?.data ?? null }, { headers: PRIVATE_NO_STORE });
    } catch (error) {
        return failure(error, "cart", locale);
    }
}
