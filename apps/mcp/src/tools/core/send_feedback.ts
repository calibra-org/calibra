import { z } from "zod";

import { ok } from "../common";
import type { ToolDefinition } from "../types";

/**
 * `send_feedback` (`docs/mcp.md` §5.2): tells the Raayti team a tool is missing, confusing or
 * helpful. It changes no shop data (route policy access `read`), so read connections see it too.
 */

const input = z
    .object({
        tool: z
            .string()
            .regex(/^[a-z][a-z0-9_]{0,63}$/)
            .optional()
            .describe("The tool the feedback is about, if any."),
        sentiment: z.enum(["positive", "negative", "neutral"]),
        text: z.string().trim().min(1).max(2000).describe("What happened or what was missing, in any language."),
    })
    .strict();

const output = z.object({ received: z.literal(true) });

export const sendFeedback: ToolDefinition<typeof input, typeof output> = {
    name: "send_feedback",
    title: "Send feedback to Raayti",
    description:
        "Send feedback / بازخورد to the Raayti team when a tool is missing, confusing or wrong, or worked well. Changes no shop data. Do not include customer contact details.",
    toolset: "core",
    access: "read",
    capability: null,
    tier: 0,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.mcp.feedback.store"],
    async handler(args, ctx) {
        await ctx.api.request({
            route: "admin.mcp.feedback.store",
            method: "POST",
            path: "/api/v1/admin/mcp/feedback",
            body: { tool: args.tool, sentiment: args.sentiment, text: args.text },
        });
        return ok({ received: true as const }, "Feedback sent to the Raayti team. Thank you.");
    },
};
