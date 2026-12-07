import { AiPolicySchema } from "#database/schema";

/**
 * A shop's AI policy (`docs/mcp.md` §3.4, §4.4); one row per shop, created on the first PATCH. A
 * missing row means `AI_POLICY_DEFAULTS` (`#services/ai/policy_defaults`).
 */
export default class AiPolicy extends AiPolicySchema {
    static table = "ai_policies";
    /** The primary key is the shop's `tenant_id`, set by the caller (or the tenant-scope preload). */
    static selfAssignPrimaryKey = true;
}
