/**
 * Liveness probe for the container `HEALTHCHECK` and the edge. Answers without touching the API,
 * the session, or tenant resolution (the `/api` matcher carve-out keeps the per-tenant proxy off
 * it), so a failure means this Next server itself is down — not a dependency.
 */
export function GET() {
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
