import { tools as analytics } from "./analytics/index";
import { tools as catalog } from "./catalog/index";
import { tools as content } from "./content/index";
import { tools as core } from "./core/index";
import { tools as customers } from "./customers/index";
import { tools as marketing } from "./marketing/index";
import { tools as orders } from "./orders/index";
import { tools as salesInvoices } from "./sales_invoices/index";
import { tools as settings } from "./settings/index";
import type { AnyToolDefinition, GrantInfo, Toolset } from "./types";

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
    sales_invoices: salesInvoices,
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
    ...salesInvoices,
];

/**
 * Whether `grant` sees `tool` (UX only; the API enforces every rule again): write tools are hidden
 * on read connections, a capability the role lacks hides the tool (any-of for an array), and
 * `visibleWhen` adds per-tool rules.
 */
export function isToolVisible(tool: AnyToolDefinition, grant: GrantInfo): boolean {
    if (tool.access === "write" && grant.access !== "read_write") return false;
    const required = tool.capability;
    if (required !== null) {
        const list = typeof required === "string" ? [required] : required;
        if (!list.some((capability) => grant.capabilities.has(capability))) return false;
    }
    return tool.visibleWhen === undefined || tool.visibleWhen(grant);
}

/** The tools `grant` sees, in registry order: a pure function of the grant. */
export function toolsFor(grant: GrantInfo): AnyToolDefinition[] {
    return ALL_TOOLS.filter((tool) => isToolVisible(tool, grant));
}

/** The tool sets with at least one tool `grant` sees, in registry order. */
export function toolsetsFor(grant: GrantInfo): Toolset[] {
    return (Object.keys(TOOLSET_TOOLS) as Toolset[]).filter((set) =>
        TOOLSET_TOOLS[set].some((tool) => isToolVisible(tool, grant)),
    );
}
