import { DateTime } from "luxon";
import { createHash, randomUUID } from "node:crypto";

import { OrderStatus } from "#enums/order_status";
import {
    GatewayNotConfiguredException,
    GatewayNotImplementedException,
    PaymentInitFailedException,
} from "#exceptions/payment_exceptions";
import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import Order from "#models/order";
import PaymentGateway from "#models/payment_gateway";
import type SalesInvoice from "#models/sales_invoice";
import SalesInvoiceEvent from "#models/sales_invoice_event";
import type SalesInvoiceLine from "#models/sales_invoice_line";
import { InsufficientStockError, InventoryItemMissingError, type InventoryTarget } from "#services/inventory_service";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { orderStateMachine } from "#services/order_state_machine";
import { paymentAdapterRegistry } from "#services/payment_adapter_registry";
import { paymentService } from "#services/payment_service";
import { storedLineContent } from "#services/sales_invoices/document_view";
import { transition } from "#services/sales_invoices/invoice_rules";
import { ruleState, salesInvoiceLines, writeEvent, type Writer } from "#services/sales_invoices/invoice_service";
import { salesInvoiceByToken } from "#services/sales_invoices/links";
import { buildSalesInvoiceOrder } from "#services/sales_invoices/order_builder";
import { paymentStates } from "#services/sales_invoices/payment_state";
import { documentNumber, SALES_INVOICE_ENTITY_KIND } from "#services/sales_invoices/sending";
import { lineWarnings, UNAVAILABLE_LINE_WARNINGS } from "#services/sales_invoices/warnings";
import { withSavepoint } from "#services/savepoint";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/**
 * The customer's pay click (`docs/invoices.md` §4.4, §4.5). Everything runs on the request
 * transaction, which rolls back on any 4xx or 5xx: a refusal that writes nothing throws, while an
 * outcome that must be kept (a stock block, a payment that could not start) is returned and answered
 * 200. The document row stays locked throughout, so two clicks are served one after the other.
 */

/** How long the PSP page is expected to be open; a hint for the UI, never the paying state (§2.2). */
const PAY_LOCK_MINUTES = 20;

/** The least wait a second device is told, however old the live attempt is. */
const MIN_RETRY_AFTER_SECONDS = 30;

/** A customer's own actions on the public page. */
export const CUSTOMER_WRITER: Writer = { userId: null, grant: undefined, actorKind: "customer" };

export interface SalesInvoicePayInput {
    token: string;
    gatewayId: number;
    expectedVersion: number;
    /** The page's `Idempotency-Key`: one per pay button, so a double click replays the first attempt. */
    idempotencyKey: string | null;
}

/** `PublicSalesInvoicePayResult`. */
export type SalesInvoicePayOutcome =
    | { outcome: "redirect"; redirect_url: string }
    | { outcome: "stock_blocked"; lines: Array<{ line_id: number; name: string }> }
    | { outcome: "init_failed"; reason: string };

/** An enabled gateway of this shop that sends the customer to a PSP; anything else is 422. */
async function onlineGateway(id: number): Promise<PaymentGateway> {
    const gateway = await PaymentGateway.query().where("tenant_id", String(currentTenantId())).where("id", id).first();
    const usable =
        gateway?.enabled === true &&
        paymentAdapterRegistry.has(gateway.code) &&
        paymentAdapterRegistry.implementationStatus(gateway.code) === "live" &&
        paymentAdapterRegistry.get(gateway.code).capabilities.redirect;
    if (!gateway || !usable) throw salesInvoiceError("E_PAYMENT_GATEWAY_INVALID", { field: "payment_gateway_id" });
    return gateway;
}

/**
 * The attempt key of one page key: scoped to the document (attempt keys are unique across the
 * shop) and short enough for its column, with room for the order id and the retry number.
 */
function attemptKeyBase(invoiceId: number, key: string): string {
    return createHash("sha256").update(`sales-invoice:${invoiceId}:${key}`).digest("hex").slice(0, 40);
}

/**
 * The key a new attempt is stored under. The page keeps its key after a failed payment, and the engine
 * replays a known key whatever became of its attempt, so a retry gets the next number. The order id is
 * part of it because a document gets a new order once a member cancels or deletes the old one.
 */
async function nextAttemptKey(orderId: number, base: string): Promise<string> {
    const used = await currentTrx()
        .from("payment_attempts")
        .where("order_id", orderId)
        .whereLike("idempotency_key", `${base}-${orderId}-%`)
        .count("* as total")
        .first();
    return `${base}-${orderId}-${Number(used?.total ?? 0) + 1}`;
}

/** The attempt the engine stored under `key`; `null` when the gateway refused before there was one. */
async function attemptId(orderId: number, key: string): Promise<number | null> {
    const row = await currentTrx()
        .from("payment_attempts")
        .where({ order_id: orderId, idempotency_key: key })
        .select("id")
        .first();
    return row ? Number(row.id) : null;
}

