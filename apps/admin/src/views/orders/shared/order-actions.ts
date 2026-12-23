import type { CalloutTone } from "#/components/record/next-step";
import { isPaymentReceived, type OrderPaymentStatus } from "#/lib/payment-status";
import type { OrderStatus } from "#/lib/types";

/**
 * What an operator can do to an order, and what the order needs next (`docs/detail-pages.md` §3.1).
 * One pure function decides it from the order's facts, following the API's state machine
 * (`apps/api/app/enums/order_status.ts` `ORDER_TRANSITIONS`) and its admin guards: an unpaid order
 * reaches processing only through mark-paid, refunded only through a refund, a paid order is
 * refunded before it is cancelled, and items change only while nothing was paid.
 *
 * The page never offers a free status picker: every status change is one of these named actions.
 */
export type OrderActionId =
    /** draft → pending. */
    | "submitDraft"
    /** draft → cancelled. */
    | "cancelDraft"
    /** Record the shipment (`mark-shipped`): processing → completed, or a COD order before its cash. */
    | "ship"
    /** Cash on delivery collected (`mark-paid`). */
    | "markPaid"
    /** Bank transfer seen on the statement (`mark-paid` with a reference). */
    | "confirmTransfer"
    /** Correct the tracking code of a recorded shipment. */
    | "editTracking"
    /** pending → on_hold. */
    | "hold"
    /** An unpaid order → cancelled (asks for a reason, releases stock). */
    | "cancel"
    /** pending / on_hold → failed. */
    | "markFailed"
    /** A partial or full refund. */
    | "refund"
    /** A paid order: refund every line with restock, which ends in refunded. */
    | "cancelAndRefund"
    /** processing → completed with nothing to ship (digital goods, collected in store). */
    | "complete"
    /** failed → pending. */
    | "reopen";

/** The §3.1 row the order is in. */
export type OrderStage =
    | "draft"
    | "awaitingOnline"
    | "codToShip"
    | "codShipped"
    | "awaitingTransfer"
    | "toShip"
    | "shippedUnconfirmed"
    | "completed"
    | "failed"
    | "cancelled"
    | "refunded";

/** The facts `orderActions` reads; `AdminOrder` satisfies it. */
export interface OrderActionFacts {
    status: OrderStatus;
    paymentStatus: OrderPaymentStatus;
    paymentMethodCode: string | null;
    grandTotal: number;
    refundedTotal: number;
    isLocked: boolean;
    shippingInfo: { shippedAt: string | null } | null;
    /** A new shop's sample order: the API refuses every change (`E_SAMPLE_ORDER`). */
    isSample?: boolean;
}

export interface OrderActionPlan {
    stage: OrderStage;
    /** The header primary, or `null` when the order waits on someone else. */
    primary: OrderActionId | null;
    /** The next-step callout's one secondary button. Never the primary again. */
    secondary: OrderActionId | null;
    /** The state's other actions, in the header overflow. */
    overflow: OrderActionId[];
    /** A sample order: the primary is shown off with the reason, the other actions are not offered. */
    readOnly: boolean;
    /** Items, fees, shipping and coupons may change (draft / pending / on-hold, not locked). */
    canEditItems: boolean;
    /** Money was received and some of it is still refundable. */
    canRefund: boolean;
    /** What is left to refund, in minor units. */
    refundable: number;
    /** A paid order: the items card points at refunds instead of an edit action. */
    paidEditHint: boolean;
}

/** Gateways with no PSP callback: the shop confirms the money by hand. */
export function paymentKind(code: string | null): "cod" | "transfer" | "online" {
    if (code === "cod") return "cod";
    if (code === "bank_transfer") return "transfer";
    return "online";
}

/** A shipment was recorded (tracking may be empty: a courier with no code). */
export function isShipped(order: Pick<OrderActionFacts, "shippingInfo">): boolean {
    return typeof order.shippingInfo?.shippedAt === "string" && order.shippingInfo.shippedAt.length > 0;
}

const ITEM_EDITABLE: ReadonlySet<OrderStatus> = new Set(["draft", "pending", "on_hold"]);
/** The API refuses a refund in these statuses (`RefundService.assertOrderRefundable`). */
const NOT_REFUNDABLE: ReadonlySet<OrderStatus> = new Set(["draft", "cancelled", "failed", "refunded"]);

function stageOf(order: OrderActionFacts): OrderStage {
    const shipped = isShipped(order);
    switch (order.status) {
        case "draft":
            return "draft";
        case "pending":
        case "on_hold": {
            if (isPaymentReceived(order.paymentStatus)) return shipped ? "shippedUnconfirmed" : "toShip";
            const kind = paymentKind(order.paymentMethodCode);
            if (kind === "cod") return shipped ? "codShipped" : "codToShip";
            if (kind === "transfer") return "awaitingTransfer";
            return "awaitingOnline";
        }
        case "processing":
            return shipped ? "shippedUnconfirmed" : "toShip";
        case "completed":
            return "completed";
        case "failed":
            return "failed";
        case "cancelled":
            return "cancelled";
        case "refunded":
            return "refunded";
    }
}

