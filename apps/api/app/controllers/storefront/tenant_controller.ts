import cache from "@adonisjs/cache/services/main";

import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { CacheKeys, CacheTags } from "#services/cache_keys";
import { isPersonalizationActive } from "#services/recs/rollout";
import { loadTenantBranding } from "#services/storefront_branding_service";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { toStorefrontTenant } from "#transformers/storefront_tenant_transformer";

export default class StorefrontTenantController {
    /**
     * GET /api/v1/storefront/tenant — public profile + branding for the tenant resolved from the
     * request (`X-Raayti-Tenant` header → `Host`). The storefront fetches this once per request
     * and injects the palette as CSS custom properties before first paint (RULE B), reads
     * `template_key` to detect a misrouted host (RULE C), and renders name/tagline/logo from
     * `branding`. Suspended/missing tenants never reach here — `tenant_context_middleware` already
     * answers 503 / 404 before the route runs.
     *
     * Cached per tenant; busted by `CacheTags.tenants` (profile edits) and
     * `CacheTags.storefrontTenant` (branding edits, the recommendations switch and a rollout change
     * that moves this shop — see `cache_keys.ts`). `recs_active` is a shop-level aggregate, never
     * anything about a shopper, so it may live in this shared entry.
     */
    async show() {
        const tenantId = currentTenantId();
        return cache.getOrSet({
            key: CacheKeys.storefront.tenant(tenantId),
            ttl: "30m",
            grace: "24h",
            tags: [CacheTags.storefrontTenant(tenantId), CacheTags.tenants],
            factory: async () => {
                const tenant = await resolveTenantByRef(String(tenantId));
                if (!tenant) {
                    throw new ResourceNotFoundException("Tenant not found");
                }
                const [branding, recsActive] = await Promise.all([
                    loadTenantBranding(tenant.name),
                    isPersonalizationActive(),
                ]);
                return { data: toStorefrontTenant(tenant, branding, recsActive) };
            },
        });
    }
}
