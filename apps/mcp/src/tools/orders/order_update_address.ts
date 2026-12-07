import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { untrustedLine, untrustedLineOutput } from "../../conventions/text";
import { num, ok, shopOf, shopOutput, text } from "../common";
import type { ToolDefinition } from "../types";

import { ORDERS_PATH, orderRefInput, resolveOrderId } from "./shared";

/**
 * `order_update_address` (`docs/mcp.md` §5.4): correct an order's billing or shipping address. The
 * API writes an address whole, so the stored one is read first (`admin.orders.show`, one counted
 * customer row) and only the given fields change. Phone and email are never sent: changing them is
 * refused by design (§4.9.5), and a grant that leaves them out keeps the stored ones. Redirecting
 * a paid, unshipped order (street, city, postcode) stays in the dashboard.
 */

const FIELDS = ["first_name", "last_name", "city", "address_1", "address_2", "postcode"] as const;
type Field = (typeof FIELDS)[number];

/** Address fields → the API's column names. */
const WIRE: Readonly<Record<Field, string>> = {
    first_name: "first_name",
    last_name: "last_name",
    city: "city",
    address_1: "address_line_1",
    address_2: "address_line_2",
    postcode: "postcode",
};

/** Fields a grant may not change on the shipping address of a paid order still being prepared. */
const REDIRECT_FIELDS: ReadonlySet<Field> = new Set(["city", "address_1", "address_2", "postcode"]);
const REDIRECT_STATUSES = new Set(["processing", "on_hold"]);

const input = z
    .object({
        order: orderRefInput,
        kind: z.enum(["shipping", "billing"]).describe("shipping (آدرس ارسال) or billing (آدرس صورتحساب)."),
        address: z
            .object({
                first_name: z.string().trim().min(1).max(80).optional(),
                last_name: z.string().trim().min(1).max(80).optional(),
                city: z.string().trim().min(1).max(120).optional(),
                address_1: z.string().trim().min(1).max(255).optional().describe("Street address (نشانی)."),
                address_2: z.string().trim().max(255).nullable().optional(),
                postcode: z.string().trim().max(20).nullable().optional().describe("Postcode (کد پستی)."),
            })
            .strict()
            .describe("Only the fields to change. Phone and email cannot be changed here."),
    })
    .strict();

const addressOutput = z.object({
    first_name: z.string().nullable(),
    last_name: z.string().nullable(),
    city: untrustedLineOutput,
    address_1: untrustedLineOutput,
    address_2: untrustedLineOutput,
    postcode: z.string().nullable(),
});

const output = z.object({
    order: z.object({ id: z.number(), number: z.number() }),
    kind: z.string(),
    address: addressOutput,
    changed: z.array(z.string()),
    admin_url: z.string(),
    shop: shopOutput,
});

type Row = Record<string, unknown>;

/** Whether `next` differs from the stored value (blank and missing are the same). */
function differs(next: string | null | undefined, stored: unknown): boolean {
    if (next === undefined) return false;
    return (next ?? "").trim() !== (text(stored) ?? "").trim();
}

/** The PATCH body: the stored row with the changes, contact fields left out. */
function bodyOf(stored: Row, changes: Partial<Record<Field, string | null>>): Row {
    const body: Row = {
        first_name: text(stored.first_name),
        last_name: text(stored.last_name),
        company: text(stored.company),
        address_line_1: text(stored.address_line_1),
        address_line_2: text(stored.address_line_2),
        city: text(stored.city),
        region_id: num(stored.region_id),
        region_text: text(stored.region_text),
        postcode: text(stored.postcode),
        country: text(stored.country) ?? "IR",
        national_id: text(stored.national_id),
    };
    for (const field of FIELDS) {
        const value = changes[field];
        if (value !== undefined) body[WIRE[field]] = value;
    }
    return body;
}

export const orderUpdateAddress: ToolDefinition<typeof input, typeof output> = {
    name: "order_update_address",
    title: "Correct an order address",
    description:
        "Correct an order's shipping or billing address / اصلاح آدرس سفارش: name, city, street, postcode. Phone and email cannot be changed. A paid order's shipping street, city and postcode change only in the dashboard while it is being prepared.",
    toolset: "orders",
    access: "write",
    capability: "orders.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.orders.index", "admin.orders.show", "admin.orders.address.update"],
    async handler(args, ctx) {
        const changes = args.address;
        if (FIELDS.every((field) => changes[field] === undefined)) {
            throw toolError("INVALID_INPUT", "Give at least one address field to change.", { field: "address" });
        }
        const id = await resolveOrderId(ctx, args.order);
        const path = `${ORDERS_PATH}/${id}`;
        const adminUrl = ctx.adminUrl(adminPath("order", { id }));
        const shown = await ctx.api.request<{ data?: Row }>({ route: "admin.orders.show", method: "GET", path });
        const order = shown.data?.data ?? {};
        const stored = ((args.kind === "shipping" ? order.shipping_address : order.billing_address) ?? null) as Row | null;
        const changed = FIELDS.filter((field) => differs(changes[field], stored?.[WIRE[field]]));
        const number = num(order.order_number) ?? id;

        const paidWhilePreparing = text(order.date_paid_at) !== null && REDIRECT_STATUSES.has(text(order.status) ?? "");
        const redirect = changed.find((field) => REDIRECT_FIELDS.has(field));
        if (args.kind === "shipping" && paidWhilePreparing && redirect !== undefined) {
            throw toolError(
                "FIELD_NOT_ALLOWED",
                `Order #${number} is paid and being prepared; its shipping address stays as is.`,
                {
                    field: redirect,
                    fix: "Redirecting a paid order is only available in the Raayti dashboard.",
                    admin_url: adminUrl,
                },
            );
        }

        const body = bodyOf(stored ?? {}, changes);
        if (stored === null) {
            const missing = (["first_name", "last_name", "address_line_1", "city"] as const).find((key) => body[key] === null);
            if (missing !== undefined) {
                throw toolError("INVALID_INPUT", `Order #${number} has no ${args.kind} address yet; give the full address.`, {
                    field: `address.${missing === "address_line_1" ? "address_1" : missing}`,
                });
            }
        }

        const address = {
            first_name: text(body.first_name),
            last_name: text(body.last_name),
            city: untrustedLine("order.address", text(body.city)),
            address_1: untrustedLine("order.address", text(body.address_line_1)),
            address_2: untrustedLine("order.address", text(body.address_line_2)),
            postcode: text(body.postcode),
        };
        const out = {
            order: { id, number },
            kind: args.kind,
            address,
            changed: [...changed],
            admin_url: adminUrl,
            shop: shopOf(ctx.grant),
        };
        if (changed.length === 0 && stored !== null) {
            return ok(out, `Order #${number}: the ${args.kind} address already has these values; nothing changed.\n${adminUrl}`);
        }
        await ctx.api.request({
            route: "admin.orders.address.update",
            method: "PATCH",
            path: `${path}/addresses/${args.kind}`,
            body,
        });
        return ok(out, `Order #${number}: ${args.kind} address updated (${changed.join(", ")}).\n${adminUrl}`);
    },
};
