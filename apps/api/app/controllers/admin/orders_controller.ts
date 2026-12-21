import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";
import emitter from "@adonisjs/core/services/emitter";
import type { ModelQueryBuilderContract } from "@adonisjs/lucid/types/model";
import { DateTime } from "luxon";

import { isOfflinePaymentMethod, isPaymentReceived } from "#enums/order_payment_status";
import { isOrderStatus, ORDER_STATUS_VALUES, OrderStatus } from "#enums/order_status";
import { BusinessRuleException, OrderRuleException } from "#exceptions/domain_exceptions";
import { withoutField } from "#lib/table_view/without_field";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import OrderLineItem from "#models/order_line_item";
import PaymentGateway from "#models/payment_gateway";
import Product from "#models/product";
import ProductVariation from "#models/product_variation";
import { recordAudit } from "#services/admin_audit_log_service";
import { loadAdminOrder } from "#services/admin_order_loader";
import { GRANT_TRACKING_NUMBER_RE, grantOf, refuseForGrant } from "#services/ai/field_refusals";
import { CacheInvalidation } from "#services/cache_invalidation";
import { orderNotifications } from "#services/messaging/order_notifications";
import { withRefundedTotal } from "#services/order_refunded_total";
import { orderStateMachine } from "#services/order_state_machine";
import { resolveVariantTerms, withVariantTerms } from "#services/order_variant_terms";
import { listedOrders } from "#services/orders/listed_orders";
import { resolveProvinceIds, whereShipToProvince } from "#services/orders/province_filter";
import { currentTenantId, currentTrx, withTenantTransaction } from "#services/tenant_context";
import { nextNumber } from "#services/tenant_numbering_service";
import { type AdminOrdersViewQuery, adminOrdersView } from "#table_views/admin/orders";
import OrderTransformer from "#transformers/order_transformer";
import {
    adminOrderBatchValidator,
    adminOrderCountsValidator,
    adminOrderCreateValidator,
    adminOrderListValidator,
    adminOrderMarkPaidValidator,
    adminOrderMarkShippedValidator,
    adminOrderStatusValidator,
    adminOrderUpdateValidator,
} from "#validators/admin/order_validator";

/**
 * Admin CRUD over `orders`. List + search + filter, single-resource show, manual creation, header
 * patches, soft-delete, status transitions (delegated to `OrderStateMachine`), and a batch
 * endpoint. Reading historical orders works even for soft-deleted customers because the customer
 * FK uses `ON DELETE RESTRICT` — the customer's `deleted_at` flag is informational only.
 */
export default class AdminOrdersController {
    async index(ctx: HttpContext) {
        /** Validator output is the view's parsed query plus the endpoint's `q` + `trashed`
         * extensions — the latter two aren't expressible as TableView fields (multi-column ILIKE
         * + a controller-side scope flip respectively), so they pass through here. */
        const payload = (await ctx.request.validateUsing(adminOrderListValidator)) as AdminOrdersViewQuery & {
            q?: string;
            trashed?: boolean;
            country?: string[];
            province?: string;
        };

        const builder = Order.query().apply(listedOrders);
        if (payload.trashed === true) builder.whereNotNull("orders.deleted_at");
        else builder.whereNull("orders.deleted_at");

        if (payload.q !== undefined) {
            const needle = `%${payload.q.toLowerCase()}%`;
            const numeric = Number(payload.q);
            /** A grant sees no billing email (route policy `mask`), so it matches the whole address only:
             * a substring match would let it rebuild a hidden email from whether rows come back. */
            const viaGrant = ctx.mcp !== undefined && ctx.mcp !== null;
            builder.where((sub) => {
                if (viaGrant) sub.whereRaw("LOWER(COALESCE(orders.billing_email, '')) = ?", [payload.q!.trim().toLowerCase()]);
                else sub.whereRaw("LOWER(COALESCE(orders.billing_email, '')) LIKE ?", [needle]);
                if (Number.isFinite(numeric)) {
                    sub.orWhere("orders.order_number", numeric).orWhere("orders.id", numeric);
                }
            });
        }

        /** Country is a multi-select on the order's billing address — not an `orders` column, so it
         * rides as a controller-side `whereExists` against `order_addresses` rather than the
         * TableView grammar. Values are uppercased ISO-2; the DB stores the same. */
        const countries = (payload.country ?? []).map((c) => c.toUpperCase()).filter((c) => c.length > 0);
        if (countries.length > 0) {
            builder.whereIn("orders.id", (sub) =>
                sub.select("order_id").from("order_addresses").where("kind", "billing").whereIn("country", countries),
            );
        }

        if (payload.province !== undefined) whereShipToProvince(builder, await resolveProvinceIds(payload.province));

        const withRegion = (address: ModelQueryBuilderContract<typeof OrderAddress>) =>
            address.preload("region", (region) => region.preload("translations"));
        builder
            .preload("lineItems")
            .preload("couponLines")
            .preload("billingAddress", withRegion)
            .preload("shippingAddress", withRegion)
            .preload("customer", (customer) => customer.preload("user"));
        withRefundedTotal(builder);

        const { data, meta } = await adminOrdersView.run<Order>(builder, payload);

        return {
            data: data.map((o) => new OrderTransformer(o).forAdminList(ctx.i18n.locale)),
            meta,
        };
    }

