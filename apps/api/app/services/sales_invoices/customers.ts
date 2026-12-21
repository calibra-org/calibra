import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import Customer from "#models/customer";
import { CacheInvalidation } from "#services/cache_invalidation";
import { normalizeIranianMobile, toE164 } from "#services/messaging/phone";
import { ORDER_LISTED_SQL } from "#services/orders/listed_orders";
import { currentTenantId, currentTrx } from "#services/tenant_context";

/** Customer names are `varchar(80)`. */
export const CUSTOMER_NAME_MAX = 80;

/** `acquisition_channel` of a customer a sales invoice created. */
export const SALES_INVOICE_ACQUISITION_CHANNEL = "sales_invoice";

/** Orders that count toward the match chip («۸ سفارش»): placed ones, never drafts or abandoned attempts. */
const COUNTED_ORDER_STATUSES = ["pending", "on_hold", "processing", "completed", "refunded"] as const;

/**
 * A buyer phone as customers store it: `+98912…` for any Iranian mobile typed with Persian digits,
 * `0`, `+98`, `0098` or spaces; `null` for anything else (a landline, a foreign number, garbage).
 * Matching on the typed `09…` form would miss every stored customer and create duplicates (§5.1).
 */
export function customerPhone(input: string | null | undefined): string | null {
    const mobile = normalizeIranianMobile(input);
    return mobile === null ? null : toE164(mobile);
}

/**
 * Serialises every find-or-create of a customer by one phone in this shop, for the rest of the
 * transaction: a sales invoice resolving its buyer and a shopper signing in with OTP (which adopts
 * the same guest) take the same key, so two concurrent saves or a save and a sign-in never make two
 * customers for one number.
 */
export async function lockCustomerPhone(e164: string, trx: TransactionClientContract = currentTrx()): Promise<void> {
    await trx.rawQuery("SELECT pg_advisory_xact_lock(hashtext(?))", [`sales-invoice-customer:${currentTenantId()}:${e164}`]);
}

/**
 * The live customer a phone belongs to (§5.1): the one linked to a shopper account first, else the
 * oldest guest. Soft-deleted customers never match.
 */
export async function customerForPhone(e164: string, trx: TransactionClientContract = currentTrx()): Promise<Customer | null> {
    return Customer.query({ client: trx })
        .where("phone", e164)
        .whereNull("deleted_at")
        .orderByRaw("(user_id IS NULL) ASC")
        .orderBy("id", "asc")
        .first();
}

/** The oldest live guest customer (no shopper account) with this phone, locked for the adoption. */
export async function guestCustomerForPhone(
    e164: string,
    trx: TransactionClientContract = currentTrx(),
): Promise<Customer | null> {
    return Customer.query({ client: trx })
        .where("phone", e164)
        .whereNull("deleted_at")
        .whereNull("user_id")
        .orderBy("id", "asc")
        .forUpdate()
        .first();
}

/** Trimmed, capped at the column width; blank is `null`. */
function name(value: string | null | undefined): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : [...trimmed].slice(0, CUSTOMER_NAME_MAX).join("");
}

/** What {@link resolveSalesInvoiceCustomer} needs to know about the document and its buyer. */
export interface CustomerResolutionInput {
    /** The buyer phone, already in E.164. */
    phone: string;
    firstName: string | null;
    lastName: string | null;
    /** The customer the document points at now, and whether the document created it. */
    currentCustomerId: number | null;
    createdHere: boolean;
    /** The document has been sent: a customer it created follows the fill-empty rule from then on. */
    sent: boolean;
}

export interface CustomerResolution {
    customer: Customer;
    /** The document created this customer (now or on an earlier save). */
    createdHere: boolean;
}

/**
 * Finds or creates the buyer's customer (`docs/invoices.md` §5.1), on an explicit save or a send,
 * never for an AI grant. Under the phone's advisory lock: the shopper-linked customer with the phone,
 * else the oldest guest, else a new guest (`acquisition_channel = sales_invoice`). Names fill empty
 * fields only, except on a customer this document created and has not sent yet, which takes each
 * save's names (a name corrected mid-call does not leave the first spelling behind).
 */
export async function resolveSalesInvoiceCustomer(input: CustomerResolutionInput): Promise<CustomerResolution> {
    const trx = currentTrx();
    await lockCustomerPhone(input.phone, trx);
    const first = name(input.firstName);
    const last = name(input.lastName);
    const existing = await customerForPhone(input.phone, trx);
    if (!existing) {
        const customer = await Customer.create(
            {
                userId: null,
                firstName: first ?? "",
                lastName: last ?? "",
                phone: input.phone,
                countryDefault: "IR",
                isPayingCustomer: false,
                status: "active",
                acquisitionChannel: SALES_INVOICE_ACQUISITION_CHANNEL,
            },
            { client: trx },
        );
        await CacheInvalidation.customerChanged(currentTenantId(), customer.id);
        return { customer, createdHere: true };
    }

    const createdHere = input.createdHere && input.currentCustomerId === Number(existing.id);
    const rename = createdHere && !input.sent;
    let dirty = false;
    if (first !== null && (rename || existing.firstName.trim() === "") && existing.firstName !== first) {
        existing.firstName = first;
        dirty = true;
    }
    if (last !== null && (rename || existing.lastName.trim() === "") && existing.lastName !== last) {
        existing.lastName = last;
        dirty = true;
    }
    if (dirty) {
        existing.useTransaction(trx);
        await existing.save();
        await CacheInvalidation.customerChanged(currentTenantId(), existing.id);
    }
    return { customer: existing, createdHere };
}

/** `GET …/customer-match`: the customer a phone would resolve to, with the editor chip's numbers. */
export interface CustomerMatch {
    id: number;
    name: string;
    orders_count: number;
    last_order_at: string | null;
}

/**
 * The customer a typed phone matches (read only: nothing is created or locked), with how many
 * orders they placed and when last. Unpaid sales-invoice orders do not count (`ORDER_LISTED_SQL`).
 */
export async function customerMatch(e164: string): Promise<CustomerMatch | null> {
    const customer = await customerForPhone(e164);
    if (!customer) return null;
    const row = (await currentTrx()
        .from("orders")
        .where("orders.customer_id", Number(customer.id))
        .whereIn("orders.status", [...COUNTED_ORDER_STATUSES])
        .whereNull("orders.deleted_at")
        .whereRaw(ORDER_LISTED_SQL)
        .select(currentTrx().raw("count(*) as orders_count"), currentTrx().raw("max(orders.created_at) as last_order_at"))
        .first()) as { orders_count: string | number; last_order_at: Date | string | null } | undefined;
    const lastOrderAt = row?.last_order_at ?? null;
    return {
        id: Number(customer.id),
        name: `${customer.firstName} ${customer.lastName}`.trim(),
        orders_count: Number(row?.orders_count ?? 0),
        last_order_at: lastOrderAt === null ? null : new Date(lastOrderAt).toISOString(),
    };
}
