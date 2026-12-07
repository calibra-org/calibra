import { McpPlanSchema } from "#database/schema";

/**
 * A tier-2 preview or tier-3 approval (`mpl_…`, `docs/mcp.md` §3.4, §4.6). The binding contract is
 * `#services/ai/plan_types`; `tier` and `rendered` are always computed by the API.
 */
export default class McpPlan extends McpPlanSchema {
    static table = "mcp_plans";
}