    /**
     * Grouped status counts used by the admin Orders tab strip. Single SQL pass — one row per status
     * across the entire `orders` table (excluding soft-deleted rows, with `trashed` as the
     * deleted-bucket aggregate). Returned as `{ all, draft, pending, on_hold, processing, completed,
     * cancelled, refunded, failed, trashed }`.
     *
     * Takes the list's `filter[]` / `filterOr[]`, so a list scoped to one customer
     * (`filter[]=customer_id:eq:7`) or one coupon (`filter[]=coupon_id:in:3`) counts only those
     * orders. A `status` filter is ignored: the tabs are the statuses.
     */
    async counts(ctx: HttpContext) {
        const parsed = await adminOrderCountsValidator.validate(ctx.request.qs());
        const filters = withoutField(parsed, "status");
        const liveRows = (await adminOrdersView
            .applyFilters(Order.query().apply(listedOrders).whereNull("orders.deleted_at"), filters)
            .groupBy("orders.status")
            .select("orders.status")
            .count("* as count")
            .pojo()) as { status: string; count: string | number }[];
        const trashedRows = (await adminOrdersView
            .applyFilters(Order.query().apply(listedOrders).whereNotNull("orders.deleted_at"), filters)
            .count("* as count")
            .pojo()) as { count: string | number }[];
        const trashedRow = trashedRows[0];

        const counts: Record<string, number> = { all: 0, trashed: Number(trashedRow?.count ?? 0) };
        for (const status of ORDER_STATUS_VALUES) counts[status] = 0;
        for (const row of liveRows) {
            const status = String(row.status);
            counts[status] = Number(row.count);
            counts.all += Number(row.count);
        }

        ctx.response.header("cache-control", "private, max-age=10");
        return { data: counts };
    }

    async show(ctx: HttpContext) {
        const order = await this.findOrFail(ctx.params.id);
        return { data: new OrderTransformer(order).forAdmin() };
    }

    async store(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminOrderCreateValidator);
        const gateway = await PaymentGateway.find(payload.payment_gateway_id);
        if (!gateway) {
            throw new Exception("Payment method is unavailable", {
                status: 422,
                code: "E_PAYMENT_GATEWAY_INVALID",
            });
        }

