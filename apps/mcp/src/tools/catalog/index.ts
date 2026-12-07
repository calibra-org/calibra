import type { AnyToolDefinition } from "../types";

import { productsSearch } from "./products_search";

/**
 * The `catalog` tool set (`docs/mcp.md` §5.3), in a fixed order. WP-3 ships `products_search`;
 * WP-8a adds the rest of §5.3 here.
 */
export const tools: AnyToolDefinition[] = [productsSearch];
