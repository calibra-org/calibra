import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import Account from "#models/account";
import User from "#models/user";
import { impersonationAbilities } from "#services/auth/impersonation";
import { ShopMembers } from "#services/members/shop_members";
import { adminOrigin, adminShopUrl } from "#services/platform/admin_url";
import { PlatformAudit } from "#services/platform/platform_audit";
import { impersonateValidator } from "#validators/platform/tenant_validator";

/**
 * Platform → shop-member impersonation ("log in as", `docs/multi-workspace.md` §2.3). Guarded by
 * `platformAuth`. Mints a 30-minute **account** token (`act_`) for the account behind one of the
 * shop's members (default: its primary owner), pinned to this shop by the abilities
 * `impersonated_by:<operatorId>` + `tenant:<id>`: the staff guard accepts it on this shop only (any
 * other shop answers the shared 404), the account routes refuse it except `GET /staff/me`, logout and
 * impersonation stop. Records an audit row and a `tenant_impersonation_events` row. Platform routes
 * are global, so the target is looked up on the admin connection.
 */
export default class ImpersonationController {
    async start(ctx: HttpContext) {
        const operator = ctx.platformUser;
        if (!operator) {
            return ctx.response.status(401).send({ errors: [{ message: "Unauthorized", code: "E_UNAUTHORIZED" }] });
        }
        const tenantId = ctx.params.id;

        const tenant = await db.connection("postgres_admin").from("tenants").where("id", tenantId).first();
        if (!tenant) {
            return ctx.response.status(404).send({ errors: [{ message: "Tenant not found", code: "E_TENANT_NOT_FOUND" }] });
        }

        const targetId = ctx.request.input("target_user_id");
        const { reason } = await ctx.request.validateUsing(impersonateValidator);

        const query = User.query({ client: db.connection("postgres_admin") })
            .where("tenant_id", tenantId)
            .whereIn("role", [...MEMBER_ROLES])
            .whereNull("deleted_at");
        if (targetId) {
            query.where("id", targetId);
        } else {
            const owner = await ShopMembers.primaryOwner(tenantId, db.connection("postgres_admin"));
            query.where("id", owner?.userId ?? 0);
        }
        const target = (await query.first()) as User | null;
        if (!target) {
            return ctx.response.status(404).send({ errors: [{ message: "No shop admin to impersonate", code: "E_NO_TARGET" }] });
        }

        const account = target.accountId === null ? null : await Account.find(target.accountId);
        if (!account || account.deactivatedAt) {
            return ctx.response.status(404).send({ errors: [{ message: "No shop admin to impersonate", code: "E_NO_TARGET" }] });
        }
        const token = await Account.accessTokens.create(account, impersonationAbilities(operator.id, tenantId), {
            expiresIn: "30 mins",
        });

        await db
            .connection("postgres_admin")
            .table("tenant_impersonation_events")
            .insert({
                platform_user_id: Number(operator.id),
                tenant_id: Number(tenantId),
                target_user_id: Number(target.id),
                reason,
                ip_address: ctx.request.ip(),
                started_at: DateTime.utc().toSQL()!,
            });

        await PlatformAudit.record(ctx, {
            action: "tenant.impersonate",
            entityKind: "tenant",
            entityId: Number(tenantId),
            tenantId: Number(tenantId),
            payload: { target_user_id: Number(target.id), reason },
        });

        return {
            data: {
                token: {
                    type: "bearer",
                    value: token.value!.release(),
                    expires_at: token.expiresAt?.toISOString() ?? null,
                },
                admin_url: adminShopUrl(String(tenant.slug)),
                impersonate_url: `${adminOrigin()}/api/impersonate`,
            },
        };
    }
}