        const order = await withTenantTransaction(async (trx) => {
            const created = new Order();
            created.useTransaction(trx);
            created.orderNumber = await nextNumber("order", { client: trx });
            created.status = OrderStatus.Draft;
            created.customerId = payload.customer_id ?? null;
            created.currency = "IRR";
            created.currencyDisplay = "IRT";
            created.pricesIncludeTax = true;
            created.createdVia = "admin";
            created.paymentGatewayIdSnapshot = gateway.id;
            created.paymentMethodCodeSnapshot = gateway.code;
            created.paymentMethodTitleSnapshot = gateway.code;
            created.customerNote = payload.customer_note ?? null;
            created.billingEmail = payload.billing_address.email ?? null;
            await created.save();

            await this.writeAddress(trx, created, "billing", payload.billing_address);
            if (payload.shipping_address) {
                await this.writeAddress(trx, created, "shipping", payload.shipping_address);
            }

            let itemsTotal = 0;
            for (const line of payload.lines) {
                const product = await Product.find(line.product_id, { client: trx });
                if (!product) {
                    throw new Exception(`Product ${line.product_id} not found`, {
                        status: 422,
                        code: "E_PRODUCT_MISSING",
                    });
                }
                const variation =
                    line.variation_id === undefined || line.variation_id === null
                        ? null
                        : await ProductVariation.find(line.variation_id, { client: trx });
                const lineItem = new OrderLineItem();
                lineItem.useTransaction(trx);
                lineItem.orderId = created.id;
                lineItem.productId = product.id;
                lineItem.variationId = variation === null ? null : variation.id;
                const translation = await product.related("translations").query().useTransaction(trx).first();
                lineItem.nameSnapshot = translation?.name ?? `#${product.id}`;
                lineItem.skuSnapshot = variation?.sku ?? product.sku ?? null;
                lineItem.quantity = line.quantity;
                const price = Number(variation?.regularPrice ?? product.regularPrice ?? 0);
                lineItem.priceSnapshot = price;
                const gross = price * line.quantity;
                lineItem.subtotal = gross;
                lineItem.subtotalTax = 0;
                lineItem.total = gross;
                lineItem.totalTax = 0;
                lineItem.taxClassIdSnapshot = product.taxClassId ?? null;
                lineItem.attributesSnapshot =
                    variation === null
                        ? {}
                        : withVariantTerms(
                              {},
                              (await resolveVariantTerms([variation.id], ctx.i18n?.locale ?? "fa", trx)).get(
                                  Number(variation.id),
                              ),
                          );
                await lineItem.save();
                itemsTotal += gross;
            }

            created.itemsTotal = itemsTotal;
            created.grandTotal = itemsTotal;
            await created.save();
            return created;
        });

