import { isLocale } from "@calibra/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";

/**
 * `GET /api/regions?locale=…` — the provinces a shopper can deliver to (Iran), for the deliver-to
 * sheet, which asks only when it opens instead of every page carrying the list. Platform reference
 * data: the same for every shop, so the browser may keep it for an hour. The tenant comes from the
 * Host (`/api` sits outside the proxy). Never throws: an API failure is a 502 with an empty list.
 */
export async function GET(request: NextRequest) {
    const requested = request.nextUrl.searchParams.get("locale") ?? "fa";
    const locale = isLocale(requested) ? requested : "fa";
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/storefront/regions", { params: { query: { country: "IR" } } });
        return NextResponse.json({ data: data?.data ?? [] }, { headers: { "cache-control": "private, max-age=3600" } });
    } catch {
        return NextResponse.json({ data: [] }, { status: 502 });
    }
}
