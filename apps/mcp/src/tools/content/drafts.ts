import { z } from "zod";

import { adminPath } from "../../conventions/links";
import { idInput } from "../catalog/shared";
import type { Capability, ToolContext } from "../types";

/**
 * The draft target of `draft_get` / `draft_update` (`docs/mcp.md` §5.7): the storefront design
 * (`design.manage`), or one content page's draft (`content.manage`). Drafts only: publishing a page
 * or a design is never a tool.
 */

export const DRAFTS_PATH = "/api/v1/admin/mcp/drafts";

export const draftTargetInput = z
    .union([z.literal("design"), z.object({ page_id: idInput }).strict()])
    .describe('"design" for the storefront design (home, header, footer, banners…), or { page_id } for a content page.');
export type DraftTarget = z.infer<typeof draftTargetInput>;

export const PUBLISH_HINT = "A person publishes drafts in the dashboard; nothing here goes live.";

/** The route, path and dashboard page of a target. */
export function draftEndpoint(
    ctx: ToolContext,
    target: DraftTarget,
    action: "show" | "update",
): { route: string; path: string; adminUrl: string; capability: Capability } {
    if (target === "design") {
        return {
            route: `admin.mcp.drafts.design.${action}`,
            path: `${DRAFTS_PATH}/design`,
            adminUrl: ctx.adminUrl(adminPath("design")),
            capability: "design.manage",
        };
    }
    return {
        route: `admin.mcp.drafts.pages.${action}`,
        path: `${DRAFTS_PATH}/pages/${target.page_id}`,
        adminUrl: ctx.adminUrl(adminPath("page", { id: target.page_id })),
        capability: "content.manage",
    };
}
