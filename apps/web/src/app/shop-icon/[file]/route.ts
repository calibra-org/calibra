import { shopIconSvg } from "#/lib/tenant/shop-icon-svg";

/** The automatic tab icon of a shop without one (`shopIconPath`). The address says it all, so it needs no tenant. */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
    const svg = shopIconSvg((await params).file);
    if (svg === null) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(svg, {
        headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=31536000, immutable" },
    });
}
