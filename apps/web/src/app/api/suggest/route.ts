import { isLocale } from "@calibra/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { productImageSrc } from "#/lib/product-image";

/**
 * `GET /api/suggest?q=…&locale=…` — search-as-you-type for the header. Proxies the catalog's
 * `search` (tenant resolved from the Host, since `/api` sits outside the proxy) and trims each hit
 * to what a suggestion row shows. Never throws: an API hiccup yields an empty list.
 */
export async function GET(request: NextRequest) {
    const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
    const requested = request.nextUrl.searchParams.get("locale") ?? "fa";
    const locale = isLocale(requested) ? requested : "fa";
    if (q.length < 2) return NextResponse.json({ data: [] });
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/products", {
            params: { query: { search: q.slice(0, 80), limit: 6 } },
        });
        const rows = (data?.data ?? [])
            .filter((p) => p.slug)
            .map((p) => ({
                id: p.id,
                name: p.name ?? "",
                slug: p.slug!,
                image: productImageSrc(p),
                price: p.effective_price ?? null,
            }));
        return NextResponse.json({ data: rows }, { headers: { "cache-control": "private, max-age=30" } });
    } catch {
        return NextResponse.json({ data: [] });
    }
}
