import type { AnyToolDefinition } from "../types";

import { jobsGet } from "./jobs_get";
import { planApply } from "./plan_apply";
import { search } from "./search";
import { sendFeedback } from "./send_feedback";
import { shopOverview } from "./shop_overview";

/** The `core` tool set (`docs/mcp.md` §5.2), in the order of its table. */
export const tools: AnyToolDefinition[] = [shopOverview, search, jobsGet, sendFeedback, planApply];
