import { tools as analytics } from "./analytics/index";
import { tools as catalog } from "./catalog/index";
import { tools as content } from "./content/index";
import { tools as core } from "./core/index";
import { tools as customers } from "./customers/index";
import { tools as marketing } from "./marketing/index";
import { tools as orders } from "./orders/index";
import { tools as settings } from "./settings/index";
import type { AnyToolDefinition, Toolset } from "./types";

/**
 * The deterministic tool registry (`docs/mcp.md` §5, §9.3): every set's tools in set order, then each
 * set's own order. Written once; the sets register tools only through their own `index.ts`, so the
 * wave-2 packages never edit this file.
 */
export const TOOLSET_TOOLS: Readonly<Record<Toolset, readonly AnyToolDefinition[]>> = {
    core,
    catalog,
    orders,
    customers,
    marketing,
    content,
    settings,
    analytics,
};

/** Every tool, in registry order. */
export const ALL_TOOLS: readonly AnyToolDefinition[] = [
    ...core,
    ...catalog,
    ...orders,
    ...customers,
    ...marketing,
    ...content,
    ...settings,
    ...analytics,
];
