import { errors } from "@adonisjs/auth";
import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { can, CAPABILITY_MIN_ROLE, type Capability } from "#authz/capabilities";
import { isMcpNever } from "#authz/mcp_policy";
import { atLeast, type MemberRole } from "#authz/roles";
import { AiErrors } from "#exceptions/ai_error";
import { StaffRuleException } from "#exceptions/domain_exceptions";
import { enforceMcpPolicy } from "#middleware/mcp_policy_middleware";
import { impersonationOf } from "#services/auth/impersonation";

/**
 * Options of the `member` route gate. Give exactly one of `can` (a capability of the matrix in
 * `#authz/capabilities`, preferred: the route's minimum then follows the matrix) or `min` (a role,
 * for routes no capability names, such as `GET /admin/membership`).
 */
export interface MemberGateOptions {
    can?: Capability;
    min?: MemberRole;
    /**
     * The capability a write (any method but `GET` / `HEAD`) needs instead of `can`, for groups whose
     * reads are open wider than their writes (`settings.view` reads, `settings.manage` writes).
     */
    write?: Capability;
    /**
     * `refuse` answers 403 `E_IMPERSONATION_SCOPE` to a console impersonation token (routes that could
     * outlive the 30-minute grant or act as the person: team changes, closing the shop).
     */
    impersonation?: "allow" | "refuse";
    /**
     * MCP reachability (`docs/mcp.md` §4.9.3): `only` answers 404 `E_ROUTE_NOT_FOUND` to anything but a
     * grant request (the `/admin/mcp/*` routes); `refuse` answers 403 `E_MCP_ROUTE_FORBIDDEN` to a grant
     * request (belt and braces on top of the allowlist).
     */
    mcp?: "only" | "refuse";
}

/** Whether an HTTP method only reads. */
export function isReadMethod(method: string): boolean {
    const verb = method.toUpperCase();
    return verb === "GET" || verb === "HEAD";
}

/** The minimum role a gate's options require for a request with `method`. */
export function requiredRole(options: MemberGateOptions, method = "GET"): MemberRole {
    if (options.can && options.min) throw new Error("member(): pass `can` or `min`, not both");
    if (options.write && !isReadMethod(method)) return CAPABILITY_MIN_ROLE[options.write];
    if (options.can) return CAPABILITY_MIN_ROLE[options.can];
    if (options.min) return options.min;
    throw new Error("member(): a route gate needs `can` or `min`");
}

/** The 403 `E_ROLE_REQUIRED` a member below `min` gets, with `required` (§2.3). */
export function roleRequired(ctx: HttpContext, min: MemberRole): StaffRuleException {
    return new StaffRuleException(
        "E_ROLE_REQUIRED",
        ctx.i18n.t("messages.errors.staff.role_required", { role: min }, "Your role in this shop cannot do this."),
        403,
        { required: min },
    );
}

/**
 * In-handler capability check for a request whose need depends on the body (a customer created
 * with a password needs `customers.impersonate`, §4.2). Throws {@link roleRequired}.
 */
export function requireCapability(ctx: HttpContext, capability: Capability): void {
    const role = ctx.auth.getUserOrFail().role;
    if (!can(role, capability)) throw roleRequired(ctx, CAPABILITY_MIN_ROLE[capability]);
}

/**
 * The role gate of every shop-admin route (`docs/multi-workspace.md` §2.3, §4). Mounted after
 * `auth({ guards: ['staff'] })`, which has already resolved the caller's live membership in this shop
 * (a non-member never gets here: the guard answers the shared 404). Below the route's minimum →
 * 403 `E_ROLE_REQUIRED` with `required`; a 403 is right because the caller is a member and already
 * knows the shop exists. Replaces the old `admin` middleware.
 */
export default class MemberMiddleware {
    async handle(ctx: HttpContext, next: NextFn, options: MemberGateOptions) {
        const method = ctx.request.method();
        if (options.mcp === "only" && !ctx.mcp) throw AiErrors.routeNotFound();
        if (ctx.auth.authenticatedViaGuard !== "staff" || !ctx.auth.user) {
            throw new errors.E_UNAUTHORIZED_ACCESS("Unauthorized access", { guardDriverName: "access_tokens" });
        }
        const check = () => {
            if (ctx.mcp) assertMcpGate(options);
            const min = requiredRole(options, method);
            const user = ctx.auth.user!;
            if (!atLeast(user.role, min)) throw roleRequired(ctx, min);
            if (options.impersonation === "refuse" && impersonationOf(user.currentAccessToken) !== null) {
                throw new StaffRuleException(
                    "E_IMPERSONATION_SCOPE",
                    ctx.i18n.t(
                        "messages.errors.staff.impersonation_scope",
                        {},
                        "This is not available while you are signed in as a shop member from the console.",
                    ),
                    403,
                );
            }
        };
        /**
         * A grant request: the first gate of the chain runs `enforceMcpPolicy` around the rest (its own
         * checks included, so their refusals are logged); every later gate re-checks the never-list.
         */
        if (ctx.mcp && !ctx.mcp.policyEnforced) {
            ctx.mcp.policyEnforced = true;
            return enforceMcpPolicy(ctx, next, check);
        }
        check();
        return next();
    }
}

/**
 * The per-gate MCP checks, run on every `member` invocation of a grant request (routes stack gates):
 * `mcp: "refuse"`, and the capabilities this gate names (`can`, and `write` whatever the method) on
 * the never-list. Both answer 403 `E_MCP_ROUTE_FORBIDDEN`.
 */
export function assertMcpGate(options: MemberGateOptions): void {
    if (options.mcp === "refuse") throw AiErrors.routeForbidden();
    if (isMcpNever(options.can)) throw AiErrors.routeForbidden();
    if (isMcpNever(options.write)) throw AiErrors.routeForbidden();
}
