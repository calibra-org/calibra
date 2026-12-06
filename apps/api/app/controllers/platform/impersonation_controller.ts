import type { HttpContext } from "@adonisjs/core/http";
import db from "@adonisjs/lucid/services/db";
import { DateTime } from "luxon";

import { MEMBER_ROLES } from "#authz/roles";
import User from "#models/user";
import { ShopMembers } from "#services/members/shop_members";
import { adminUrlFor } from "#services/platform/admin_url";
import { PlatformAudit } from "#services/platform/platform_audit";
import { impersonateValidator } from "#validators/platform/tenant_validator";

/**
 * Platform → shop-owner impersonation ("log in as"). Guarded by the `platform` guard. Mints a
 * short-lived token for one of the shop's members (default: its primary owner) carrying an `impersonated_by:<platformUserId>`
 * ability so `/auth/me` can render a persistent banner, and records an audit row. Platform routes
 * are global, so the target user is looked up on the admin connection (no tenant RLS context here).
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

        const token = await User.accessTokens.create(target, [`impersonated_by:${operator.id}`], { expiresIn: "30 mins" });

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
                admin_url: adminUrlFor(String(tenant.slug)),
            },
        };
    }
}
