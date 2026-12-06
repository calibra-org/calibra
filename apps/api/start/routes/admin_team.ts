import router from "@adonisjs/core/services/router";

import { adminWriteLimiter, invitationCreateLimiter, invitationMemberLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminTeamController = () => import("#controllers/admin/team_controller");
const AdminShopCloseController = () => import("#controllers/admin/shop_close_controller");

/**
 * A shop's team and its owner-only decisions (`docs/multi-workspace.md` §4.2). Every route refuses a
 * console impersonation token (403 `E_IMPERSONATION_SCOPE`): a team change or a close would outlive
 * the 30-minute grant. Admins and owners manage the team; any member may leave; only owners hand the
 * shop over or close it (both also need a fresh `reauth_token`).
 */
router
    .group(() => {
        router.get("/members", [AdminTeamController, "members"]).as("admin.team.members.index");
        router
            .patch("/members/:id", [AdminTeamController, "changeRole"])
            .where("id", router.matchers.number())
            .as("admin.team.members.update")
            .use(adminWriteLimiter);
        router
            .delete("/members/:id", [AdminTeamController, "remove"])
            .where("id", router.matchers.number())
            .as("admin.team.members.destroy")
            .use(adminWriteLimiter);
        router.get("/invitations", [AdminTeamController, "invitations"]).as("admin.team.invitations.index");
        router
            .post("/invitations", [AdminTeamController, "invite"])
            .as("admin.team.invitations.store")
            .use([adminWriteLimiter, invitationCreateLimiter, invitationMemberLimiter]);
        router
            .post("/invitations/:id/resend", [AdminTeamController, "resend"])
            .where("id", router.matchers.number())
            .as("admin.team.invitations.resend")
            .use([adminWriteLimiter, invitationCreateLimiter, invitationMemberLimiter]);
        router
            .delete("/invitations/:id", [AdminTeamController, "revokeInvitation"])
            .where("id", router.matchers.number())
            .as("admin.team.invitations.destroy")
            .use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin/team")
    .use(staffGate({ can: "team.manage", impersonation: "refuse" }));

router
    .post("/api/v1/admin/team/leave", [AdminTeamController, "leave"])
    .as("admin.team.leave")
    .use([...staffGate({ min: "staff", impersonation: "refuse" }), adminWriteLimiter]);

router
    .post("/api/v1/admin/team/transfer-ownership", [AdminTeamController, "transferOwnership"])
    .as("admin.team.transfer")
    .use([...staffGate({ can: "ownership.transfer", impersonation: "refuse" }), adminWriteLimiter]);

router
    .post("/api/v1/admin/shop/close", [AdminShopCloseController, "store"])
    .as("admin.shop.close")
    .use([...staffGate({ can: "shop.close", impersonation: "refuse" }), adminWriteLimiter]);
