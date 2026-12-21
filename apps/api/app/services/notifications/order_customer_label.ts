import Customer from "#models/customer";
import Order from "#models/order";
import OrderAddress from "#models/order_address";
import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";

/** What an order knows about who placed it; every field is optional (guest checkouts carry little). */
export interface OrderCustomerFacts {
    name?: string | null;
    phone?: string | null;
    email?: string | null;
}

function nonBlank(value: string | null | undefined): string | null {
    const trimmed = typeof value === "string" ? value.trim() : "";
    return trimmed.length > 0 ? trimmed : null;
}

function fullName(first: string | null | undefined, last: string | null | undefined): string | null {
    return nonBlank(`${first ?? ""} ${last ?? ""}`);
}

/** A phone in the admin's usual masked form (`0913****871`); a non-Iranian number is masked as-is. */
function maskPhone(phone: string): string {
    return maskRecipient(normalizeIranianMobile(phone) ?? phone);
}

/**
 * The "placed by" label for an order notification: the customer's name, else their masked phone,
 * else their masked email. Returns `""` when the order carries none of them; the reader's locale
 * then renders "Guest" at display time (see {@link displayCustomerLabel}).
 */
export function customerLabel(facts: OrderCustomerFacts): string {
    const name = nonBlank(facts.name);
    if (name !== null) return name;
    const phone = nonBlank(facts.phone);
    if (phone !== null) return maskPhone(phone);
    const email = nonBlank(facts.email);
    if (email !== null) return maskRecipient(email);
    return "";
}

/**
 * Normalises a stored label for display. Rows written before labels were masked hold the raw
 * billing email, so a bare email or phone is masked here (masking is idempotent: an already-masked
 * value no longer looks like a bare phone, and re-masking an email keeps the same shape). Blank
 * stays blank.
 */
export function displayCustomerLabel(stored: string | number | null | undefined): string {
    const value = nonBlank(stored === null || stored === undefined ? null : String(stored));
    if (value === null) return "";
    if (value.includes("@")) return maskRecipient(value);
    if (/^\+?\d{7,}$/.test(value)) return maskPhone(value);
    return value;
}

/**
 * Resolves {@link customerLabel} for many orders in three queries (orders, their addresses, their
 * customers). Name: billing → shipping → customer profile. Phone: billing → shipping → customer.
 * Email: the order's billing email → the billing address email. Orders that no longer exist are
 * absent from the map.
 */
export async function orderCustomerLabels(orderIds: readonly number[]): Promise<Map<number, string>> {
    const labels = new Map<number, string>();
    const ids = [...new Set(orderIds)];
    if (ids.length === 0) return labels;

    // oxlint-disable-next-line raayti/orders-listed-scope -- labels orders the caller already picked by id
    const orders = await Order.query().whereIn("id", ids).select("id", "billing_email", "customer_id");
    if (orders.length === 0) return labels;
    const addresses = await OrderAddress.query().whereIn(
        "order_id",
        orders.map((order) => Number(order.id)),
    );
    const customerIds = orders.map((order) => order.customerId).filter((id) => id !== null && id !== undefined);
    const customers =
        customerIds.length === 0
            ? []
            : await Customer.query().whereIn("id", customerIds.map(Number)).select("id", "first_name", "last_name", "phone");
    const customerById = new Map(customers.map((customer) => [Number(customer.id), customer]));

    for (const order of orders) {
        const own = addresses.filter((row) => Number(row.orderId) === Number(order.id));
        const billing = own.find((row) => row.kind === "billing");
        const shipping = own.find((row) => row.kind === "shipping");
        const customer = order.customerId === null ? undefined : customerById.get(Number(order.customerId));
        labels.set(
            Number(order.id),
            customerLabel({
                name:
                    fullName(billing?.firstName, billing?.lastName) ??
                    fullName(shipping?.firstName, shipping?.lastName) ??
                    fullName(customer?.firstName, customer?.lastName),
                phone: nonBlank(billing?.phone) ?? nonBlank(shipping?.phone) ?? nonBlank(customer?.phone),
                email: nonBlank(order.billingEmail) ?? nonBlank(billing?.email),
            }),
        );
    }
    return labels;
}
