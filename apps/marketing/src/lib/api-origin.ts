/**
 * How this server reaches the API, shared by the lead form's action and the signup actions. Both
 * follow the caller contract in `apps/api/AGENTS.md`: the marketing server is the only caller of
 * `/api/v1/leads` and `/api/v1/signup*` (the public `api.` host answers them 404), and it tells the
 * API who the browser is.
 */

/**
 * Where this server reaches the API. In production it is the API's address on the internal `edge`
 * network (port 3333 of the `api` service, deploy/compose.yaml, P7). Without it (a local
 * `pnpm dev:marketing` with no API) every call answers "down", which is the honest state.
 */
export function apiBase(): string | null {
    const base = process.env.API_BASE_URL?.trim();
    return base ? base.replace(/\/+$/, "") : null;
}

/**
 * What the API is told about the browser: its IP as `X-Forwarded-For`, read only from `X-Real-IP`,
 * which the edge overwrites on every request (copied from `apps/admin/src/lib/api-origin.ts`
 * `clientIpHeaders`; a client-sent `X-Forwarded-For` is never passed on), and its user agent as
 * `X-Client-User-Agent`, so `ua_hash` is not the constant Node UA.
 */
export function clientHeaders(incoming: Headers): Record<string, string> {
    const out: Record<string, string> = {};
    const ip = incoming.get("x-real-ip")?.trim();
    if (ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip)) out["x-forwarded-for"] = ip;
    const ua = incoming.get("user-agent")?.slice(0, 400);
    if (ua) out["x-client-user-agent"] = ua;
    return out;
}