        ctx.response.status(201);
        await order.refresh();
        await this.loadForResponse(order);
        await CacheInvalidation.customerChanged(currentTenantId(), order.customerId as bigint | number | null | undefined);
        return { data: new OrderTransformer(order).forAdmin() };
    }

    async update(ctx: HttpContext) {
        const order = await this.findOrFail(ctx.params.id);
        const payload = await ctx.request.validateUsing(adminOrderUpdateValidator);
        if (payload.customer_note !== undefined) order.customerNote = payload.customer_note ?? null;
        if (payload.billing_email !== undefined) order.billingEmail = payload.billing_email ?? null;
        await order.save();
        await this.loadForResponse(order);
        await CacheInvalidation.customerChanged(currentTenantId(), order.customerId as bigint | number | null | undefined);
        return { data: new OrderTransformer(order).forAdmin() };
    }

    async destroy(ctx: HttpContext) {
        const order = await this.findOrFail(ctx.params.id);
        order.deletedAt = DateTime.utc();
        await order.save();
        await CacheInvalidation.customerChanged(currentTenantId(), order.customerId as bigint | number | null | undefined);
        return ctx.response.noContent();
    }

    /**
     * Marks a processing order as shipped — stamps `date_completed_at`, persists tracking metadata
     * on `attributes.shipping`, transitions the order to `completed`, and emits `order:shipped` so the
     * shopper gets the tracking SMS/email (unless `notify_customer: false`). Re-runs are idempotent: a tracking
     * update on an already-shipped order overwrites the metadata without re-triggering the
     * transition or the email.
     */
    async markShipped(ctx: HttpContext) {
        const order = await this.findOrFail(ctx.params.id);
        const payload = await ctx.request.validateUsing(adminOrderMarkShippedValidator);
        assertGrantShipment(ctx, payload);
        const recordedShipment = ((order.attributes as Record<string, unknown> | null)?.shipping ?? null) as Record<
            string,
            unknown
        > | null;
        /** Completed, or a COD order whose shipment is already recorded: a re-run only updates the tracking. */
        const alreadyShipped =
            order.status === OrderStatus.Completed ||
            (recordedShipment !== null && typeof recordedShipment.shipped_at === "string");

        const shippingAttr = {
            tracking_number: payload.tracking_number ?? null,
            tracking_url: payload.tracking_url ?? null,
            carrier: payload.carrier ?? null,
            shipped_at: alreadyShipped ? (recordedShipment?.shipped_at ?? DateTime.utc().toISO()) : DateTime.utc().toISO(),
        };
        order.attributes = { ...(order.attributes as Record<string, unknown>), shipping: shippingAttr };
        await order.save();

        /**
         * Cash on delivery ships before it is paid (`docs/detail-pages.md` §3.6 (1)): a pending /
         * on-hold COD order records the shipment and tells the customer, with no status change. The
         * later mark-paid takes it through processing to completed in one go.
         */
        const shipsBeforePaid =
            !alreadyShipped &&
            (order.status === OrderStatus.Pending || order.status === OrderStatus.OnHold) &&
            order.paymentMethodCodeSnapshot === "cod" &&
            !isPaymentReceived(order);
        if (shipsBeforePaid && payload.notify_customer !== false) {
            await emitter.emit("order:shipped", {
                order,
                shipment: {
                    trackingNumber: payload.tracking_number ?? null,
                    trackingUrl: payload.tracking_url ?? null,
                    carrier: payload.carrier ?? null,
                },
            });
        }

        if (!alreadyShipped && order.status === OrderStatus.Processing) {
            await orderStateMachine.transition(order, OrderStatus.Completed, {
                actor: ctx.auth.user,
                reason: payload.tracking_number ? `Shipped — ${payload.tracking_number}` : "Marked shipped",
            });
            if (payload.notify_customer !== false) {
                await emitter.emit("order:shipped", {
                    order,
                    shipment: {
                        trackingNumber: payload.tracking_number ?? null,
                        trackingUrl: payload.tracking_url ?? null,
                        carrier: payload.carrier ?? null,
                    },
                });
            }
        }

        await recordAudit({
            ctx,
            action: "order.shipped",
            entityKind: "order",
            entityId: Number(order.id),
            payload: {
                tracking_number: shippingAttr.tracking_number,
                carrier: shippingAttr.carrier,
                tracking_update: alreadyShipped,
                notify_customer: payload.notify_customer !== false,
            },
        });
        await order.refresh();
        await this.loadForResponse(order);
        return { data: new OrderTransformer(order).forAdmin() };
    }

    /**
     * Re-sends the order confirmation (SMS + email, per the shop's notification toggles) through the
     * messaging engine with a fresh idempotency suffix, so it goes out even though the original
     * confirmation already did. Returns 202 to advertise the async semantics.
     */
    async resendConfirmation(ctx: HttpContext) {
        const order = await this.findOrFail(ctx.params.id);
        await orderNotifications.placed(order, { resendKey: String(Date.now()) });
        ctx.response.status(202);
        return { data: { order_id: Number(order.id), queued: true } };
    }

    /**
     * `POST /:id/mark-paid` — the shop confirms it received the money for an offline-gateway order
     * (cash collected on delivery, bank transfer seen on the statement). Offline attempts are
     * `verified` at checkout only in the "accepted" sense, so the order waits in `on_hold` until
     * this runs: it moves the order to `processing` through the state machine (stamping
     * `date_paid_at`, writing the status-history row with the actor, and firing the shopper's
     * "paid" notification), then records an `order.payment_received` audit row.
     *
     * Settle-then-persist (backend half): an order that is already paid answers 200 with the
     * current resource and writes nothing, so a double click or a second operator never adds a
     * second history / audit row. Online-gateway orders are refused — the PSP verify / reconcile
     * owns their payment state.
     */
    async markPaid(ctx: HttpContext) {
        const numericId = Number(ctx.params.id);
        if (!Number.isFinite(numericId)) {
            throw new Exception("Order not found", { status: 404, code: "E_NOT_FOUND" });
        }
        const payload = await ctx.request.validateUsing(adminOrderMarkPaidValidator);
        const reference = payload.reference ?? null;
        const paidAt = payload.paid_at ? DateTime.fromJSDate(payload.paid_at).toUTC().toISO() : null;
        const changed = await withTenantTransaction(async (trx) => {
            // oxlint-disable-next-line raayti/orders-listed-scope -- single order by id
            const order = await Order.query({ client: trx }).where("id", numericId).whereNull("deleted_at").forUpdate().first();
            if (!order) throw new Exception("Order not found", { status: 404, code: "E_NOT_FOUND" });
            if (isPaymentReceived(order)) return false;
            if (!isOfflinePaymentMethod(order.paymentMethodCodeSnapshot)) {
                throw new BusinessRuleException(
                    "Only cash-on-delivery and bank-transfer orders can be marked paid by hand",
                    "offline_payment_method_required",
                );
            }
            if (order.status !== OrderStatus.OnHold && order.status !== OrderStatus.Pending) {
                throw new BusinessRuleException(
                    `An order in status "${order.status}" cannot be marked paid`,
                    "order_not_awaiting_payment",
                    { status: order.status },
                );
            }
            const shipped = ((order.attributes as Record<string, unknown> | null)?.shipping ?? null) as Record<
                string,
                unknown
            > | null;
            if (reference !== null || paidAt !== null) {
                order.attributes = {
                    ...(order.attributes as Record<string, unknown>),
                    manual_payment: { reference, paid_at: paidAt, recorded_at: DateTime.utc().toISO() },
                };
                await order.save();
            }
            await orderStateMachine.transition(order, OrderStatus.Processing, {
                actor: ctx.auth.user,
                reason: `payment.${order.paymentMethodCodeSnapshot}.received`,
                trx,
            });
            /** A COD order that already went out with the courier is done once its cash is in. */
            if (shipped !== null && typeof shipped.shipped_at === "string") {
                await orderStateMachine.transition(order, OrderStatus.Completed, {
                    actor: ctx.auth.user,
                    reason: `payment.${order.paymentMethodCodeSnapshot}.received_after_shipment`,
                    trx,
                });
            }
            await recordAudit({
                ctx,
                action: "order.payment_received",
                entityKind: "order",
                entityId: Number(order.id),
                payload: {
                    method: order.paymentMethodCodeSnapshot,
                    amount: Number(order.grandTotal),
                    reference,
                    paid_at: paidAt,
                },
                trx,
            });
            return true;
        });

        const order = await this.findOrFail(numericId);
        if (changed) {
            await CacheInvalidation.customerChanged(currentTenantId(), order.customerId as bigint | number | null | undefined);
        }
        return { data: new OrderTransformer(order).forAdmin() };
    }

    async transitionStatus(ctx: HttpContext) {
        const order = await this.findOrFail(ctx.params.id);
        const payload = await ctx.request.validateUsing(adminOrderStatusValidator);
        if (!isOrderStatus(payload.to_status)) {
            throw new Exception("Unknown status value", { status: 422, code: "E_VALIDATION_ERROR" });
        }
        await assertAdminTransitionAllowed(ctx, order, payload.to_status);
        const from = order.status;
        await orderStateMachine.transition(order, payload.to_status, {
            actor: ctx.auth.user,
            reason: payload.reason ?? null,
        });
        await recordAudit({
            ctx,
            action: "order.status.update",
            entityKind: "order",
            entityId: Number(order.id),
            payload: { from, to: payload.to_status, reason: payload.reason ?? null },
        });
        await order.refresh();
        await this.loadForResponse(order);
        return { data: new OrderTransformer(order).forAdmin() };
    }

    async batch(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminOrderBatchValidator);
        const result = await withTenantTransaction(async (trx) => {
            const updated: Order[] = [];
            const deletedIds: Array<bigint | number> = [];
            for (const patch of payload.update ?? []) {
                const order = await Order.query({ client: trx }).apply(listedOrders).where("id", patch.id).first();
                if (!order) {
                    throw new Exception(`Order ${patch.id} not found`, { status: 404, code: "E_NOT_FOUND" });
                }
                if (patch.customer_note !== undefined) order.customerNote = patch.customer_note ?? null;
                if (patch.billing_email !== undefined) order.billingEmail = patch.billing_email ?? null;
                await order.save();
                updated.push(order);
            }
            const now = DateTime.utc();
            for (const id of payload.delete ?? []) {
                const order = await Order.query({ client: trx }).apply(listedOrders).where("id", id).first();
                if (!order) {
                    throw new Exception(`Order ${id} not found`, { status: 404, code: "E_NOT_FOUND" });
                }
                order.deletedAt = now;
                await order.save();
                deletedIds.push(id);
            }
            return { updated, deletedIds };
        });

        return {
            data: {
                updated: result.updated.map((o) => new OrderTransformer(o).forList()),
                deleted: result.deletedIds,
            },
        };
    }

    private async writeAddress(
        // oxlint-disable-next-line typescript/no-explicit-any -- Lucid's TransactionClientContract has open generics that don't simplify here; the writer only uses .from()/.where()/.insert() so the loose type is safe.
        trx: any,
        order: Order,
        kind: "billing" | "shipping",
        payload: {
            first_name: string;
            last_name: string;
            company?: string | null;
            address_line_1: string;
            address_line_2?: string | null;
            city: string;
            region_id?: number | null;
            region_text?: string | null;
            postcode?: string | null;
            country: string;
            phone?: string | null;
            email?: string | null;
        },
    ): Promise<void> {
        const row = new OrderAddress();
        row.useTransaction(trx);
        row.orderId = order.id;
        row.kind = kind;
        row.firstName = payload.first_name;
        row.lastName = payload.last_name;
        row.company = payload.company ?? null;
        row.addressLine1 = payload.address_line_1;
        row.addressLine2 = payload.address_line_2 ?? null;
        row.city = payload.city;
        row.regionId = payload.region_id ?? null;
        row.regionText = payload.region_text ?? null;
        row.postcode = payload.postcode ?? null;
        row.country = payload.country.toUpperCase();
        row.phone = payload.phone ?? null;
        row.email = payload.email ?? null;
        row.attributes = {};
        await row.save();
    }

    private async findOrFail(id: unknown): Promise<Order> {
        const numericId = Number(id);
        if (!Number.isFinite(numericId)) {
            throw new Exception("Order not found", { status: 404, code: "E_NOT_FOUND" });
        }
        // oxlint-disable-next-line raayti/orders-listed-scope -- single order by id
        const order = await Order.query().where("id", numericId).whereNull("deleted_at").first();
        if (!order) {
            throw new Exception("Order not found", { status: 404, code: "E_NOT_FOUND" });
        }
        await this.loadForResponse(order);
        return order;
    }

    private async loadForResponse(order: Order): Promise<void> {
        await loadAdminOrder(order);
    }
}

