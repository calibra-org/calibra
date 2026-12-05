import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { maybeTenantContext } from "#services/tenant_context";

/**
 * Guards routes that only make sense inside one shop (the owner/customer OTP and the signup
 * handoff exchange). `tenant_context_middleware` lets a request with no resolvable shop through
 * so global routes keep working; without this guard such a request reached a handler that reads
 * the tenant and failed with a 500. It now answers the same 404 an unknown shop reference gets.
 */
export default class RequireTenantMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        if (!maybeTenantContext()) {
            return ctx.response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
        }
        return next();
    }
}
