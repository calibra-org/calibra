import { z } from "zod";

import { toolError } from "../../api/errors";
import { adminPath } from "../../conventions/links";
import { fold } from "../../conventions/text";
import { num, ok, readPage, shopOf, shopOutput, text } from "../common";
import type { ToolContext, ToolDefinition } from "../types";

import {
    blockedMove,
    canMarkShipped,
    findOrder,
    isPaid,
    nextStatuses,
    ORDERS_PATH,
    orderRefInput,
    SETTABLE_STATUSES,
    type OrderSummary,
} from "./shared";

/**
 * `order_update_status` (`docs/mcp.md` §5.4): move an order to another status, or record its
 * shipment. Only the moves the API opens to grants (§4.9.5) are offered: marking an order paid and
 * refunds stay in the dashboard, and cancelling a paid order is phase 2 (it needs a refund first).
 * The order is read from the masked list first, so an impossible move is refused before any write.
 */

const TRACKING_RE = /^[A-Za-z0-9-]{4,40}$/;

const input = z
    .object({
        order: orderRefInput,
        action: z.enum(["set_status", "mark_shipped"]).describe("set_status (تغییر وضعیت) or mark_shipped (ارسال شد)."),
        to_status: z
            .enum(SETTABLE_STATUSES)
            .optional()
            .describe("set_status only: processing, on_hold (در انتظار), completed (تکمیل) or cancelled (لغو)."),
        reason: z.string().trim().min(1).max(500).optional().describe("set_status only: why, for the order history."),
        carrier: z
            .string()
            .trim()
            .min(1)
            .max(80)
            .optional()
            .describe("mark_shipped only: the carrier's code or name (پست، تیپاکس، چاپار…)."),
        tracking_number: z
            .string()
            .trim()
            .regex(TRACKING_RE)
            .optional()
            .describe("mark_shipped only: 4–40 Latin letters, digits or dashes."),
        notify_customer: z.boolean().optional().describe("mark_shipped only: tell the customer (default true)."),
    })
    .strict();

const output = z.object({
    order: z.object({ id: z.number(), number: z.number(), status: z.string(), paid: z.boolean() }),
    transition: z.object({ from: z.string(), to: z.string() }),
    shipment: z.object({ carrier: z.string().nullable(), tracking_number: z.string().nullable() }).optional(),
    admin_url: z.string(),
    shop: shopOutput,
});

type Args = z.infer<typeof input>;
type Row = Record<string, unknown>;

function checkArgs(args: Args): void {
    const shipFields = args.carrier !== undefined || args.tracking_number !== undefined || args.notify_customer !== undefined;
    if (args.action === "set_status") {
        if (args.to_status === undefined) throw toolError("INVALID_INPUT", "set_status needs to_status.", { field: "to_status" });
        if (shipFields) {
            throw toolError("INVALID_INPUT", "carrier, tracking_number and notify_customer belong to mark_shipped.", {
                field: "action",
            });
        }
        return;
    }
    if (args.to_status !== undefined || args.reason !== undefined) {
        throw toolError("INVALID_INPUT", "to_status and reason belong to set_status.", { field: "action" });
    }
}

/** Refuse a move the API would refuse, with the dashboard link where only a person can do it. */
function assertMove(order: OrderSummary, to: (typeof SETTABLE_STATUSES)[number], adminUrl: string): void {
    const blocked = blockedMove(order.status, order.paid, to);
    if (blocked === null) return;
    if (blocked === "mark_paid") {
        throw toolError(
            "NOT_AVAILABLE_OVER_AI",
            `Order #${order.number} is unpaid; it reaches processing only when marked paid.`,
            {
                fix: "Marking an order paid is only available in the Raayti dashboard.",
                admin_url: adminUrl,
            },
        );
    }
    if (blocked === "phase_2") {
        throw toolError("PHASE_2", `Order #${order.number} is paid; cancelling it needs a refund first.`, {
            admin_url: adminUrl,
        });
    }
    const allowed = nextStatuses(order.status, order.paid);
    throw toolError("INVALID_INPUT", `Order #${order.number} cannot go from ${order.status} to ${to}.`, {
        field: "to_status",
        fix: allowed.length === 0 ? "No status change is open for this order." : `Choose one of: ${allowed.join(", ")}.`,
    });
}

