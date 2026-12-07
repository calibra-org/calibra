import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { num, ok, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import {
    CUSTOMER_STATUSES,
    customerName,
    customerRefInput,
    CUSTOMERS_PATH,
    resolveCustomerId,
    storedStatus,
    wireStatus,
} from "./shared";

/**
 * `customer_update` (`docs/mcp.md` §5.5): rename a customer, add or remove tags, add a staff note,
 * or block / unblock them. Phone and email never change here: a new phone would hand the guest's
 * orders to whoever verifies it (§4.9.5). Each write has its own operation index. Blocking a
 * customer with open orders is refused by the API; it stays a dashboard decision.
 */

const input = z
    .object({
        customer: customerRefInput,
        changes: z
            .object({
                first_name: z.string().trim().min(1).max(80).optional(),
                last_name: z.string().trim().min(1).max(80).optional(),
            })
            .strict()
            .optional()
            .describe("Name changes. Phone and email cannot be changed here."),
        tags_add: z
            .array(z.string().trim().min(1).max(40))
            .max(10)
            .optional()
            .describe("Tag names to add (برچسب); a missing tag is created."),
        tags_remove: z
            .array(z.number().int().positive())
            .max(10)
            .optional()
            .describe("Tag ids to remove (from customer_get tags)."),
        add_note: z.string().trim().min(1).max(2_000).optional().describe("A staff note to add."),
        status: z.enum(CUSTOMER_STATUSES).optional().describe("active, or blocked (مسدود: cannot sign in or order)."),
        status_reason: z.string().trim().min(1).max(500).optional().describe("Why the status changes, for the history."),
    })
    .strict();

const output = z.object({
    customer: z.object({ id: z.number(), name: z.string().nullable(), status: z.string().nullable() }),
    changed: z.array(z.string()),
    admin_url: z.string(),
    shop: shopOutput,
});

type Row = Record<string, unknown>;

export const customerUpdate: ToolDefinition<typeof input, typeof output> = {
    name: "customer_update",
    title: "Update a customer",
    description:
        "Update a customer / ویرایش مشتری: first or last name, add or remove tags, add a staff note, block or unblock. Phone and email cannot be changed here.",
    toolset: "customers",
    access: "write",
    capability: "customers.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: [
        "admin.customers.index",
        "admin.customers.update",
        "admin.customers.tags.attach",
        "admin.customers.tags.detach",
        "admin.customers.notes.store",
        "admin.customers.status.update",
    ],
    async handler(args, ctx) {
        const nameChanges = Object.entries(args.changes ?? {}).filter(([, value]) => value !== undefined);
        const nothing =
            nameChanges.length === 0 &&
            (args.tags_add ?? []).length === 0 &&
            (args.tags_remove ?? []).length === 0 &&
            args.add_note === undefined &&
            args.status === undefined;
        if (nothing) throw toolError("INVALID_INPUT", "Give at least one change.", { field: "changes" });
        if (args.status_reason !== undefined && args.status === undefined) {
            throw toolError("INVALID_INPUT", "status_reason goes with status.", { field: "status_reason" });
        }

        const id = await resolveCustomerId(ctx, args.customer);
        const path = `${CUSTOMERS_PATH}/${id}`;
        const changed: string[] = [];
        let name: string | null = null;
        let status: string | null = null;
        let index = 0;
        const next = () => index++;

        if (nameChanges.length > 0) {
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.customers.update",
                method: "PUT",
                path,
                body: Object.fromEntries(nameChanges),
                operationIndex: next(),
            });
            const row = response.data?.data ?? {};
            name = customerName(row);
            status = wireStatus(row.status);
            changed.push(...nameChanges.map(([key]) => key));
        }
        for (const tag of args.tags_add ?? []) {
            await ctx.api.request({
                route: "admin.customers.tags.attach",
                method: "POST",
                path: `${path}/tags`,
                body: { tag },
                operationIndex: next(),
            });
            changed.push(`tag+${tag}`);
        }
        for (const tagId of args.tags_remove ?? []) {
            await ctx.api.request({
                route: "admin.customers.tags.detach",
                method: "DELETE",
                path: `${path}/tags/${tagId}`,
                operationIndex: next(),
            });
            changed.push(`tag-${tagId}`);
        }
        if (args.add_note !== undefined) {
            await ctx.api.request({
                route: "admin.customers.notes.store",
                method: "POST",
                path: `${path}/notes`,
                body: { body: args.add_note },
                operationIndex: next(),
            });
            changed.push("note");
        }
        if (args.status !== undefined) {
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.customers.status.update",
                method: "PATCH",
                path: `${path}/status`,
                body: {
                    status: storedStatus(args.status),
                    ...(args.status_reason === undefined ? {} : { reason: args.status_reason }),
                },
                operationIndex: next(),
            });
            const row = response.data?.data ?? {};
            status = wireStatus(row.to_status ?? storedStatus(args.status));
            if (text(row.from_status) !== text(row.to_status)) changed.push("status");
        }

        const adminUrl = ctx.adminUrl(adminPath("customer", { id }));
        const out = { customer: { id: num(id) ?? id, name, status }, changed, admin_url: adminUrl, shop: shopOf(ctx.grant) };
        const what = changed.length === 0 ? "nothing changed (already so)" : changed.join(", ");
        return ok(out, `Customer #${id}: ${what}.\n${adminUrl}`);
    },
};
