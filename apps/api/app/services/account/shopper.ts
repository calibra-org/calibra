import type { HttpContext } from "@adonisjs/core/http";

import { AccountRuleException } from "#exceptions/domain_exceptions";
import type Customer from "#models/customer";
import type User from "#models/user";

/**
 * The signed-in shopper and their commerce customer row. Every account endpoint scopes its reads
 * and writes by this customer id — the scope is a server-side invariant, never a query parameter.
 */
export async function requireShopper(ctx: HttpContext): Promise<{ user: User; customer: Customer }> {
    const user = ctx.auth.getUserOrFail();
    await user.load("customer");
    const customer = user.customer;
    if (!customer) {
        throw new AccountRuleException("E_CUSTOMER_MISSING", "Customer profile missing", 404);
    }
    return { user, customer };
}

/** A route id param as a positive integer, or a 404 with the given resource code. */
export function numericParam(value: unknown, message = "Not found"): number {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) {
        throw new AccountRuleException("E_NOT_FOUND", message, 404);
    }
    return id;
}
