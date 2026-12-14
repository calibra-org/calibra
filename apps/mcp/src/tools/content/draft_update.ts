import { z } from "zod";

import { toolError } from "../../api/errors";
import { CAPABILITY_MIN_ROLE } from "../../auth/grant";
import { num, ok, shopOf, shopOutput } from "../common";
import type { ToolDefinition } from "../types";

import { draftEndpoint, draftTargetInput, PUBLISH_HINT, targetLabel } from "./drafts";
import { POST_TITLE_MAX, postTitleOf, postTitleOutput } from "./posts";

/**
 * `draft_update` (`docs/mcp.md` §5.7): save an edited design, page or blog post draft. The API
 * validates the document (`@raayti/composer`, or `@raayti/composer/post` for a post), refuses new
 * external links and contact details in added text, checks `base_revision` (`STALE` when someone
 * saved since) and waits while a person is editing the design (`LOCKED`). A post's draft title is
 * draft content too, so it is saved here (`title`). It never publishes.
 */

const titleInput = z
    .object({
        fa: z.string().trim().min(1).max(POST_TITLE_MAX).optional().describe("The Persian title."),
        en: z.string().trim().max(POST_TITLE_MAX).nullable().optional().describe("The English title; null or empty clears it."),
    })
    .strict()
    .optional()
    .describe("Posts only: the draft title to save with the body. Omit to keep it.");

const input = z
    .object({
        target: draftTargetInput,
        base_revision: z.number().int().min(0).describe("The revision draft_get returned."),
        document: z.record(z.string(), z.unknown()).describe("The whole edited draft document, as draft_get returned it."),
        title: titleInput,
    })
    .strict();

const output = z.object({
    target: z.string(),
    revision: z.number(),
    changed: z.record(z.string(), z.unknown()),
    title: postTitleOutput.nullable(),
    has_unpublished_changes: z.boolean(),
    warnings: z.array(z.unknown()),
    publish_hint: z.string(),
    admin_url: z.string(),
    shop: shopOutput,
});

/** What changed: the design answers `{ pages, theme, site }`; a page or a post answers a boolean. */
function changedOf(value: unknown): Record<string, unknown> {
    if (typeof value === "boolean") return { draft: value };
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

export const draftUpdate: ToolDefinition<typeof input, typeof output> = {
    name: "draft_update",
    title: "Save a design, page or post draft",
    description:
        "Save an edited storefront design draft / پیش‌نویس طراحی, content page draft, or blog post draft / نوشته (body and title): send the whole document with base_revision from draft_get. Internal links only. Never publishes; a person publishes in the dashboard.",
    toolset: "content",
    access: "write",
    capability: ["design.manage", "content.manage"],
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.mcp.drafts.design.update", "admin.mcp.drafts.pages.update", "admin.mcp.drafts.posts.update"],
    async handler(args, ctx) {
        const endpoint = draftEndpoint(ctx, args.target, "update");
        if (!ctx.grant.capabilities.has(endpoint.capability)) {
            throw toolError("ROLE_REQUIRED", `Changing this draft needs ${endpoint.capability}.`, {
                required_role: CAPABILITY_MIN_ROLE[endpoint.capability],
                vars: { required: CAPABILITY_MIN_ROLE[endpoint.capability] },
            });
        }
        const isPost = args.target !== "design" && "post_id" in args.target;
        if (args.title !== undefined && !isPost) {
            throw toolError("INVALID_INPUT", "Only a post draft takes a title here.", {
                field: "title",
                fix: "Drop title; a page title is changed in the dashboard and a design has none.",
            });
        }
        const response = await ctx.api.request<{ data?: Record<string, unknown> }>({
            route: endpoint.route,
            method: "PUT",
            path: endpoint.path,
            body: {
                base_revision: args.base_revision,
                document: args.document,
                ...(args.title === undefined ? {} : { title: args.title }),
            },
        });
        const data = response.data?.data ?? {};
        const changed = changedOf(data.changed);
        const warnings = Array.isArray(data.warnings) ? data.warnings : [];
        const out = {
            target: targetLabel(args.target),
            revision: num(data.revision) ?? args.base_revision,
            changed,
            title: isPost ? postTitleOf(data.title) : null,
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
