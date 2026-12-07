import type { AnyToolDefinition } from "../types";

import { search } from "./search";
import { sendFeedback } from "./send_feedback";
import { shopOverview } from "./shop_overview";

/**
 * The `core` tool set (`docs/mcp.md` §5.2), in a fixed order. WP-3 ships `shop_overview`, `search`
 * and `send_feedback`; WP-8c adds `jobs_get` and `plan_apply` here.
 */
export const tools: AnyToolDefinition[] = [shopOverview, search, sendFeedback];
