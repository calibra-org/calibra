import { BaseTransformer } from "@adonisjs/core/transformers";

import type Customer from "#models/customer";
import type User from "#models/user";

export interface ShopperProfileSource {
    user: User;
    customer: Customer;
    nationalId: string | null;
    newsletter: boolean;
    pendingEmail: string | null;
}

/**
 * The account-area personal info card. `phone` is the sign-in identity (read-only here); `email`
 * is only ever a verified address — a requested change waits in `pending_email` until its link is
 * opened.
 */
export default class ShopperProfileTransformer extends BaseTransformer<ShopperProfileSource> {
    toObject() {
        const { user, customer, nationalId, newsletter, pendingEmail } = this.resource;
        const email = typeof user.email === "string" && user.email.length > 0 ? user.email : null;
        return {
            first_name: customer.firstName ?? "",
            last_name: customer.lastName ?? "",
            phone: user.phone ?? customer.phone ?? null,
            email,
            email_verified: email !== null && user.emailVerifiedAt !== null && user.emailVerifiedAt !== undefined,
            pending_email: pendingEmail,
            national_id: nationalId,
            birth_date: customer.birthDate?.toISODate() ?? null,
            gender: (customer.gender as "male" | "female" | null) ?? null,
            newsletter,
            member_since: customer.createdAt?.toISO() ?? null,
        };
    }
}
