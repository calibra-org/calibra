import type { TransactionClientContract } from "@adonisjs/lucid/types/database";

import type Customer from "#models/customer";
import type User from "#models/user";
import type { CountryValidationError } from "#services/address_country_validator";
import { toLatinDigits } from "#services/messaging/phone";

/** The recipient of an address the signed-in shopper receives themselves. */
export interface SelfRecipient {
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    /** Name parts the profile lacked and the shopper supplied — written by {@link fillProfileName}. */
    profileFill: { firstName?: string; lastName?: string };
    /** `self_required` errors on `first_name` / `last_name` when no name is known at all. */
    errors: CountryValidationError[];
}

function blank(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const trimmed = toLatinDigits(value).trim();
    return trimmed === "" ? null : trimmed;
}

/**
 * Resolves the recipient of an "I'm the recipient" address (`recipient_is_self`, or a signed-in
 * shopper's address that leaves the recipient out) from the shopper's own profile: the customer's
 * first / last name and the account phone (the customer's, else the user's; a supplied phone only
 * when the account has none).
 *
 * A profile without a name yet (typical after an OTP sign-up) takes the `supplied` name instead —
 * the storefront asks for it once — and reports it in `profileFill` so the caller can store it on
 * the customer ({@link fillProfileName}) in the same transaction as the address, and the shopper is
 * never asked again. A name the profile already has always wins over a supplied one. With no name on
 * the profile and none supplied, `errors` carries `self_required` field errors for the caller to
 * merge into its validation pass (translated as `messages.errors.addresses.<field>_self_required`).
 */
export function resolveSelfRecipient(
    customer: Customer,
    user: User | null,
    supplied: { firstName?: string | null; lastName?: string | null; phone?: string | null },
): SelfRecipient {
    const profileFirst = blank(customer.firstName);
    const profileLast = blank(customer.lastName);
    const firstName = profileFirst ?? blank(supplied.firstName);
    const lastName = profileLast ?? blank(supplied.lastName);

    const errors: CountryValidationError[] = [];
    if (firstName === null) {
        errors.push({
            field: "first_name",
            rule: "self_required",
            message: "Enter your first name; it is saved to your account",
        });
    }
    if (lastName === null) {
        errors.push({ field: "last_name", rule: "self_required", message: "Enter your last name; it is saved to your account" });
    }

    const profileFill: SelfRecipient["profileFill"] = {};
    if (profileFirst === null && firstName !== null) profileFill.firstName = firstName;
    if (profileLast === null && lastName !== null) profileFill.lastName = lastName;

    return {
        firstName,
        lastName,
        phone: blank(customer.phone) ?? blank(user?.phone ?? null) ?? blank(supplied.phone),
        profileFill,
        errors,
    };
}

/**
 * The address errors with a self-recipient's `self_required` name errors in place of the generic
 * `first_name` / `last_name` ones, so a nameless profile reads "enter your name" — once per field.
 */
export function withSelfErrors(errors: CountryValidationError[], self: SelfRecipient | null): CountryValidationError[] {
    if (!self || self.errors.length === 0) return errors;
    const fields = new Set(self.errors.map((error) => error.field));
    return [...self.errors, ...errors.filter((error) => !fields.has(error.field))];
}

/** Writes a self-recipient's captured name onto the customer profile — empty fields only. */
export async function fillProfileName(
    customer: Customer,
    fill: SelfRecipient["profileFill"],
    trx?: TransactionClientContract,
): Promise<void> {
    if (fill.firstName === undefined && fill.lastName === undefined) return;
    if (trx) customer.useTransaction(trx);
    if (fill.firstName !== undefined && blank(customer.firstName) === null) customer.firstName = fill.firstName;
    if (fill.lastName !== undefined && blank(customer.lastName) === null) customer.lastName = fill.lastName;
    await customer.save();
}
