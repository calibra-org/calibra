import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { num, ok, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import { dataOf, idInput } from "./shared";

/**
 * `review_moderate` (`docs/mcp.md` §5.3): set a review's status and/or write the shop's reply. A reply
 * written over AI is stored as a draft: shoppers see it only after a person publishes it in the
 * dashboard (`reply_draft`, §3.4). The API refuses contact details and outside links in it (DLP).
 * Deleting a reply is a `destructive_preview` action, not this tool.
 */

const DRAFT_NOTE = "AI replies stay drafts until a person publishes them in the dashboard";

const input = z
    .object({
        review_id: idInput,
        status: z.enum(["approved", "pending", "spam", "trash"]).optional().describe("approved (تأیید), pending, spam, trash."),
        reply: z
            .object({ text: z.string().trim().min(1).max(1_000).describe("The shop's reply, in Persian.") })
            .strict()
            .optional(),
    })
    .strict();

const output = z.object({
    review: z.object({ id: z.number(), status: z.string(), has_reply: z.boolean(), reply_draft: z.boolean() }),
    admin_url: z.string(),
    shop: shopOutput,
    note: z.string(),
});

type Row = Record<string, unknown>;

function reviewOf(row: Row, id: number) {
    const reply = (row.reply ?? null) as Row | null;
    return {
        id: num(row.id) ?? id,
        status: text(row.status) ?? "pending",
        has_reply: reply !== null,
        reply_draft: reply !== null && reply.draft === true,
    };
}

export const reviewModerate: ToolDefinition<typeof input, typeof output> = {
    name: "review_moderate",
    title: "Moderate a review",
    description:
        "Moderate a product review / بررسی نظر: approve, mark pending, spam or trash it, and/or write the shop's reply. Replies are saved as drafts that a person publishes in the dashboard.",
    toolset: "catalog",
    access: "write",
    capability: "catalog.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.reviews.update", "admin.reviews.reply.store", "admin.reviews.reply.update"],
    async handler(args, ctx) {
        if (args.status === undefined && args.reply === undefined) {
            throw toolError("INVALID_INPUT", "Give status or reply.", { field: "status" });
        }
        const path = `/api/v1/admin/reviews/${args.review_id}`;
        let row: Row = {};
        if (args.status !== undefined) {
            const response = await ctx.api.request({
                route: "admin.reviews.update",
                method: "PATCH",
                path,
                body: { status: args.status },
            });
            row = dataOf(response.data);
        }
        if (args.reply !== undefined) {
            const hasReply = row.reply !== undefined && row.reply !== null;
            const response = await ctx.api.request({
                route: hasReply ? "admin.reviews.reply.update" : "admin.reviews.reply.store",
                method: hasReply ? "PATCH" : "POST",
                path: `${path}/reply`,
                body: { body: args.reply.text },
                operationIndex: 1,
            });
            row = dataOf(response.data);
        }
        const review = reviewOf(row, args.review_id);
        const out = { review, admin_url: ctx.adminUrl(adminPath("reviews")), shop: shopOf(ctx.grant), note: DRAFT_NOTE };
        const parts = [`Review ${review.id} is ${review.status}.`];
        if (args.reply !== undefined) parts.push("Reply saved as a draft; a person publishes it in the dashboard.");
        return ok(out, `${parts.join(" ")}\n${out.admin_url}`);
    },
};
