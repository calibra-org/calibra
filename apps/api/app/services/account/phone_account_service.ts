import hash from "@adonisjs/core/services/hash";
import db from "@adonisjs/lucid/services/db";
import { shopPathPrefix } from "@raayti/composer/locales";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";

import { OrderStatus } from "#enums/order_status";
import Customer from "#models/customer";
import CustomerAddress from "#models/customer_address";
import Order from "#models/order";
import type OrderAddress from "#models/order_address";
import OrderNote from "#models/order_note";
import Region from "#models/region";
import User from "#models/user";
import { ADDRESS_BOOK_LIMIT, type AddressPointFields, sameAddress } from "#services/account/address_book";
import { recordAudit } from "#services/admin_audit_log_service";
import { CacheInvalidation } from "#services/cache_invalidation";
import { messagingService } from "#services/messaging/messaging_service";
import { normalizeIranianMobile, toLatinDigits, toE164 } from "#services/messaging/phone";
import { shopIdentity, storefrontUrlFor } from "#services/messaging/shop_urls";
import phoneService from "#services/phone_service";
import { customerPhone, guestCustomerForPhone, lockCustomerPhone } from "#services/sales_invoices/customers";
import { currentTenantId, withTenantTransaction } from "#services/tenant_context";

/** Postgres `unique_violation`. */
const UNIQUE_VIOLATION = "23505";

/** Where a verified phone came from — recorded on the audit row of every claim. */
export type PhoneVerificationSource = "checkout" | "otp_login";

/** The profile a guest typed at checkout, used to seed a brand-new account (never to overwrite one). */
export interface GuestProfile {
    firstName: string | null;
    lastName: string | null;
}

function blank(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
}

/**
 * Shopper accounts keyed by a **verified** mobile number. Every function here assumes the caller
 * already proved ownership of `phone` with a one-time code (`otpService.verify`) — nothing in this
 * module may be reached with an unverified number, because each step (find-or-create the account,
 * file an address into it, link past orders to it) hands the phone's history to whoever holds the
 * session. Phones are always the normalised local form (`09xxxxxxxxx`); the `users.phone` column
 * stores that form and is unique per tenant (`users_tenant_phone_unique`).
 */
