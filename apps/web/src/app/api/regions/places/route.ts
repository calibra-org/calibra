import { type NextRequest, NextResponse } from "next/server";

import { hostTenantRef } from "#/lib/api";
import { failure, requestLocale } from "#/lib/bff-route";
import { tenantKeyOf } from "#/lib/data/public/client";
import { places } from "#/lib/data/public/shop";
import { tenantSlugForRef } from "#/lib/tenant/tenant-by-ref";

/**
 * `GET /api/regions/places?locale=…`: every province with its cities as `{ data: ProvincePlaces[] }`
 * (about 15 KB on the wire), for the deliver-to picker, which searches the whole country by city
 * name. Platform reference data, the same for every shopper: the browser may keep it for a day.
 */
export async function GET(request: NextRequest) {
    const locale = requestLocale(request);
    try {
        const slug = await tenantSlugForRef(await hostTenantRef());
        if (!slug) return NextResponse.json({ data: [] }, { status: 404 });
        const data = await places(tenantKeyOf(slug), locale);
        return NextResponse.json(
            { data },
            { headers: { "cache-control": "public, max-age=86400, stale-while-revalidate=604800" } },
        );
    } catch (error) {
        return failure(error, "generic", locale);
    }
}
