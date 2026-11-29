import { toPersianDigits } from "@calibra/shared/digits";
import type { Locale } from "@calibra/shared/i18n";

import type { AdminCustomer, AdminOrder } from "#/lib/types";

/**
 * Everything the admin knows about who a customer is, gathered from whichever record is on screen
 * (an order, a customer row). `isGuest` is true only for a guest checkout — an order with no linked
 * customer. A shopper who signed in with an SMS code is a customer even with no name on file.
 */
export interface CustomerIdentity {
    isGuest: boolean;
    firstName?: string | null;
    lastName?: string | null;
    /** The recipient typed on the order (billing, else shipping) — only meaningful for an order. */
    recipientName?: string | null;
    phone?: string | null;
    email?: string | null;
}

/** Which link of the chain produced the label: the UI isolates `phone` / `email` left-to-right. */
export type CustomerDisplaySource = "name" | "recipient" | "phone" | "email" | "guest" | "unnamed";

export interface CustomerDisplay {
    text: string;
    source: CustomerDisplaySource;
    /** True when `text` is a phone or email and must render inside an LTR isolate. */
    ltr: boolean;
}

export interface CustomerDisplayLabels {
    /** «مهمان» / "Guest" — the last resort for a guest checkout with no contact at all. */
    guest: string;
    /** «مشتری بدون نام» / "Unnamed customer" — the last resort for a linked customer. */
    unnamed: string;
}

function clean(value: string | null | undefined): string {
    return typeof value === "string" ? value.trim() : "";
}

/**
 * The one display-name chain every admin surface uses: the customer's own full name → the order's
 * recipient name → the phone (formatted per locale) → the email → «مشتری بدون نام» for a linked
 * customer, or «مهمان» for a guest checkout.
 */
export function resolveCustomerDisplay(
    identity: CustomerIdentity,
    locale: Locale,
    labels: CustomerDisplayLabels,
): CustomerDisplay {
    const fullName = [clean(identity.firstName), clean(identity.lastName)].filter(Boolean).join(" ");
    if (fullName.length > 0) return { text: fullName, source: "name", ltr: false };
    const recipient = clean(identity.recipientName);
    if (recipient.length > 0) return { text: recipient, source: "recipient", ltr: false };
    const phone = clean(identity.phone);
    if (phone.length > 0) return { text: formatPhone(phone, locale), source: "phone", ltr: true };
    const email = clean(identity.email);
    if (email.length > 0) return { text: email, source: "email", ltr: true };
    return identity.isGuest
        ? { text: labels.guest, source: "guest", ltr: false }
        : { text: labels.unnamed, source: "unnamed", ltr: false };
}

/**
 * Iranian mobile numbers (`+989…`, `00989…`, `989…`, `09…`, `9…`) normalise to the national
 * `0912 345 6789` grouping; anything else passes through trimmed. Persian digits under `fa`. The
 * caller renders the result in an LTR isolate so a leading `+` never jumps to the end in RTL.
 */
export function formatPhone(raw: string, locale: Locale): string {
    const trimmed = raw.trim();
    const digits = trimmed.replace(/[\s\-()]/g, "");
    const match = /^(?:\+98|0098|98|0)?(9\d{9})$/.exec(digits);
    const formatted = match ? `0${match[1]!.slice(0, 3)} ${match[1]!.slice(3, 6)} ${match[1]!.slice(6)}` : trimmed;
    return locale === "fa" ? toPersianDigits(formatted) : formatted;
}

/** `tel:` target for a phone as stored (digits and a leading `+` only). */
export function phoneHref(raw: string): string {
    return `tel:${raw.replace(/[^\d+]/g, "")}`;
}

function addressName(address: Pick<AdminOrder["billingAddress"], "firstName" | "lastName">): string {
    return [clean(address.firstName), clean(address.lastName)].filter(Boolean).join(" ");
}

/** The identity of whoever placed `order`, for {@link resolveCustomerDisplay}. */
export function orderCustomerIdentity(order: AdminOrder): CustomerIdentity {
    const recipient = addressName(order.billingAddress) || addressName(order.shippingAddress) || order.customerName;
    return {
        isGuest: order.isGuest,
        firstName: order.customer?.firstName ?? null,
        lastName: order.customer?.lastName ?? null,
        recipientName: recipient,
        phone: order.customer?.phone || order.billingAddress.phone || order.shippingAddress.phone || null,
        email: order.customer?.email || order.billingEmail || null,
    };
}

/** The identity of a customer record, for {@link resolveCustomerDisplay}. Never a guest. */
export function customerRecordIdentity(
    customer: Pick<AdminCustomer, "firstName" | "lastName" | "phone" | "email">,
): CustomerIdentity {
    return {
        isGuest: false,
        firstName: customer.firstName,
        lastName: customer.lastName,
        phone: customer.phone,
        email: customer.email,
    };
}
