import { z } from "zod";

import { toolError } from "../../api/errors";
import { CAPABILITY_MIN_ROLE } from "../../auth/grant";
import { num, ok, shopOf, shopOutput } from "../common";
import type { ToolDefinition } from "../types";

import { draftEndpoint, draftTargetInput, PUBLISH_HINT } from "./drafts";

/**
 * `draft_update` (`docs/mcp.md` §5.7): save an edited design or page draft. The API validates the
 * document with `@raayti/composer`, refuses new external links and contact details in added text,
 * checks `base_revision` (`STALE` when someone saved since) and waits while a person is editing
 * (`LOCKED`). It never publishes.
 */

const input = z
    .object({
        target: draftTargetInput,
        base_revision: z.number().int().min(0).describe("The revision draft_get returned."),
        document: z.record(z.string(), z.unknown()).describe("The whole edited draft document, as draft_get returned it."),
    })
    .strict();

const output = z.object({
    target: z.string(),
    revision: z.number(),
    changed: z.record(z.string(), z.unknown()),
    has_unpublished_changes: z.boolean(),
    warnings: z.array(z.unknown()),
    publish_hint: z.string(),
    admin_url: z.string(),
    shop: shopOutput,
});

export const draftUpdate: ToolDefinition<typeof input, typeof output> = {
    name: "draft_update",
    title: "Save a design or page draft",
    description:
        "Save an edited storefront design draft / پیش‌نویس طراحی or content page draft: send the whole document with base_revision from draft_get. Internal links only. Never publishes; a person publishes in the dashboard.",
    toolset: "content",
    access: "write",
    capability: ["design.manage", "content.manage"],
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.mcp.drafts.design.update", "admin.mcp.drafts.pages.update"],
    async handler(args, ctx) {
        const endpoint = draftEndpoint(ctx, args.target, "update");
        if (!ctx.grant.capabilities.has(endpoint.capability)) {
            throw toolError("ROLE_REQUIRED", `Changing this draft needs ${endpoint.capability}.`, {
                required_role: CAPABILITY_MIN_ROLE[endpoint.capability],
                vars: { required: CAPABILITY_MIN_ROLE[endpoint.capability] },
            });
        }
        const response = await ctx.api.request<{ data?: Record<string, unknown> }>({
            route: endpoint.route,
            method: "PUT",
            path: endpoint.path,
            body: { base_revision: args.base_revision, document: args.document },
        });
        const data = response.data?.data ?? {};
        const changed =
            typeof data.changed === "object" && data.changed !== null ? (data.changed as Record<string, unknown>) : {};
        const warnings = Array.isArray(data.warnings) ? data.warnings : [];
        const out = {
            target: args.target === "design" ? "design" : `page:${args.target.page_id}`,
            revision: num(data.revision) ?? args.base_revision,
            changed,
            has_unpublished_changes: data.has_unpublished_changes !== false,
            warnings,
            publish_hint: PUBLISH_HINT,
            admin_url: endpoint.adminUrl,
            shop: shopOf(ctx.grant),
        };
        const parts = Object.entries(changed)
            .filter(([, value]) => value !== false && value !== 0 && value !== null)
            .map(([key]) => key);
        return ok(
            out,
            [
                `Saved draft ${out.target}: revision ${out.revision}${parts.length > 0 ? `, changed ${parts.join(", ")}` : ""}.`,
                warnings.length > 0 ? `${warnings.length} warning(s).` : "",
                PUBLISH_HINT,
                endpoint.adminUrl,
            ]
                .filter((line) => line !== "")
                .join("\n"),
        );
    },
};
