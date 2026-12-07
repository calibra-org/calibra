import { z } from "zod";

import { toolError } from "../../api/errors";
import { numericQuery } from "../../conventions/text";
import { num, readPage, text } from "../common";
import type { ToolContext } from "../types";

/**
 * Pieces the order tools share (`docs/mcp.md` §5.4): the order handle (`id` or `{ number }`) and its
 * resolution through the order list (masked, never counted), whether an order is paid as the API
 * judges it, and the status moves a grant may make (§4.9.5).
 */

export const ORDERS_PATH = "/api/v1/admin/orders";

export const orderRefInput = z
    .union([
        z.number().int().positive().describe("Order id."),
        z
            .object({ number: z.union([z.number().int().positive(), z.string().trim().min(1).max(20)]) })
            .strict()
            .describe("The order number the merchant sees (شماره سفارش)."),
    ])
    .describe("The order: its id, or { number }.");
export type OrderRef = z.infer<typeof orderRefInput>;

type Row = Record<string, unknown>;

/** The order list row of one order: what the status and address checks read. */
export interface OrderSummary {
    id: number;
    number: number;
    status: string;
    datePaidAt: string | null;
    paid: boolean;
    paymentMethod: string | null;
}

/** Statuses in which money was received even without `date_paid_at` (`isPaymentReceived`). */
const PAID_STATUSES = new Set(["processing", "completed"]);

/** Whether money was received for the order, as `isPaymentReceived` in the API decides it. */
export function isPaid(row: Row): boolean {
    return text(row.date_paid_at) !== null || PAID_STATUSES.has(text(row.status) ?? "");
}

function summaryOf(row: Row): OrderSummary {
    const id = num(row.id) ?? 0;
    return {
        id,
        number: num(row.order_number) ?? id,
        status: text(row.status) ?? "unknown",
        datePaidAt: text(row.date_paid_at),
        paid: isPaid(row),
        paymentMethod: text(row.payment_method_code),
    };
}

/**
 * The order behind a handle, read from the order list (`filter[]=id:eq:` or `order_number:eq:`).
 * The list masks contact details for grants and counts no customer row, so a write tool can check
 * the status first without spending the customer budget.
 */
export async function findOrder(ctx: ToolContext, ref: OrderRef): Promise<OrderSummary> {
    let filter: string;
    let label: string;
    if (typeof ref === "number") {
        filter = `id:eq:${ref}`;
        label = `id ${ref}`;
    } else {
        const digits = numericQuery(String(ref.number));
        if (digits === null) throw toolError("INVALID_INPUT", "An order number is digits only.", { field: "order.number" });
        filter = `order_number:eq:${digits}`;
        label = `number ${digits}`;
    }
    const response = await ctx.api.request({
        route: "admin.orders.index",
        method: "GET",
        path: ORDERS_PATH,
        query: { "filter[]": [filter], limit: 2 },
    });
    const rows = readPage<Row>(response.data).rows;
    if (rows.length === 0) {
        throw toolError("NOT_FOUND", `No order with ${label}.`, { fix: "Find it with orders_search and pass its id." });
    }
    return summaryOf(rows[0]!);
}

/** The order id of a handle; an id is taken as is (the API answers 404 for a wrong one). */
export async function resolveOrderId(ctx: ToolContext, ref: OrderRef): Promise<number> {
    return typeof ref === "number" ? ref : (await findOrder(ctx, ref)).id;
}

/** The statuses `order_update_status` can set (`set_status`). */
export const SETTABLE_STATUSES = ["processing", "on_hold", "completed", "cancelled"] as const;
export type SettableStatus = (typeof SETTABLE_STATUSES)[number];

/**
 * The edges of `ORDER_TRANSITIONS` (`apps/api/app/enums/order_status.ts`) that end in a settable
 * status; `order_transitions.test.ts` reads the API file so a changed table fails there first.
 */
export const ORDER_EDGES: ReadonlyArray<readonly [string, SettableStatus]> = [
    ["draft", "cancelled"],
    ["pending", "on_hold"],
    ["pending", "processing"],
    ["pending", "cancelled"],
    ["on_hold", "processing"],
    ["on_hold", "cancelled"],
    ["processing", "completed"],
    ["processing", "cancelled"],
];

/** Why a status move is not open to a grant, or `null` when it is. */
export type BlockedMove = "illegal" | "mark_paid" | "phase_2";

/**
 * Whether a grant may move an order from `from` to `to`: the state machine must allow the edge, an
 * unpaid order reaches processing only through mark-paid (dashboard only), and cancelling a paid
 * order needs a refund first (phase 2).
 */
export function blockedMove(from: string, paid: boolean, to: SettableStatus): BlockedMove | null {
    if (!ORDER_EDGES.some(([edgeFrom, edgeTo]) => edgeFrom === from && edgeTo === to)) return "illegal";
    if (to === "processing" && !paid) return "mark_paid";
    if (to === "cancelled" && paid) return "phase_2";
    return null;
}

/** The statuses a grant may set next. */
export function nextStatuses(from: string, paid: boolean): SettableStatus[] {
    return SETTABLE_STATUSES.filter((to) => blockedMove(from, paid, to) === null);
}

/** Whether `mark_shipped` applies: a paid processing order, or a cash-on-delivery order still waiting. */
export function canMarkShipped(order: Pick<OrderSummary, "status" | "paid" | "paymentMethod">): boolean {
    if (order.status === "processing" || order.status === "completed") return true;
    return (order.status === "pending" || order.status === "on_hold") && order.paymentMethod === "cod" && !order.paid;
}
