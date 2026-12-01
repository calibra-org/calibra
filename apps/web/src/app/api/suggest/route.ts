import { isLocale } from "@calibra/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { productImageSrc } from "#/lib/product-image";

/** Product cards a suggestion list shows. */
const PRODUCT_LIMIT = 6;

/**
 * `GET /api/suggest?q=…&locale=…` — search-as-you-type for the header. Proxies the API's
 * `GET /search/suggest` (the shop's typo-tolerant Meilisearch index, or the API's own Postgres
 * fallback; tenant resolved from the Host, since `/api` sits outside the proxy) and trims each hit
 * to what a suggestion row shows: product rows, matching brands (`value` = the `brand=` URL value)
 * and the ids of matching categories (the search panel maps them onto the shop's category tree).
 * Never throws: an API hiccup yields empty lists.
 */
export async function GET(request: NextRequest) {
    const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
    const requested = request.nextUrl.searchParams.get("locale") ?? "fa";
    const locale = isLocale(requested) ? requested : "fa";
    if (q.length < 2) return NextResponse.json({ data: [], brands: [], categories: [] });
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/search/suggest", {
            params: { query: { q: q.slice(0, 120), limit: PRODUCT_LIMIT } },
        });
        const found = data?.data;
        const rows = (found?.products ?? [])
            .filter((p) => p.slug)
            .map((p) => ({
                id: p.id,
                name: p.name ?? "",
                slug: p.slug!,
                image: productImageSrc(p),
                price: p.effective_price ?? null,
            }));
        const brands = (found?.brands ?? []).map((b) => ({ value: b.slug || String(b.id), label: b.name }));
        const categories = (found?.categories ?? []).map((c) => c.id);
        return NextResponse.json({ data: rows, brands, categories }, { headers: { "cache-control": "private, max-age=30" } });
    } catch {
        return NextResponse.json({ data: [], brands: [], categories: [] });
    }
}
