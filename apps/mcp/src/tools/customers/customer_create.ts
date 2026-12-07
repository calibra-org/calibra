import { z } from "zod";

import { adminPath } from "../../conventions/links";
import { num, ok, requestIdInput, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import { customerName, CUSTOMERS_PATH } from "./shared";

/**
 * `customer_create` (`docs/mcp.md` §5.5): add a guest customer (no account, no email, no password,
 * no invite: the API refuses those for grants, §4.9.5), then tag it and add a staff note. Each
 * write has its own operation index, so a retry with the same `request_id` replays every step.
 */

const input = z
    .object({
        first_name: z.string().trim().min(1).max(80),
        last_name: z.string().trim().min(1).max(80),
        phone: z.string().trim().min(4).max(32).optional().describe("Mobile number, any digits or prefix (09…, +98…)."),
        tags: z
            .array(z.string().trim().min(1).max(40))
            .max(10)
            .optional()
            .describe("Tag names (برچسب); a missing tag is created."),
        note: z.string().trim().min(1).max(2_000).optional().describe("A staff note on the customer."),
        request_id: requestIdInput,
    })
    .strict();

const output = z.object({
    customer: z.object({ id: z.number(), name: z.string() }),
    tags: z.array(z.string()),
    note_id: z.number().nullable(),
    admin_url: z.string(),
    shop: shopOutput,
});

type Row = Record<string, unknown>;

export const customerCreate: ToolDefinition<typeof input, typeof output> = {
    name: "customer_create",
    title: "Add a customer",
    description:
        "Add a guest customer / افزودن مشتری with name, optional mobile, tags and a staff note. No account, email or invitation is created here. Pass request_id and reuse it when retrying.",
    toolset: "customers",
    access: "write",
    capability: "customers.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.customers.store", "admin.customers.tags.attach", "admin.customers.notes.store"],
    async handler(args, ctx) {
        const body: Row = { first_name: args.first_name, last_name: args.last_name };
        if (args.phone !== undefined) body.phone = args.phone;
        const created = await ctx.api.request<{ data?: Row }>({
            route: "admin.customers.store",
            method: "POST",
            path: CUSTOMERS_PATH,
            body,
        });
        const row = created.data?.data ?? {};
        const id = num(row.id) ?? 0;
        const path = `${CUSTOMERS_PATH}/${id}`;
        const tags: string[] = [];
        let index = 1;
        for (const tag of args.tags ?? []) {
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.customers.tags.attach",
                method: "POST",
                path: `${path}/tags`,
                body: { tag },
                operationIndex: index,
            });
            tags.push(text(response.data?.data?.name) ?? tag);
            index += 1;
        }
        let noteId: number | null = null;
        if (args.note !== undefined) {
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.customers.notes.store",
                method: "POST",
                path: `${path}/notes`,
                body: { body: args.note },
                operationIndex: index,
            });
            noteId = num(response.data?.data?.id);
        }
        const adminUrl = ctx.adminUrl(adminPath("customer", { id }));
        const out = {
            customer: { id, name: customerName({ first_name: args.first_name, last_name: args.last_name, ...row }) },
            tags,
            note_id: noteId,
            admin_url: adminUrl,
            shop: shopOf(ctx.grant),
        };
        const extras = [tags.length > 0 ? `tags ${tags.join("، ")}` : "", noteId === null ? "" : "a note"].filter(Boolean);
        return ok(
            out,
            `Customer ${out.customer.name} (#${id}) added${extras.length > 0 ? ` with ${extras.join(" and ")}` : ""}.\n${adminUrl}`,
        );
    },
};
