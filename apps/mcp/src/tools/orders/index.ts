import type { AnyToolDefinition } from "../types";

import { ordersSearch } from "./orders_search";

/** The `orders` tool set (`docs/mcp.md` §5), in a fixed order. */
export const tools: AnyToolDefinition[] = [ordersSearch];