/** `POST /storefront/sales-invoices/{token}/pay`. */
export async function paySalesInvoice(input: SalesInvoicePayInput): Promise<SalesInvoicePayOutcome> {
    const trx = currentTrx();
    const invoice = await salesInvoiceByToken(input.token, { forUpdate: true });
    const state = (await paymentStates([invoice])).get(Number(invoice.id))!;
    const now = DateTime.utc();
    const keyBase = attemptKeyBase(Number(invoice.id), input.idempotencyKey ?? randomUUID());
    const result = transition(
        ruleState(invoice, state.settled),
        {
            type: "pay_start",
            expectedVersion: input.expectedVersion,
            grandTotal: Number(invoice.grandTotal),
            sameKeyAsLiveAttempt: state.attempt?.idempotencyKey?.startsWith(`${keyBase}-`) ?? false,
        },
        now.toJSDate(),
        state.paying,
    );
    if (!result.ok) throw salesInvoiceError(result.error, refusalMeta(result.error, invoice, now));

    const gateway = await onlineGateway(input.gatewayId);
    if (result.effects.replayAttempt) {
        /**
         * Read without a lock: a PSP callback holds the attempt and the order while it waits for this
         * document, so locking either one here would deadlock with it.
         */
        const redirectUrl = await paymentService.attemptRedirectUrl(state.attempt!.id);
        if (redirectUrl === null) {
            throw salesInvoiceError("E_SALES_INVOICE_PAYMENT_PENDING", { retry_after: retryAfter(invoice, now) });
        }
        return { outcome: "redirect", redirect_url: redirectUrl };
    }

    const lines = await salesInvoiceLines(Number(invoice.id));
    const gone = await unavailableLines(lines);
    if (gone.length > 0) return stockBlocked(invoice, gone, now);

    let order: Order;
    try {
        order = await withSavepoint(trx, () => prepareOrder(invoice, lines, gateway));
    } catch (error) {
        if (error instanceof InsufficientStockError || error instanceof InventoryItemMissingError) {
            const { target } = error;
            return stockBlocked(
                invoice,
                lines.filter((line) => matchesTarget(line, target)),
                now,
            );
        }
        throw error;
    }

    invoice.useTransaction(trx);
    invoice.orderId = order.id;
    invoice.orderVersion = invoice.version;
    invoice.payLockUntil = now.plus({ minutes: PAY_LOCK_MINUTES });
    await invoice.save();

    const orderId = Number(order.id);
    const key = await nextAttemptKey(orderId, keyBase);
    const started = await startPayment(order, gateway, key);
    const attempt = { attempt_id: await attemptId(orderId, key), gateway_code: gateway.code };
    await writeEvent(
        invoice,
        "pay_started",
        CUSTOMER_WRITER,
        { ...attempt, amount: Number(invoice.grandTotal), order_id: orderId },
        trx,
    );
    if ("redirectUrl" in started) return { outcome: "redirect", redirect_url: started.redirectUrl };

    await orderStateMachine.transition(order, OrderStatus.Failed, { reason: "sales_invoice.init_failed", trx });
    invoice.payLockUntil = null;
    await invoice.save();
    await writeEvent(invoice, "pay_failed", CUSTOMER_WRITER, { ...attempt, reason: started.reason }, trx);
    return { outcome: "init_failed", reason: started.reason };
}

/** What a refusal tells the page beside its code: the current version, or how long to wait. */
function refusalMeta(code: string, invoice: SalesInvoice, now: DateTime): Record<string, unknown> {
    if (code === "E_SALES_INVOICE_CHANGED") return { version: invoice.version };
    if (code === "E_SALES_INVOICE_PAYMENT_PENDING") return { retry_after: retryAfter(invoice, now) };
    return {};
}

function retryAfter(invoice: SalesInvoice, now: DateTime): number {
    const left = invoice.payLockUntil === null ? 0 : invoice.payLockUntil.diff(now, "seconds").seconds;
    return Math.max(MIN_RETRY_AFTER_SECONDS, Math.ceil(left));
}

/** The document's order, locked; `null` when it never had one, or a member deleted it. */
async function linkedOrder(invoice: SalesInvoice): Promise<Order | null> {
    if (invoice.orderId === null) return null;
    // oxlint-disable-next-line raayti/orders-listed-scope -- the document pays through its own hidden order
    return Order.query().where("id", Number(invoice.orderId)).whereNull("deleted_at").forUpdate().first();
}

/**
 * The document's order, holding stock and ready to pay (§4.4 step 5). A first click builds it. A later
 * one reopens it, rebuilt first when the document has changed since, or was moved to another customer,
 * which makes no new version (its old reservation is released
 * through `failed`, because stock is released by the rows it was reserved for). An order a member
 * cancelled or deleted cannot be reopened, so the document gets a new one.
 */
