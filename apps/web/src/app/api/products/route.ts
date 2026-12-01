import { isLocale } from "@calibra/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { hostTenantRef } from "#/lib/api";
import { readCatalogParams, toProductQuery } from "#/lib/catalog-query";
import { toCardProduct } from "#/lib/client/card-product";
import { productListLive, productListPage, type ProductListQuery, sharedListAllowed } from "#/lib/data/public/catalog";
import { tenantKeyOf } from "#/lib/data/public/client";
import { canonicalKey } from "#/lib/data/public/keys";
import { currencyDisplay } from "#/lib/data/public/shop";
import { fallbackMoneyConfig, toMoneyConfig } from "#/lib/format";
import { tenantSlugForRef } from "#/lib/tenant/tenant-by-ref";

/** The largest page a client may ask for (a `limit=1` probe counts results for "show N results"). */
const MAX_LIMIT = 48;
/** The most products one `ids` read returns. */
const MAX_IDS = 24;

/**
 * `GET /api/products?<catalog URL params>&locale=…[&limit=…]` — one page of the catalog for client
 * reads (infinite scroll, filter result counts). Takes exactly the params the listing page URL
 * carries (`q`, `category`, `brand`, `min`, `max`, `in_stock`, `on_sale`, `featured`, `attr`, `sort`,
 * `page`) and translates them with the same `toProductQuery()` the server render uses, so a client
 * page is always the continuation of the server one. Items are trimmed to card fields.
 *
 * `?ids=3,1,2` instead returns exactly those products as cards, in that order (up to
 * {@link MAX_IDS}; unknown or unpublished ids are skipped) — a guest's recently viewed list, read
 * live (each browser's list is its own, so it would only fill the shared cache).
 *
 * The tenant comes from the Host (`/api` sits outside the proxy). Reads go through the same cached,
 * cookie-free loaders as the server render (`lib/data/public/*`), so a scroll page another shopper
 * already loaded costs no API call; filter values the shop does not have are read live. Never throws: an API failure is a 502 with an empty page, which
 * the infinite list shows as a retryable error.
 */
export async function GET(request: NextRequest) {
    const search = request.nextUrl.searchParams;
    const requested = search.get("locale") ?? "fa";
    const locale = isLocale(requested) ? requested : "fa";
    const raw: Record<string, string> = {};
    for (const [key, value] of search.entries()) raw[key] = value;
    const params = readCatalogParams(raw);
    const limitParam = Number.parseInt(search.get("limit") ?? "", 10);
    const idsParam = search.get("ids");
    try {
        const slug = await tenantSlugForRef(await hostTenantRef());
        if (!slug) return NextResponse.json({ data: [], meta: { page: 1, limit: 0, total: 0, lastPage: 0 } }, { status: 404 });
        const tenant = tenantKeyOf(slug);
        const list = async (query: ProductListQuery) =>
            (await sharedListAllowed(tenant, locale, query))
                ? productListPage(tenant, locale, canonicalKey(query))
                : productListLive(tenant, locale, query);
        if (idsParam !== null) {
            const ids = [
                ...new Set(
                    idsParam
                        .split(",")
                        .map((id) => Number.parseInt(id, 10))
                        .filter((id) => Number.isInteger(id) && id > 0),
                ),
            ].slice(0, MAX_IDS);
            if (ids.length === 0) return NextResponse.json({ data: [], meta: { page: 1, limit: 0, total: 0, lastPage: 0 } });
            /** A browser's own id list: every combination would be a new shared entry, so it is read live. */
            const data = await productListLive(tenant, locale, { include: ids.join(","), limit: ids.length });
            const byId = new Map(data.data.map((product) => [product.id, product]));
            const ordered = ids.flatMap((id) => {
                const product = byId.get(id);
                return product ? [toCardProduct(product)] : [];
            });
            return NextResponse.json(
                { data: ordered, meta: { page: 1, limit: ids.length, total: ordered.length, lastPage: 1 } },
                { headers: { "cache-control": "private, max-age=60" } },
            );
        }
        /** The currency only matters for price bounds (major → minor units): skip the round-trip otherwise. */
        const priced = params.min !== undefined || params.max !== undefined;
        const display = priced ? await currencyDisplay(tenant, locale).catch(() => null) : null;
        const money = display ? toMoneyConfig(display, locale) : fallbackMoneyConfig(locale);
        const query = toProductQuery(params, money);
        if (Number.isFinite(limitParam)) query.limit = Math.min(MAX_LIMIT, Math.max(1, limitParam));
        const data = await list(query);
        const body = { data: data.data.map(toCardProduct), meta: data.meta };
        return NextResponse.json(body, { headers: { "cache-control": "private, max-age=30" } });
    } catch {
        return NextResponse.json({ data: [], meta: { page: 1, limit: 0, total: 0, lastPage: 0 } }, { status: 502 });
    }
}
