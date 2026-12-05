import router from "@adonisjs/core/services/router";

import { leadIpLimiter, leadPhoneLimiter } from "#start/limiter";

/**
 * Tenant-less public routes for raayti.com itself (not a shop). `tenant_context_middleware` skips
 * `/api/v1/leads`, so these run without a tenant and write global rows on `postgres_admin`. Only the
 * marketing server calls them, over the internal network; the public `api.` host answers them 404
 * (`deploy/caddy/Caddyfile`, `@marketing_only`).
 */
const PublicLeadsController = () => import("#controllers/public/leads_controller");

router
    .group(() => {
        router.post("/leads", [PublicLeadsController, "store"]).as("public.leads.store").use([leadIpLimiter, leadPhoneLimiter]);
    })
    .prefix("/api/v1");
