import { isLocale } from "@calibra/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { readCatalogParams, toProductQuery } from "#/lib/catalog-query";
import { toCardProduct } from "#/lib/client/card-product";
import { fallbackMoneyConfig, toMoneyConfig } from "#/lib/format";

/** The largest page a client may ask for (a `limit=1` probe counts results for "show N results"). */
const MAX_LIMIT = 48;

/**
 * `GET /api/products?<catalog URL params>&locale=…[&limit=…]` — one page of the catalog for client
 * reads (infinite scroll, filter result counts). Takes exactly the params the listing page URL
 * carries (`q`, `category`, `brand`, `min`, `max`, `in_stock`, `on_sale`, `featured`, `attr`, `sort`,
 * `page`) and translates them with the same `toProductQuery()` the server render uses, so a client
 * page is always the continuation of the server one. Items are trimmed to card fields.
 *
 * The tenant comes from the Host (`/api` sits outside the proxy). Never throws: an API failure is a
 * 502 with an empty page, which the infinite list shows as a retryable error.
 */
export async function GET(request: NextRequest) {
    const search = request.nextUrl.searchParams;
    const requested = search.get("locale") ?? "fa";
    const locale = isLocale(requested) ? requested : "fa";
    const raw: Record<string, string> = {};
    for (const [key, value] of search.entries()) raw[key] = value;
    const params = readCatalogParams(raw);
    const limitParam = Number.parseInt(search.get("limit") ?? "", 10);
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        /** The currency only matters for price bounds (major → minor units): skip the round-trip otherwise. */
        const priced = params.min !== undefined || params.max !== undefined;
        const currency = priced ? await api.storefront.GET("/api/v1/currency").catch(() => null) : null;
        const money = currency?.data ? toMoneyConfig(currency.data.data.display, locale) : fallbackMoneyConfig(locale);
        const query = toProductQuery(params, money);
        if (Number.isFinite(limitParam)) query.limit = Math.min(MAX_LIMIT, Math.max(1, limitParam));
        const { data } = await api.storefront.GET("/api/v1/products", { params: { query } });
        const body = {
            data: (data?.data ?? []).map(toCardProduct),
            meta: data?.meta ?? { page: query.page, limit: query.limit, total: 0, lastPage: 0 },
        };
        return NextResponse.json(body, { headers: { "cache-control": "private, max-age=30" } });
    } catch {
        return NextResponse.json({ data: [], meta: { page: 1, limit: 0, total: 0, lastPage: 0 } }, { status: 502 });
    }
}
