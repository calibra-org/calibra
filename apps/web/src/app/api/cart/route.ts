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
