import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { failure, requestLocale } from "#/lib/bff-route";

/**
 * `GET /api/regions/{id}/cities?locale=…` — a province's cities as `{ data: Region[] }`, for the
 * smart address form and the deliver-to picker. Platform reference data, the same for every
 * shopper: the browser may keep it for a day (the URL already carries the shop's Host, the province
 * and the locale). A bad id answers an empty list without calling the API.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const locale = requestLocale(request);
    const { id: raw } = await params;
    const id = Number(raw);
    if (!/^\d{1,9}$/.test(raw) || !Number.isSafeInteger(id) || id <= 0) {
        return NextResponse.json({ data: [] }, { headers: { "cache-control": "public, max-age=86400" } });
    }
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/storefront/regions/{id}/cities", { params: { path: { id } } });
        return NextResponse.json(
            { data: data?.data ?? [] },
            { headers: { "cache-control": "public, max-age=86400, stale-while-revalidate=604800" } },
        );
    } catch (error) {
        return failure(error, "generic", locale);
    }
}