export const phoneAccountService = {
    /**
     * The tenant's user for `phone`, or a new shopper user for it. New users are written on the
     * committed admin connection (explicit `tenant_id`): the access-token provider runs on its own
     * connection, and its FK to `users(id)` cannot see a user still pending in the request
     * transaction. A concurrent verify of the same new phone loses the unique index race and simply
     * reads the winner's row.
     */
    async findOrCreateUser(phone: string, locale: string): Promise<{ user: User; created: boolean }> {
        const tenantId = Number(currentTenantId());
        const existing = (await User.query().where("phone", phone).where("tenant_id", tenantId).first()) as User | null;
        if (existing) return { user: existing, created: false };

        const now = DateTime.utc().toSQL()!;
        const admin = db.connection("postgres_admin");
        try {
            const inserted = await admin
                .table("users")
                .insert({
                    tenant_id: tenantId,
                    email: null,
                    phone,
                    password_hash: await hash.make(randomUUID()),
                    role: "customer",
                    locale,
                    last_login_at: now,
                    created_at: now,
                    updated_at: now,
                })
                .returning(["id"]);
            const user = (await User.query({ client: admin }).where("id", Number(inserted[0].id)).firstOrFail()) as User;
            return { user, created: true };
        } catch (error) {
            if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error;
            const winner = (await User.query({ client: admin })
                .where("phone", phone)
                .where("tenant_id", tenantId)
                .firstOrFail()) as User;
            return { user: winner, created: false };
        }
    },

    /**
     * The shopper's 1:1 `customers` row, created when missing (also repairs OTP users created before
     * every sign-up got one). Before creating one, a live **guest** customer with the verified phone
     * (oldest first: one a member made for a sales invoice or by hand) is adopted by linking it to
     * the user, so the shopper's account shows what the shop already sold them (`docs/invoices.md`
     * §5.1). A new row takes the guest's typed name; an existing or adopted row only has **blank**
     * name fields filled — a name the shopper already has is never overwritten.
     */
    async ensureCustomer(
        user: User,
        phone: string | null,
        profile: GuestProfile = { firstName: null, lastName: null },
        acquisitionChannel = "otp",
    ): Promise<{ customer: Customer; created: boolean }> {
        const existing = await Customer.query().where("user_id", Number(user.id)).first();
        if (existing) {
            const first = blank(profile.firstName);
            const last = blank(profile.lastName);
            let dirty = false;
            if (first && blank(existing.firstName) === null) {
                existing.firstName = first.slice(0, 80);
                dirty = true;
            }
            if (last && blank(existing.lastName) === null) {
                existing.lastName = last.slice(0, 80);
                dirty = true;
            }
            if (dirty) await existing.save();
            return { customer: existing, created: false };
        }
        const adopted = await adoptGuestCustomer(user, phone, profile);
        if (adopted) return { customer: adopted, created: false };
        const customer = await Customer.create({
            userId: user.id,
            firstName: (blank(profile.firstName) ?? "").slice(0, 80),
            lastName: (blank(profile.lastName) ?? "").slice(0, 80),
            phone: storedPhone(phone),
            countryDefault: "IR",
            isPayingCustomer: false,
            status: "active",
            acquisitionChannel,
        });
        return { customer, created: true };
    },

    /**
     * File the address a guest typed at checkout into the shopper's book: skipped when an identical
     * delivery point is already there (the book's own duplicate rule) or the book is full. It becomes
     * the default only when the shopper has no default yet, so an existing account's choice stands.
     * The order address has no `city_id`; it is recovered from the city's name under the province so
     * the book's city picker shows it selected.
     */
    async fileAddress(customer: Customer, source: OrderAddress | null): Promise<CustomerAddress | null> {
        if (!source || !blank(source.addressLine1) || !blank(source.city)) return null;
        const customerId = Number(customer.id);
        const regionId = source.regionId === null ? null : Number(source.regionId);
        const mobile = normalizeIranianMobile(source.phone);
        const fields: AddressPointFields = {
            firstName: source.firstName,
            lastName: source.lastName,
            addressLine1: source.addressLine1,
            addressLine2: source.addressLine2,
            city: source.city,
            regionId,
            postcode: source.postcode,
            plaque: source.plaque,
            unit: source.unit,
            country: source.country,
            phone: mobile ? toE164(mobile) : source.phone,
        };
        return withTenantTransaction(async (trx) => {
            /** Serialize with the address book's own writes so the duplicate + limit checks hold. */
            await trx.from("customers").where("id", customerId).forUpdate().first();
            const siblings = await CustomerAddress.query({ client: trx }).where("customer_id", customerId);
            const shipping = siblings.filter((row) => row.kind === "shipping");
            if (shipping.some((row) => sameAddress(row, fields))) return null;
            if (siblings.length >= ADDRESS_BOOK_LIMIT) return null;
            const cityId = regionId === null ? null : await cityIdFor(regionId, source.city);
            return CustomerAddress.create(
                {
                    customerId,
                    kind: "shipping",
                    ...fields,
                    company: source.company,
                    regionText: source.regionText,
                    cityId,
                    isDefault: !shipping.some((row) => row.isDefault),
                },
                { client: trx },
            );
        });
    },

    /**
     * Link this shop's earlier **guest** orders (no `customer_id`) whose billing phone is the
     * verified `phone` to the customer. The billing phone must equal the verified number exactly
     * once both are normalised (`+98…`, Persian digits and spacing all reduce to `09…`); the SQL
     * pre-filter only narrows candidates. Drafts are never claimed. Runs in one transaction with the
     * candidates locked, and the `customer_id IS NULL` guard on the update makes it idempotent: a
     * second verification claims nothing. Each claimed order gets an internal note and the claim one
     * audit row. Returns the claimed order ids.
     */
    async claimGuestOrders(
        customer: Customer,
        phone: string,
        source: PhoneVerificationSource,
        actorUserId: bigint | number | null,
    ): Promise<number[]> {
        const verified = normalizeIranianMobile(phone);
        if (!verified) return [];
        const tenantId = Number(currentTenantId());
        const tail = verified.slice(1);
        const claimed = await withTenantTransaction(async (trx) => {
            // oxlint-disable-next-line raayti/orders-listed-scope -- claims orders without a customer; a document order always has one
            const candidates = await Order.query({ client: trx })
                .where("tenant_id", tenantId)
                .whereNull("customer_id")
                .whereNot("status", OrderStatus.Draft)
                .whereHas("billingAddress", (query) => {
                    query.whereRaw("regexp_replace(phone, '[^0-9]', '', 'g') LIKE ?", [`%${tail}`]);
                })
                .preload("billingAddress")
                .forUpdate();
            const ids = candidates
                .filter((order) => normalizeIranianMobile(toLatinDigits(order.billingAddress?.phone ?? "")) === verified)
                .map((order) => Number(order.id));
            if (ids.length === 0) return [];
            const updated = await trx
                // oxlint-disable-next-line raayti/orders-listed-scope -- claims orders without a customer; a document order always has one
                .from("orders")
                .whereIn("id", ids)
                .where("tenant_id", tenantId)
                .whereNull("customer_id")
                .update({ customer_id: Number(customer.id), updated_at: DateTime.utc().toSQL() })
                .returning("id");
            const linked = (updated as Array<{ id: number | string }>).map((row) => Number(row.id));
            for (const orderId of linked) {
                await OrderNote.create(
                    {
                        orderId,
                        authorUserId: null,
                        visibility: "internal",
                        body: `Linked to customer #${String(customer.id)} after the shopper verified the order's phone number (${source}).`,
                        attributes: { kind: "guest_order_claimed", customer_id: Number(customer.id), source },
                    },
                    { client: trx },
                );
            }
            if (linked.length > 0) {
                await recordAudit({
                    actorUserId: actorUserId === null ? null : Number(actorUserId),
                    action: "customer.guest_orders_claimed",
                    entityKind: "customer",
                    entityId: customer.id,
                    payload: { order_ids: linked, source },
                    trx,
                });
            }
            return linked;
        });
        if (claimed.length > 0) await CacheInvalidation.customerChanged(tenantId, customer.id);
        return claimed;
    },

    /**
     * Welcome a shopper whose account was just created at checkout: SMS to the verified phone and,
     * when one was typed, email — through the messaging engine, so the shop's toggles, quiet hours
     * and templates apply. Keyed per user, so a replay never welcomes twice.
     */
    async sendWelcome(user: User, phone: string, email: string | null, firstName: string | null): Promise<void> {
        const shop = await shopIdentity(user.tenantId);
        const origin = await storefrontUrlFor(shop);
        const localePrefix = shopPathPrefix(user.locale);
        await messagingService.enqueue({
            type: "account_welcome",
            to: { phone, email, locale: user.locale },
            params: { first_name: blank(firstName) ?? "", account_url: `${origin}${localePrefix}/account` },
            idempotencyKey: `account_welcome:${String(user.id)}`,
            entity: { kind: "user", id: user.id },
        });
    },
};

