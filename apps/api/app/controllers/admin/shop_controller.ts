import { ResourceNotFoundException } from "#exceptions/domain_exceptions";
import { storefrontUrlForTenant } from "#services/platform/storefront_url";
import { currentTenantId } from "#services/tenant_context";
import { resolveTenantByRef } from "#services/tenant_resolver";
import { toAdminShop } from "#transformers/admin_shop_transformer";

/** The shop identity the admin chrome needs: its name and where its storefront is live. */
export default class AdminShopController {
    /** `GET /api/v1/admin/shop` — name, slug and the live storefront URL (the custom domain once it is live). */
    async show() {
        const tenantId = currentTenantId();
        const tenant = await resolveTenantByRef(String(tenantId));
        if (!tenant) throw new ResourceNotFoundException("Shop not found");
        const storefrontUrl = await storefrontUrlForTenant(tenantId, tenant.slug);
        return { data: toAdminShop({ name: tenant.name, slug: tenant.slug, storefrontUrl }) };
    }
}