/**
 * The actions an order offers in its current state (§3.1 table). Unit-tested row by row in
 * `order-actions.test.ts`; keep the two in step with the API's transitions.
 */
export function orderActions(order: OrderActionFacts): OrderActionPlan {
    const stage = stageOf(order);
    const paid = isPaymentReceived(order.paymentStatus);
    const refundable = Math.max(0, order.grandTotal - order.refundedTotal);
    const readOnly = order.isSample === true;
    const canRefund = !readOnly && paid && refundable > 0 && !NOT_REFUNDABLE.has(order.status);
    const canEditItems = !readOnly && ITEM_EDITABLE.has(order.status) && !order.isLocked && !paid;
    const holdable = order.status === "pending" ? (["hold"] as const) : [];
    const plan = (primary: OrderActionId | null, secondary: OrderActionId | null, overflow: OrderActionId[]) => ({
        stage,
        primary,
        secondary,
        overflow,
        readOnly,
        canEditItems,
        canRefund,
        refundable,
        paidEditHint: !readOnly && paid && !canEditItems && stage !== "refunded",
    });

    switch (stage) {
        case "draft":
            return plan("submitDraft", null, ["cancelDraft"]);
        case "awaitingOnline":
            return plan(null, null, [...holdable, "cancel", "markFailed"]);
        case "codToShip":
            return plan("ship", "markPaid", [...holdable, "cancel", "markFailed"]);
        case "codShipped":
            return plan("markPaid", "editTracking", ["cancel", "markFailed"]);
        case "awaitingTransfer":
            return plan("confirmTransfer", null, [...holdable, "cancel", "markFailed"]);
        case "toShip":
            return plan("ship", null, ["complete", ...(canRefund ? (["refund", "cancelAndRefund"] as const) : [])]);
        case "shippedUnconfirmed":
            return plan("complete", "editTracking", canRefund ? ["refund", "cancelAndRefund"] : []);
        case "completed":
            return plan(null, null, canRefund ? ["refund"] : []);
        case "failed":
            return plan(null, "reopen", []);
        case "cancelled":
        case "refunded":
            return plan(null, null, []);
    }
}

/** The next-step callout's content: its tone, its sentence key and the amount it names. */
export interface OrderNextStep {
    tone: CalloutTone;
    /** A key under `Orders.record.nextStep`. */
    key: string;
    /** The amount the sentence names (the order's total, or what is due). */
    amount: number;
}

/** The sentence at the top of the main column for each §3.1 row. */
export function orderNextStep(order: OrderActionFacts): OrderNextStep {
    const stage = stageOf(order);
    const due = Math.max(0, order.grandTotal - (isPaymentReceived(order.paymentStatus) ? order.grandTotal : 0));
    switch (stage) {
        case "draft":
            return { tone: "neutral", key: "draft", amount: order.grandTotal };
        case "awaitingOnline":
            return { tone: "warning", key: order.status === "on_hold" ? "onHoldOnline" : "awaitingOnline", amount: due };
        case "codToShip":
            return { tone: "info", key: "codToShip", amount: due };
        case "codShipped":
            return { tone: "warning", key: "codShipped", amount: due };
        case "awaitingTransfer":
            return { tone: "info", key: "awaitingTransfer", amount: due };
        case "toShip":
            return { tone: "info", key: "toShip", amount: order.grandTotal };
        case "shippedUnconfirmed":
            return { tone: "info", key: "shippedUnconfirmed", amount: order.grandTotal };
        case "completed":
            return {
                tone: "success",
                key: isShipped(order) ? "completedShipped" : "completed",
                amount: order.grandTotal,
            };
        case "failed":
            return { tone: "danger", key: "failed", amount: order.grandTotal };
        case "cancelled":
            return { tone: "neutral", key: "cancelled", amount: order.grandTotal };
        case "refunded":
            return { tone: "neutral", key: "refunded", amount: order.refundedTotal };
    }
}

/**
 * The payment pill beside the status pill, only when it says something the status does not (§3.2):
 * money still to collect or confirm, a partial refund, a failed payment. Paid is implied by
 * processing and completed, refunded by refunded.
 */
export type HeaderPaymentPill = "awaiting_collection" | "awaiting_transfer" | "partially_refunded" | "failed";

export function headerPaymentPill(order: Pick<OrderActionFacts, "status" | "paymentStatus">): HeaderPaymentPill | null {
    if (order.status === "draft" || order.status === "cancelled") return null;
    switch (order.paymentStatus) {
        case "awaiting_collection":
        case "awaiting_transfer":
        case "partially_refunded":
            return order.paymentStatus;
        case "failed":
            return order.status === "failed" ? null : "failed";
        default:
            return null;
    }
}
