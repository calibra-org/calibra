import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { OrderStatus } from "#enums/order_status";
import { UserFactory } from "#factories/user_factory";
import Customer from "#models/customer";
import type Order from "#models/order";
import OrderAddress from "#models/order_address";
import type User from "#models/user";
import { createTaxableProduct } from "#tests/helpers/cart";
import { truncatePhase03Tables } from "#tests/helpers/db";
import { makeDraftOrder } from "#tests/helpers/orders";
import { advanceOrderTo, resetWithPhase07 } from "#tests/helpers/refunds";
import { TEST_TENANT_ID } from "#tests/helpers/tenant";

let phoneSeq = 0;

/** Clean order + refund space, plus the account-area tables. */
export async function resetAccountArea(): Promise<void> {
    await resetWithPhase07();
    await truncatePhase03Tables();
    await db.rawQuery(
        `TRUNCATE TABLE "return_request_items", "return_requests", "email_verification_tokens", "product_reviews", "customer_marketing_consent_history", "customer_marketing_prefs" RESTART IDENTITY CASCADE`,
    );
    await db.from("tenant_number_counters").where("kind", "return").delete();
}

/** A signed-in shopper (phone OTP style: phone on the user, no email unless given) with a customer row. */
export async function createShopper(opts: { email?: string | null; locale?: string } = {}): Promise<{
    user: User;
    customer: Customer;
    phone: string;
}> {
    phoneSeq += 1;
    const phone = `0912${String(4_000_000 + phoneSeq).padStart(7, "0")}`;
    const user = await UserFactory.merge({ email: opts.email ?? null, phone, locale: (opts.locale ?? "fa") as "fa" }).create();
    const customer = await Customer.create({
        userId: user.id,
        firstName: "Sara",
        lastName: "Karimi",
        phone,
        countryDefault: "IR",
        isPayingCustomer: false,
    });
    return { user, customer, phone };
}

export async function createAdmin(): Promise<User> {
    return UserFactory.apply("admin").create();
}

/**
 * An order for `customer` advanced to `status`, with a billing address carrying the shopper's
 * phone (so notifications have a recipient). `deliveredDaysAgo` back-dates `date_completed_at`.
 */
export async function orderFor(
    customer: Customer,
    opts: { status?: OrderStatus; quantity?: number; price?: number; deliveredDaysAgo?: number; phone?: string } = {},
): Promise<Order> {
    const product = await createTaxableProduct({ regularPrice: opts.price ?? 1_000_000 });
    const order = await makeDraftOrder({
        customerId: Number(customer.id),
        productId: Number(product.id),
        quantity: opts.quantity ?? 2,
        price: opts.price ?? 1_000_000,
    });
    await OrderAddress.create({
        tenantId: TEST_TENANT_ID,
        orderId: order.id,
        kind: "billing",
        firstName: "Sara",
        lastName: "Karimi",
        addressLine1: "Valiasr 1",
        city: "Tehran",
        country: "IR",
        phone: opts.phone ?? customer.phone,
    } as never);
    const status = opts.status ?? OrderStatus.Completed;
    if (status === OrderStatus.Draft) return order;
    if (status === OrderStatus.Cancelled) {
        await advanceOrderTo(order, OrderStatus.Pending);
        const { orderStateMachine } = await import("#services/order_state_machine");
        await orderStateMachine.transition(order, OrderStatus.Cancelled);
        return order;
    }
    await advanceOrderTo(order, status);
    if (status === OrderStatus.Completed && opts.deliveredDaysAgo !== undefined) {
        order.dateCompletedAt = DateTime.utc().minus({ days: opts.deliveredDaysAgo });
        await order.save();
    }
    return order;
}
