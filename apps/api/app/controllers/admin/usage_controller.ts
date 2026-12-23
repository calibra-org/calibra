import { shopUsage } from "#services/platform/plan_limits";
import { currentTenantId } from "#services/tenant_context";

/** Settings → Plan and usage: what the shop uses of its plan's limits. */
export default class AdminUsageController {
    /** `GET /api/v1/admin/usage`. */
    async show() {
        return { data: await shopUsage(Number(currentTenantId())) };
    }
}
