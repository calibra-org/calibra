import type { AnyToolDefinition } from "../types";

import { reportRun } from "./report_run";

/** The `analytics` tool set (`docs/mcp.md` §5), in a fixed order. */
export const tools: AnyToolDefinition[] = [reportRun];
