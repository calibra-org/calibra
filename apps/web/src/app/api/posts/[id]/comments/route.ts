import { type NextRequest, NextResponse } from "next/server";

import { apiServer } from "#/lib/api";
import { failure, PRIVATE_NO_STORE, requestLocale } from "#/lib/bff-route";
import { commentSort } from "#/lib/blog/comments";

/**
 * `GET /api/posts/{id}/comments?locale=…&sort=newest|top&page=N` — one page of a post's threads for
 * the comments section, with the signed-in shopper's votes and own pending comments when there is a
 * session (the API reads the bearer). Read in the browser, so the post's cached page shell never
 * carries anyone's comments state; never stored by a shared cache.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const locale = requestLocale(request);
    const { id } = await params;
    const postId = Number(id);
    const search = request.nextUrl.searchParams;
    const page = Number.parseInt(search.get("page") ?? "1", 10);
    if (!/^[1-9]\d{0,9}$/.test(id) || !Number.isSafeInteger(postId) || !Number.isInteger(page) || page < 1 || page > 10_000) {
        return NextResponse.json(
            { ok: false, error: "", code: "E_VALIDATION", field: null, retryable: false },
            { status: 422, headers: PRIVATE_NO_STORE },
        );
    }
    try {
        const api = await apiServer({ locale, tenantFromHost: true });
        const { data } = await api.storefront.GET("/api/v1/storefront/posts/{id}/comments", {
            params: { path: { id: postId }, query: { sort: commentSort(search.get("sort")), page } },
        });
        return NextResponse.json({ data }, { headers: PRIVATE_NO_STORE });
    } catch (error) {
        return failure(error, "generic", locale);
    }
}