/** The carrier code for a code or a name in any language (`GET /shipping-carriers`). */
async function carrierCode(ctx: ToolContext, value: string): Promise<string> {
    const response = await ctx.api.request({
        route: "admin.shippingCarriers.index",
        method: "GET",
        path: "/api/v1/admin/shipping-carriers",
    });
    const carriers = readPage<Row>(response.data).rows;
    const wanted = fold(value);
    const labels = (row: Row): string[] => {
        const names = [row.name, row.default_title].flatMap((entry) =>
            typeof entry === "object" && entry !== null ? Object.values(entry as Row) : [],
        );
        return [row.code, ...names].map(text).filter((label): label is string => label !== null);
    };
    const match = carriers.find((row) => labels(row).some((label) => fold(label) === wanted));
    if (match !== undefined) return text(match.code) ?? value;
    throw toolError("INVALID_INPUT", `Unknown carrier «${value}».`, {
        field: "carrier",
        candidates: carriers.slice(0, 20).map((row) => ({ id: text(row.code) ?? "", label: labels(row).slice(1, 2)[0] ?? "" })),
        fix: "Pass one of the candidates' codes, or leave carrier out.",
    });
}

export const orderUpdateStatus: ToolDefinition<typeof input, typeof output> = {
    name: "order_update_status",
    title: "Change an order's status",
    description:
        "Change an order's status / تغییر وضعیت سفارش (processing, on hold, completed, cancelled) or mark it shipped (ارسال) with carrier and tracking number. Marking paid and refunds are not available here; a paid order cannot be cancelled here.",
    toolset: "orders",
    access: "write",
    capability: "orders.manage",
    tier: 1,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    input,
    output,
    apiRoutes: ["admin.orders.index", "admin.orders.status", "admin.orders.markShipped", "admin.shippingCarriers.index"],
    async handler(args, ctx) {
        checkArgs(args);
        const before = await findOrder(ctx, args.order);
        const adminUrl = ctx.adminUrl(adminPath("order", { id: before.id }));
        const path = `${ORDERS_PATH}/${before.id}`;
        let row: Row;
        let shipment: z.infer<typeof output>["shipment"];

        if (args.action === "set_status") {
            const to = args.to_status!;
            assertMove(before, to, adminUrl);
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.orders.status",
                method: "POST",
                path: `${path}/status`,
                body: { to_status: to, ...(args.reason === undefined ? {} : { reason: args.reason }) },
            });
            row = response.data?.data ?? {};
        } else {
            if (!canMarkShipped(before)) {
                throw toolError("INVALID_INPUT", `Order #${before.number} (${before.status}) cannot be marked shipped yet.`, {
                    field: "action",
                    fix: "Only processing or completed orders, or unpaid cash-on-delivery orders, can be marked shipped.",
                });
            }
            const carrier = args.carrier === undefined ? undefined : await carrierCode(ctx, args.carrier);
            const body: Row = { notify_customer: args.notify_customer ?? true };
            if (carrier !== undefined) body.carrier = carrier;
            if (args.tracking_number !== undefined) body.tracking_number = args.tracking_number;
            const response = await ctx.api.request<{ data?: Row }>({
                route: "admin.orders.markShipped",
                method: "POST",
                path: `${path}/mark-shipped`,
                body,
            });
            row = response.data?.data ?? {};
            const info = (row.shipping_info ?? {}) as Row;
            shipment = { carrier: text(info.carrier) ?? carrier ?? null, tracking_number: text(info.tracking_number) };
        }

        const status = text(row.status) ?? before.status;
        const out: z.infer<typeof output> = {
            order: { id: before.id, number: num(row.order_number) ?? before.number, status, paid: isPaid({ ...row, status }) },
            transition: { from: before.status, to: status },
            admin_url: adminUrl,
            shop: shopOf(ctx.grant),
        };
        if (shipment !== undefined) out.shipment = shipment;
        const moved = before.status === status ? `stays ${status}` : `${before.status} → ${status}`;
        const shipped =
            shipment === undefined
                ? ""
                : ` Shipment recorded${shipment.tracking_number ? ` (${shipment.tracking_number})` : ""}.`;
        return ok(out, `Order #${out.order.number}: ${moved}.${shipped}\n${adminUrl}`);
    },
};
