import type { HttpContext } from "@adonisjs/core/http";
import lock from "@adonisjs/lock/services/main";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import vine from "@vinejs/vine";

import { cancelOrder, viewOrder } from "#abilities/main";
import { OrderStatus } from "#enums/order_status";
import { AccountRuleException, ResourceConflictException } from "#exceptions/domain_exceptions";
import Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import ReturnRequest from "#models/return_request";
import { ACCOUNT_ORDER_TABS, type AccountOrderTab, applyOrderTab, countOrderTabs } from "#services/account/order_tabs";
import { numericParam, requireShopper } from "#services/account/shopper";
import { loadRefundedTotal, withRefundedTotal } from "#services/order_refunded_total";
import { orderStateMachine } from "#services/order_state_machine";
import { listedOrders } from "#services/orders/listed_orders";
import { returnService } from "#services/return_service";
import { accountOrdersView, type AccountOrdersViewQuery } from "#table_views/account/orders";
import OrderInvoiceTransformer from "#transformers/order_invoice_transformer";
import OrderTransformer from "#transformers/order_transformer";
import ReturnRequestTransformer from "#transformers/return_request_transformer";

const accountOrdersListValidator = vine.compile(
    vine.object({
        ...accountOrdersView.schema.getProperties(),
        tab: vine.enum(ACCOUNT_ORDER_TABS).optional(),
    }),
);

const cancelValidator = vine.compile(vine.object({ reason: vine.string().trim().maxLength(500).optional().nullable() }));

/** Orders a shopper may cancel themselves: nothing has been paid or prepared yet. */
const SHOPPER_CANCELLABLE = new Set<string>([OrderStatus.Pending, OrderStatus.OnHold]);

/** Every relation the line thumbnails read. */
function withLineImages(query: ModelQueryBuilderContract<typeof OrderLineItem, OrderLineItem>) {
    query
        .orderBy("id", "asc")
        .preload("product", (product) => product.preload("images", (images) => images.preload("media")))
        .preload("variation", (variation) => variation.preload("image"));
}

/**
 * `GET /api/v1/account/orders` and friends. The list filters at the SQL layer (customer scope +
 * draft/deleted exclusion are invariants, `tab` narrows to current / delivered / returned /
 * cancelled); single-order endpoints load by id and authorise with {@link viewOrder}, so a probe
 * at another shopper's order is a 403, not a 404.
 */
export default class AccountOrdersController {
    async index(ctx: HttpContext) {
        const { customer } = await requireShopper(ctx);
        const parsed = (await accountOrdersListValidator.validate(ctx.request.qs())) as AccountOrdersViewQuery & {
            tab?: AccountOrderTab;
        };

        const builder = Order.query()
            .apply(listedOrders)
            .where("customer_id", Number(customer.id))
            .whereNot("status", OrderStatus.Draft)
            .whereNull("deleted_at")
            .preload("lineItems", withLineImages)
            .preload("billingAddress")
            .preload("shippingAddress");
        if (parsed.tab) applyOrderTab(builder, parsed.tab);
        withRefundedTotal(builder);

        const { data, meta } = await accountOrdersView.run<Order>(builder, parsed);
        return { data: data.map((order) => new OrderTransformer(order).forAccountList()), meta };
    }

    /** `GET /api/v1/account/orders/counts` — how many orders sit in each tab (one query). */
    async counts(ctx: HttpContext) {
        const { customer } = await requireShopper(ctx);
        return { data: await countOrderTabs(Number(customer.id)) };
    }

    async show(ctx: HttpContext) {
        const order = await this.loadOwned(ctx, (q) =>
            q
                .preload("lineItems", withLineImages)
                .preload("billingAddress")
                .preload("shippingAddress")
                .preload("shippingLines")
                .preload("taxLines")
                .preload("couponLines")
                .preload("feeLines")
                .preload("statusHistory"),
        );
        await loadRefundedTotal(order);
        const [eligibility, returns] = await Promise.all([
            returnService.eligibility(order),
            ReturnRequest.query().where("order_id", Number(order.id)).preload("items").orderBy("id", "desc"),
        ]);

        return {
            data: {
                ...new OrderTransformer(order).forDetail(),
                can_cancel: SHOPPER_CANCELLABLE.has(order.status),
                return_eligibility: eligibility,
                returns: returns.map((row) => new ReturnRequestTransformer(row).forOrderSummary()),
            },
        };
    }

    /**
     * `POST /api/v1/account/orders/:id/cancel` — the shopper cancels an order that has not been
     * paid or prepared (`pending` / `on_hold`). Runs under the per-order lock the payment verify
     * and refund paths share, so a payment callback can't land on a half-cancelled order.
     */
    async cancel(ctx: HttpContext) {
        const user = ctx.auth.getUserOrFail();
        const payload = await ctx.request.validateUsing(cancelValidator);
        const order = await this.loadOwned(ctx);
        await ctx.bouncer.authorize(cancelOrder, order);

        const [acquired] = await lock.createLock(`order:${Number(order.id)}`, "30s").runImmediately(async () => {
            await order.refresh();
            if (!SHOPPER_CANCELLABLE.has(order.status)) {
                throw new AccountRuleException("E_ORDER_NOT_CANCELLABLE", "This order can no longer be cancelled", 422);
            }
            await orderStateMachine.transition(order, OrderStatus.Cancelled, {
                actor: user,
                reason: payload.reason ? `Cancelled by customer: ${payload.reason}` : "Cancelled by customer",
            });
        });
        if (!acquired) {
            throw new ResourceConflictException("order is being processed concurrently", {
                resource: "orders",
                id: Number(order.id),
                code: "E_CONCURRENT_PROCESSING",
            });
        }
        await loadRefundedTotal(order);
        return { data: new OrderTransformer(order).forList() };
    }

    /**
     * `GET /api/v1/account/orders/:id/invoice` — everything a printable invoice needs (shop identity,
     * buyer, lines with tax, totals). Cancelled / failed orders have no invoice; an unpaid order's
     * invoice is a proforma (`is_paid: false`).
     */
    async invoice(ctx: HttpContext) {
        const order = await this.loadOwned(ctx, (q) =>
            q
                .preload("lineItems", (lines) => lines.orderBy("id", "asc"))
                .preload("billingAddress")
                .preload("shippingAddress")
                .preload("shippingLines")
                .preload("feeLines")
                .preload("couponLines")
                .preload("customer", (customer) => customer.preload("iranProfile").preload("user")),
        );
        if (order.status === OrderStatus.Cancelled || order.status === OrderStatus.Failed) {
            throw new AccountRuleException("E_INVOICE_UNAVAILABLE", "This order has no invoice", 422);
        }
        await loadRefundedTotal(order);
        return { data: await OrderInvoiceTransformer.build(order) };
    }

    private async loadOwned(
        ctx: HttpContext,
        preload?: (query: ModelQueryBuilderContract<typeof Order, Order>) => void,
    ): Promise<Order> {
        const id = numericParam(ctx.params.id, "Order not found");
        const query = Order.query()
            .apply(listedOrders)
            .where("id", id)
            .whereNot("status", OrderStatus.Draft)
            .whereNull("deleted_at");
        preload?.(query);
        const order = await query.first();
        if (!order) throw new AccountRuleException("E_NOT_FOUND", "Order not found", 404);
        await ctx.bouncer.authorize(viewOrder, order);
        return order;
    }
}