/**
 * A grant request's shipment (`docs/mcp.md` §4.9.5, §7.7): the shopper's notification may carry a
 * tracking number of a strict shape, never a link.
 */
function assertGrantShipment(ctx: HttpContext, payload: { tracking_url?: string | null; tracking_number?: string | null }): void {
    if (!grantOf(ctx)) return;
    if (payload.tracking_url) refuseForGrant(ctx, "tracking_url");
    if (payload.tracking_number && !GRANT_TRACKING_NUMBER_RE.test(payload.tracking_number)) {
        refuseForGrant(ctx, "tracking_number", "pattern");
    }
}

/**
 * The status changes a grant request may not make (§4.9.5): refunding (refunds are phase 2), and
 * cancelling a paid order (phase 2, a dashboard approval). Marking paid has no status route here and
 * stays dashboard-only (`admin.orders.markPaid`).
 */
function assertGrantTransition(ctx: HttpContext, order: Order, to: OrderStatus): void {
    if (!grantOf(ctx)) return;
    if (to === OrderStatus.Refunded) refuseForGrant(ctx, "to_status", "phase_2");
    if (to === OrderStatus.Cancelled && isPaymentReceived(order)) refuseForGrant(ctx, "to_status", "phase_2");
}

/**
 * The free status endpoint never stands in for the named order actions (`docs/detail-pages.md`
 * §3.6 (2)): an unpaid order reaches processing only through mark-paid, refunded only through a
 * refund, and a paid order is refunded before it is cancelled. The state machine itself stays as it
 * is, so the PSP callbacks and the refund service keep driving it.
 */
async function assertAdminTransitionAllowed(ctx: HttpContext, order: Order, to: OrderStatus): Promise<void> {
    assertGrantTransition(ctx, order, to);
    if (to === OrderStatus.Processing && !isPaymentReceived(order)) {
        throw new OrderRuleException(
            "E_ORDER_USE_MARK_PAID",
            ctx.i18n.t("messages.errors.orders.use_mark_paid", {}, "Use mark-paid"),
            422,
        );
    }
    if (to === OrderStatus.Refunded) {
        const refund = await currentTrx().from("order_refunds").where("order_id", Number(order.id)).first();
        if (!refund) {
            throw new OrderRuleException(
                "E_ORDER_USE_REFUND",
                ctx.i18n.t("messages.errors.orders.use_refund", {}, "Use a refund"),
                422,
            );
        }
    }
    if (to === OrderStatus.Cancelled && isPaymentReceived(order)) {
        throw new OrderRuleException(
            "E_ORDER_REFUND_FIRST",
            ctx.i18n.t("messages.errors.orders.refund_first", {}, "Refund first"),
            422,
        );
    }
}
