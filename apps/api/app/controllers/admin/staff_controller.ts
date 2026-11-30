import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { manageStaff } from "#abilities/main";
import { ComposerRuleException } from "#exceptions/domain_exceptions";
import User from "#models/user";
import UserPermission from "#models/user_permission";
import { recordAudit } from "#services/admin_audit_log_service";
import { revokeUserSessions } from "#services/composer/session_service";
import { PERMISSIONS, type Permission, permissionsOf } from "#services/permissions";
import { currentTenantId } from "#services/tenant_context";
import { toStaffMember } from "#transformers/composer_transformer";

const updateValidator = vine.compile(
    vine.object({ permissions: vine.array(vine.enum(PERMISSIONS)).maxLength(PERMISSIONS.length) }),
);

/**
 * The shop's staff (admins) and their permissions. Everyone with admin access sees the list; only
 * the shop owner changes grants, and the owner's own permissions are fixed (all of them). Revoking
 * `design_storefront` ends that person's editor sessions immediately.
 */
export default class AdminStaffController {
    /** `GET /api/v1/admin/staff` — the shop's admins, owner first. */
    async index() {
        const users = await User.query()
            .where("role", "admin")
            .whereNull("deleted_at")
            .where("tenant_id", String(currentTenantId()))
            .orderBy("is_shop_owner", "desc")
            .orderBy("id", "asc");
        const rows = await Promise.all(users.map(async (user) => toStaffMember(user, await permissionsOf(user))));
        return { data: rows };
    }

    /** `PUT /api/v1/admin/staff/:id/permissions` — the full set of grants; same set → no-op, no audit. */
    async updatePermissions(ctx: HttpContext) {
        await ctx.bouncer.authorize(manageStaff);
        const { permissions } = await ctx.request.validateUsing(updateValidator);
        const id = Number(ctx.params.id);
        const target = Number.isSafeInteger(id)
            ? await User.query()
                  .where("id", id)
                  .where("role", "admin")
                  .whereNull("deleted_at")
                  .where("tenant_id", String(currentTenantId()))
                  .first()
            : null;
        if (!target) {
            throw new ComposerRuleException(
                "E_NOT_FOUND",
                ctx.i18n.t("messages.errors.composer.staff_not_found", {}, "Staff member not found."),
                404,
            );
        }
        if (target.isShopOwner) {
            throw new ComposerRuleException(
                "E_OWNER_IMMUTABLE",
                ctx.i18n.t("messages.errors.composer.owner_immutable", {}, "The shop owner always has every permission."),
                422,
            );
        }
        const wanted = new Set<Permission>(permissions);
        const before = new Set(await permissionsOf(target));
        const added = [...wanted].filter((p) => !before.has(p));
        const removed = [...before].filter((p) => !wanted.has(p));
        if (added.length > 0 || removed.length > 0) {
            const actor = ctx.auth.getUserOrFail();
            for (const permission of added) {
                await UserPermission.create({ userId: Number(target.id), permission, grantedBy: Number(actor.id) });
            }
            if (removed.length > 0) {
                await UserPermission.query()
                    .where("user_id", String(target.id))
                    .where("tenant_id", String(currentTenantId()))
                    .whereIn("permission", removed)
                    .delete();
            }
            if (removed.includes("design_storefront")) {
                await revokeUserSessions(currentTenantId(), target.id, "permission");
            }
            await recordAudit({
                ctx,
                actorUserId: Number(actor.id),
                action: "staff.permissions.update",
                entityKind: "user",
                entityId: target.id,
                payload: { added, removed },
            });
        }
        return { data: toStaffMember(target, await permissionsOf(target)) };
    }
}
