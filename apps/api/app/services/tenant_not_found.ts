import { Exception } from "@adonisjs/core/exceptions";
import type { HttpContext } from "@adonisjs/core/http";

/**
 * The one body every "this shop is not for you" answer carries (`docs/multi-workspace.md` §2.5).
 * Kept as a frozen literal, never an i18n message: a translated message would make an unknown slug
 * and a shop the caller is not a member of answer differently.
 */
export const TENANT_NOT_FOUND_BODY = Object.freeze({
    errors: [Object.freeze({ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" })],
});

/**
 * Writes the shared 404 for an unknown shop. `tenant_context_middleware` answers an unknown
 * `X-Raayti-Tenant` with it, and the `staff` guard answers a non-member, a removed member and a
 * foreign impersonation pin with it, so the four cases are byte-identical.
 */
export function tenantNotFound(ctx: HttpContext): void {
    ctx.response.status(404).send(TENANT_NOT_FOUND_BODY);
}

/**
 * Thrown where a response cannot be written directly (the `staff` guard runs inside
 * `ctx.auth.authenticateUsing`). Self-handled: the framework calls {@link TenantNotFoundException.handle},
 * which writes exactly {@link tenantNotFound}, so the exception handler never reshapes the body.
 */
export class TenantNotFoundException extends Exception {
    static status = 404;
    static code = "E_TENANT_NOT_FOUND";

    constructor() {
        super("Tenant not found", { status: 404, code: "E_TENANT_NOT_FOUND" });
    }

    async handle(_error: this, ctx: HttpContext) {
        tenantNotFound(ctx);
    }
}