/**
 * Links the oldest live guest customer with the verified `phone` to `user` (no customer has that
 * user yet), under the same per-phone lock a sales invoice takes to find or create the customer, and
 * fills its blank names from `profile`. `null` when there is no such guest (or no mobile phone).
 */
async function adoptGuestCustomer(user: User, phone: string | null, profile: GuestProfile): Promise<Customer | null> {
    const e164 = customerPhone(phone);
    if (e164 === null) return null;
    const guest = await withTenantTransaction(async (trx) => {
        await lockCustomerPhone(e164, trx);
        const found = await guestCustomerForPhone(e164, trx);
        if (!found) return null;
        found.useTransaction(trx);
        found.userId = user.id;
        const first = blank(profile.firstName);
        const last = blank(profile.lastName);
        if (first && blank(found.firstName) === null) found.firstName = first.slice(0, 80);
        if (last && blank(found.lastName) === null) found.lastName = last.slice(0, 80);
        await found.save();
        await recordAudit({
            actorUserId: Number(user.id),
            action: "customer.guest_adopted",
            entityKind: "customer",
            entityId: found.id,
            payload: { user_id: Number(user.id) },
            trx,
        });
        return found;
    });
    if (guest) await CacheInvalidation.customerChanged(currentTenantId(), guest.id);
    return guest;
}

/** A customer's stored phone: E.164 like every other customer row (`+98912…`), or `null`. */
function storedPhone(phone: string | null): string | null {
    if (!phone) return null;
    const mobile = normalizeIranianMobile(phone);
    if (mobile) return toE164(mobile);
    try {
        return phoneService.normalize(phone, "IR");
    } catch {
        return null;
    }
}

/** The city (a child region of the province) whose name — in any locale — is `name`, else `null`. */
async function cityIdFor(regionId: number, name: string): Promise<number | null> {
    const city = await Region.query()
        .where("parent_id", regionId)
        .whereHas("translations", (query) => {
            query.where("name", name.trim());
        })
        .first();
    return city ? Number(city.id) : null;
}
