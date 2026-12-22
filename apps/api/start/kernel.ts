/**
 * HTTP kernel. Registers server-level middleware (runs for every request, even unmatched routes)
 * and router-level middleware (runs only for matched routes), plus the named middleware map other
 * phases mount onto their routes.
 */

import router from "@adonisjs/core/services/router";
import server from "@adonisjs/core/services/server";

server.errorHandler(() => import("#exceptions/handler"));

server.use([
    () => import("#middleware/request_id_middleware"),
    /** One access-log line + `X-Raayti-Cache` / `Server-Timing` per request; wraps the tenant commit. */
    () => import("#middleware/access_log_middleware"),
    () => import("#middleware/container_bindings_middleware"),
    () => import("#middleware/force_json_response_middleware"),
    () => import("#middleware/detect_user_locale_middleware"),
    /**
     * Tenant context resolves the request's tenant (X-Raayti-Tenant header → Host) and opens a
     * transaction with the `app.current_tenant` GUC set, so RLS isolates every downstream query.
     * Mounted before metrics so Phase 2 can label metrics by tenant.
     */
    () => import("#middleware/tenant_context_middleware"),
    /**
     * Metrics middleware sits at the server level (before the router) so it observes
     * every request, including unmatched 404s and authentication 401s. The `/metrics`
     * scrape endpoint reads from the same in-memory store the middleware writes to.
     */
    () => import("#middleware/metrics_middleware"),
    () => import("@adonisjs/cors/cors_middleware"),
]);

router.use([
    () => import("@adonisjs/core/bodyparser_middleware"),
    () => import("@adonisjs/auth/initialize_auth_middleware"),
    () => import("#middleware/initialize_bouncer_middleware"),
    () => import("@adonisjs/shield/shield_middleware"),
]);

export const middleware = router.named({
    auth: () => import("#middleware/auth_middleware"),
    platformAuth: () => import("#middleware/platform_auth_middleware"),
    /** Console role gate after `platformAuth` (`platformRole("owner")`). */
    platformRole: () => import("#middleware/platform_role_middleware"),
    /** Account-level staff routes (`/api/v1/staff/*`): a global `act_` token, no tenant. */
    accountAuth: () => import("#middleware/account_auth_middleware"),
    composerSession: () => import("#middleware/composer_session_middleware"),
    /** The role gate of every shop-admin route, after `auth({ guards: ["staff"] })` (`#authz/capabilities`). */
    member: () => import("#middleware/member_middleware"),
    cart: () => import("#middleware/cart_middleware"),
    idempotency: () => import("#middleware/idempotency_middleware"),
    webhookSignature: () => import("#middleware/webhook_signature_middleware"),
    /** Refuses every write to a sample order (`docs/samples.md`). */
    sampleOrderGuard: () => import("#middleware/sample_order_guard_middleware"),
    storefrontBeacon: () => import("#middleware/storefront_beacon_middleware"),
    requireTenant: () => import("#middleware/require_tenant_middleware"),
    /** `/internal/mcp/*`: the `X-Raayti-Mcp-Service` secret shared with `apps/mcp` (`docs/mcp.md` §4.8). */
    mcpService: () => import("#middleware/mcp_service_middleware"),
});
