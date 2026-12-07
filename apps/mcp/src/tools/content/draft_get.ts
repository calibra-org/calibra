import { z } from "zod";

import { toolError } from "../../api/errors";
import { CAPABILITY_MIN_ROLE } from "../../auth/grant";
import { num, ok, READ_ANNOTATIONS, text } from "../common";
import type { ToolDefinition } from "../types";

import { draftEndpoint, draftTargetInput, PUBLISH_HINT } from "./drafts";

/**
 * `draft_get` (`docs/mcp.md` §5.7): the storefront design draft, or a content page's draft, with
 * its revision (pass it to `draft_update` as `base_revision`) and who is editing it in the dashboard
 * right now.
 */

const input = z.object({ target: draftTargetInput }).strict();

const output = z.object({
    target: z.string(),
    revision: z.number(),
    template: z.string().nullable(),
    document: z.record(z.string(), z.unknown()),
    has_unpublished_changes: z.boolean(),
    locked_by: z.string().nullable(),
    publish_hint: z.string(),
    admin_url: z.string(),
});

export const draftGet: ToolDefinition<typeof input, typeof output> = {
    name: "draft_get",
    title: "Read a design or page draft",
    description:
        "Read the storefront design draft / طراحی فروشگاه (home sections, header, footer, banners, theme) or a content page's draft, with its revision for draft_update. Drafts only; publishing happens in the dashboard.",
    toolset: "content",
    access: "read",
    capability: ["design.manage", "content.manage"],
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.mcp.drafts.design.show", "admin.mcp.drafts.pages.show"],
    async handler(args, ctx) {
        const endpoint = draftEndpoint(ctx, args.target, "show");
        if (!ctx.grant.capabilities.has(endpoint.capability)) {
            throw toolError("ROLE_REQUIRED", `Reading this draft needs ${endpoint.capability}.`, {
                required_role: CAPABILITY_MIN_ROLE[endpoint.capability],
                vars: { required: CAPABILITY_MIN_ROLE[endpoint.capability] },
            });
        }
        const response = await ctx.api.request<{ data?: Record<string, unknown> }>({
            route: endpoint.route,
            method: "GET",
            path: endpoint.path,
        });
        const data = response.data?.data ?? {};
        const document =
            typeof data.document === "object" && data.document !== null ? (data.document as Record<string, unknown>) : {};
        const lockedBy = text(data.locked_by);
        const out = {
            target: args.target === "design" ? "design" : `page:${args.target.page_id}`,
            revision: num(data.revision) ?? 0,
            template: text(data.template),
            document,
            has_unpublished_changes: data.has_unpublished_changes === true,
            locked_by: lockedBy,
            publish_hint: PUBLISH_HINT,
            admin_url: endpoint.adminUrl,
        };
        const lines = [
            `Draft ${out.target}, revision ${out.revision}${out.has_unpublished_changes ? ", with unpublished changes" : ""}.`,
            `Top-level keys: ${Object.keys(document).join(", ") || "none"}.`,
        ];
        if (lockedBy !== null) lines.push(`${lockedBy} is editing it in the dashboard now; draft_update waits until they leave.`);
        lines.push("To change it, send the whole edited document to draft_update with base_revision = revision.");
        return ok(out, lines.join("\n"));
    },
};
