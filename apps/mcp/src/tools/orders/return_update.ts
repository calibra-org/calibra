import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { num, ok, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

/**
 * `return_update` (`docs/mcp.md` §5.4): approve, reject or receive a return request. Refunding a
 * return goes through the payment provider and is phase 2, so it stays in the dashboard. A
 * rejection needs a note (the shopper sees it), at least 3 characters.
 */

const ACTIONS = ["approve", "reject", "receive"] as const;

const input = z
    .object({
        return_id: z.number().int().positive(),
        action: z.enum(ACTIONS).describe("approve (تأیید), reject (رد) or receive (دریافت کالا)."),
        note: z
            .string()
            .trim()
            .max(1_000)
            .optional()
            .describe("A note on the decision; required (3+ characters) to reject. The shopper may see it."),
    })
    .strict();

const output = z.object({
    return: z.object({ id: z.number(), status: z.string() }),
    order: z.object({ id: z.number().nullable(), number: z.number().nullable() }),
    admin_url: z.string(),
    shop: shopOutput,
});

export const returnUpdate: ToolDefinition<typeof input, typeof output> = {
    name: "return_update",
    title: "Decide a return request",
    description:
        "Approve, reject or mark received a return request / تأیید، رد یا دریافت مرجوعی. Rejecting needs a note. Refunds are not available here.",
    toolset: "orders",
    access: "write",
    capability: "orders.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.returns.approve", "admin.returns.reject", "admin.returns.receive"],
    async handler(args, ctx) {
        const note = args.note === undefined || args.note === "" ? undefined : args.note;
        if (args.action === "reject" && (note === undefined || [...note].length < 3)) {
            throw toolError("INVALID_INPUT", "Rejecting a return needs a note of at least 3 characters.", { field: "note" });
        }
        const response = await ctx.api.request<{ data?: Record<string, unknown> }>({
            route: `admin.returns.${args.action}`,
            method: "POST",
            path: `/api/v1/admin/returns/${args.return_id}/${args.action}`,
            body: note === undefined ? {} : { note },
        });
        const row = response.data?.data ?? {};
        const adminUrl = ctx.adminUrl(adminPath("return", { id: args.return_id }));
        const out = {
            return: { id: num(row.id) ?? args.return_id, status: text(row.status) ?? "unknown" },
            order: { id: num(row.order_id), number: num(row.order_number) },
            admin_url: adminUrl,
            shop: shopOf(ctx.grant),
        };
        return ok(out, `Return ${out.return.id} is now ${out.return.status}.\n${adminUrl}`);
    },
};