async function prepareOrder(
    invoice: SalesInvoice,
    lines: readonly SalesInvoiceLine[],
    paymentGateway: PaymentGateway,
): Promise<Order> {
    const trx = currentTrx();
    const gateway = { id: Number(paymentGateway.id), code: paymentGateway.code };
    const move = (order: Order, to: OrderStatus, reason: string) => orderStateMachine.transition(order, to, { reason, trx });

    const existing = await linkedOrder(invoice);
    if (existing === null || existing.status === OrderStatus.Cancelled) {
        const order = await buildSalesInvoiceOrder(invoice, lines, gateway, trx);
        await move(order, OrderStatus.Pending, "sales_invoice.pay");
        return order;
    }
    if (existing.datePaidAt !== null) throw salesInvoiceError("E_SALES_INVOICE_PAID");
    if (existing.status !== OrderStatus.Pending && existing.status !== OrderStatus.Failed) {
        /** A member moved it out of the payment flow by hand (parked on hold, or fulfilled unpaid). */
        throw salesInvoiceError("E_SALES_INVOICE_NOT_PAYABLE");
    }

    const stale =
        invoice.orderVersion !== invoice.version ||
        Number(existing.grandTotal) !== Number(invoice.grandTotal) ||
        Number(existing.customerId) !== Number(invoice.customerId);
    if (stale) {
        if (existing.status === OrderStatus.Pending) await move(existing, OrderStatus.Failed, "sales_invoice.rebuild");
        await buildSalesInvoiceOrder(invoice, lines, gateway, trx, existing);
    } else {
        existing.useTransaction(trx);
        existing.paymentGatewayIdSnapshot = gateway.id;
        existing.paymentMethodCodeSnapshot = gateway.code;
        existing.paymentMethodTitleSnapshot = gateway.code;
        await existing.save();
    }
    if (existing.status === OrderStatus.Failed) await move(existing, OrderStatus.Pending, "sales_invoice.pay");
    return existing;
}

/** Asks the PSP for a payment page. The engine has already marked the attempt failed when it refuses. */
async function startPayment(
    order: Order,
    gateway: PaymentGateway,
    key: string,
): Promise<{ redirectUrl: string } | { reason: string }> {
    try {
        const started = await paymentService.init(order, gateway.id, key);
        if (started.redirect_url !== null && started.redirect_url !== undefined) return { redirectUrl: started.redirect_url };
        return { reason: started.attempt.errorCode ?? "init_no_redirect" };
    } catch (error) {
        if (error instanceof PaymentInitFailedException) return { reason: error.reason };
        if (error instanceof GatewayNotImplementedException) return { reason: "gateway_not_implemented" };
        if (error instanceof GatewayNotConfiguredException) return { reason: "gateway_not_configured" };
        throw error;
    }
}

function matchesTarget(line: SalesInvoiceLine, target: InventoryTarget): boolean {
    if (line.kind !== "product" || Number(line.productId) !== Number(target.productId)) return false;
    return Number(line.variationId ?? 0) === Number(target.variationId ?? 0);
}

/** The product rows whose product or variation the shop no longer sells (§2.1). */
async function unavailableLines(lines: readonly SalesInvoiceLine[]): Promise<SalesInvoiceLine[]> {
    const codes: ReadonlySet<string> = UNAVAILABLE_LINE_WARNINGS;
    const warnings = await lineWarnings(lines.map(storedLineContent));
    const positions = new Set(warnings.flatMap((warning) => (codes.has(warning.code) ? [warning.line] : [])));
    return lines.filter((_, index) => positions.has(index));
}

/** Records that the customer could not pay for lack of stock, and tells the team once an hour at most. */
async function stockBlocked(
    invoice: SalesInvoice,
    lines: readonly SalesInvoiceLine[],
    now: DateTime,
): Promise<SalesInvoicePayOutcome> {
    const blocked = lines.map((line) => ({ line_id: Number(line.id), name: line.name }));
    const recent = await SalesInvoiceEvent.query()
        .where("invoice_id", Number(invoice.id))
        .where("type", "pay_blocked_stock")
        .where("occurred_at", ">", now.minus({ hours: 1 }).toJSDate())
        .first();
    await writeEvent(invoice, "pay_blocked_stock", CUSTOMER_WRITER, { lines: blocked }, currentTrx());
    if (!recent) {
        await notifyAdmins({
            type: "sales_invoice.stock_blocked",
            titleKey: `notifications.sales_invoice_stock_blocked.title_${invoice.kind}`,
            bodyKey: "notifications.sales_invoice_stock_blocked.body",
            params: { number: documentNumber(invoice) ?? "", product: blocked[0]?.name ?? "" },
            entityKind: SALES_INVOICE_ENTITY_KIND,
            entityId: Number(invoice.id),
        });
    }
    return { outcome: "stock_blocked", lines: blocked };
}
