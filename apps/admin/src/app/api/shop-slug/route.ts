import type { NextRequest } from "next/server";

import { bearerApiServer } from "#/lib/api";
import { clientIpHeaders } from "#/lib/api-origin";
import { getSession } from "#/lib/auth";
import { readSlugVerdict } from "#/lib/shops/new-shop";

/**
 * The live address check of `/shops/new`: `GET ?slug=bahar` → the API's verdict (`GET
 * /api/v1/signup/slug-check`), or `null` when it cannot answer (a closed sign-up, the per-IP limit), and the
 * form then stays silent. A route handler and not a server action, because actions run one after
 * another: a check in flight would hold the submit behind it. For signed-in people only.
 */
export async function GET(request: NextRequest) {
    const noStore = { headers: { "Cache-Control": "no-store" } };
    if ((await getSession()) === null) return Response.json(null, { status: 401, ...noStore });
    const slug = request.nextUrl.searchParams.get("slug")?.trim().slice(0, 100) ?? "";
    if (slug === "") return Response.json(null, noStore);
    try {
        const api = bearerApiServer({ headers: clientIpHeaders(request.headers) });
        const { data } = await api.storefront.GET("/api/v1/signup/slug-check", { params: { query: { slug } } });
        return Response.json(readSlugVerdict(data?.data), noStore);
    } catch {
        return Response.json(null, noStore);
    }
}
