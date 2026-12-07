import { McpFeedbackSchema } from "#database/schema";

/**
 * Feedback an AI app sent with `send_feedback` (`docs/mcp.md` §3.4, §4.7).
 */
export default class McpFeedback extends McpFeedbackSchema {
    static table = "mcp_feedback";
}
