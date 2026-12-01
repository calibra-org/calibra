import { isLocale } from "@calibra/shared/i18n";
import { type NextRequest, NextResponse } from "next/server";

import { hostTenantRef } from "#/lib/api";
import { tenantKeyOf } from "#/lib/data/public/client";
import { regions } from "#/lib/data/public/shop";
import { tenantSlugForRef } from "#/lib/tenant/tenant-by-ref";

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
        const slug = await tenantSlugForRef(await hostTenantRef());
        if (!slug) return NextResponse.json({ data: [] }, { status: 404 });
        const data = await regions(tenantKeyOf(slug), locale);
        return NextResponse.json({ data }, { headers: { "cache-control": "private, max-age=3600" } });
    } catch {
        return NextResponse.json({ data: [] }, { status: 502 });
    }
}
