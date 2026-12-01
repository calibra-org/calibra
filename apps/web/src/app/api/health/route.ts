import { connection } from "next/server";

/**
 * Liveness probe for the container `HEALTHCHECK` (`HEALTHCHECK_PATH=/api/health`). No tenant, no API
 * call. `connection()` keeps it a live answer: Cache Components would otherwise prerender it at build.
 */
export async function GET() {
    await connection();
    return Response.json({ status: "ok" });
}
