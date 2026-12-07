import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import McpFeedback from "#models/mcp_feedback";

/** `{ tool?, sentiment, text }` (`send_feedback`, `docs/mcp.md` §5.2). */
const feedbackValidator = vine.compile(
    vine.object({
        tool: vine.string().trim().maxLength(64).optional(),
        sentiment: vine.enum(["positive", "negative", "neutral"] as const),
        text: vine.string().trim().minLength(1).maxLength(2000),
    }),
);

/**
 * `send_feedback` (`docs/mcp.md` §4.7): stores `{ tool?, sentiment, text }` in `mcp_feedback` with the
 * grant and the member. Grant requests only; route policy access `read` (it changes no shop data, so
 * a read connection may send it).
 */
export default class AdminMcpFeedbackController {
    /** `POST /api/v1/admin/mcp/feedback`. */
    async store(ctx: HttpContext) {
        const mcp = ctx.mcp!;
        const input = await ctx.request.validateUsing(feedbackValidator);
        await McpFeedback.create({
            grantId: mcp.grant.id,
            userId: mcp.grant.userId,
            tool: input.tool ?? null,
            sentiment: input.sentiment,
            text: input.text,
        });
        return ctx.response.status(201).send({ data: { received: true } });
    }
}
