import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import Customer from "#models/customer";
import User from "#models/user";

/** The name / email an order carries for the person who placed it. */
export interface OrderContact {
    firstName: string | null | undefined;
    lastName: string | null | undefined;
    email: string | null | undefined;
}

export interface BackfillResult {
    /** Fields actually written, e.g. `["first_name", "last_name"]`. Empty when nothing changed. */
    filled: string[];
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(value: string | null | undefined, max: number): string {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Fill a customer's missing profile from the contact details of one of their orders. A shopper who
 * signs in with an SMS code gets a customer row with only a phone; the name they type at checkout
 * is the first time the shop learns who they are.
 *
 * Only empty fields are written, never an existing value: the first and last name are each filled
 * when blank, and the linked user's email only when the user has none and no other login in the
 * shop already uses that address (the per-shop unique index would reject it). Idempotent: a second
 * call with the same input changes nothing.
 */
export async function backfillCustomerProfile(
    customerId: bigint | number,
    contact: OrderContact,
    trx?: TransactionClientContract,
): Promise<BackfillResult> {
    const filled: string[] = [];
    const options = trx ? { client: trx } : undefined;
    const customer = await Customer.find(customerId, options);
    if (!customer) return { filled };

    const firstName = clean(contact.firstName, 80);
    const lastName = clean(contact.lastName, 80);
    if (clean(customer.firstName, 80).length === 0 && firstName.length > 0) {
        customer.firstName = firstName;
        filled.push("first_name");
    }
    if (clean(customer.lastName, 80).length === 0 && lastName.length > 0) {
        customer.lastName = lastName;
        filled.push("last_name");
    }
    if (filled.length > 0) await customer.save();

    const email = clean(contact.email, 254).toLowerCase();
    if (customer.userId !== null && EMAIL_SHAPE.test(email)) {
        const user = await User.find(customer.userId, options);
        if (user && clean(user.email as string | null, 254).length === 0) {
            const taken = await User.query(options).where("email", email).whereNot("id", Number(user.id)).first();
            if (!taken) {
                user.email = email;
                await user.save();
                filled.push("email");
            }
        }
    }

    return { filled };
}
