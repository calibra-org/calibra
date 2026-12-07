import { z } from "zod";

import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { conventionsOf, num, ok, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import { ORDERS_PATH, orderRefInput, resolveOrderId } from "./shared";

/**
 * `order_add_note` (`docs/mcp.md` §5.4): add a private staff note to an order. Notes the customer
 * sees (and the email that goes with them) are phase 2, so the note is always `internal`.
 */

const input = z
    .object({
        order: orderRefInput,
        note: z.string().trim().min(1).max(2_000).describe("The note (یادداشت داخلی); only the shop's team sees it."),
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    note: z.object({ id: z.number(), created_at: dateOutput.nullable() }),
    order: z.object({ id: z.number() }),
    admin_url: z.string(),
    shop: shopOutput,
});

export const orderAddNote: ToolDefinition<typeof input, typeof output> = {
    name: "order_add_note",
    title: "Add a private order note",
    description:
        "Add a private note to an order / یادداشت داخلی سفارش. Only the shop's team sees it; notes to the customer are not available here. Pass request_id and reuse it when retrying.",
    toolset: "orders",
    access: "write",
    capability: "orders.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.orders.index", "admin.orders.notes.store"],
    async handler(args, ctx) {
        const id = await resolveOrderId(ctx, args.order);
        const context = await conventionsOf(ctx);
        const response = await ctx.api.request<{ data?: Record<string, unknown> }>({
            route: "admin.orders.notes.store",
            method: "POST",
            path: `${ORDERS_PATH}/${id}/notes`,
            body: { body: args.note, visibility: "internal" },
        });
        const note = response.data?.data ?? {};
        const adminUrl = ctx.adminUrl(adminPath("order", { id }));
        const out = {
            note: { id: num(note.id) ?? 0, created_at: maybeDateOut(text(note.created_at), context.timezone) },
            order: { id },
            admin_url: adminUrl,
            shop: shopOf(ctx.grant),
        };
        return ok(out, `Private note ${out.note.id} added to order ${id}.\n${adminUrl}`);
    },
};
