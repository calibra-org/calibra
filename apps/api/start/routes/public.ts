import router from "@adonisjs/core/services/router";

/**
 * Tenant-less public routes for raayti.com itself (not a shop). `tenant_context_middleware` skips
 * `/api/v1/leads`, so these run without a tenant and write global rows on `postgres_admin`. Only the
 * marketing server calls them, over the internal network; the public `api.` host answers them 404
 * (`deploy/caddy/Caddyfile`, `@marketing_only`). The lead form's rate limits are consumed inside
 * `LeadService.submit` (see `leadBuckets` in `start/limiter.ts`), not as route middleware.
 */
const PublicLeadsController = () => import("#controllers/public/leads_controller");

router
    .group(() => {
        router.post("/leads", [PublicLeadsController, "store"]).as("public.leads.store");
    })
    .prefix("/api/v1");
