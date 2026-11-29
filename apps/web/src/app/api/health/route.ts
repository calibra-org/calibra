/** Liveness probe for the container `HEALTHCHECK` (`HEALTHCHECK_PATH=/api/health`). No tenant, no API call. */
export function GET() {
    return Response.json({ status: "ok" });
}
