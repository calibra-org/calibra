import router from "@adonisjs/core/services/router";

import { adminWriteLimiter, supportMessageLimiter, supportTicketCreateLimiter, supportUploadLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminSupportTicketsController = () => import("#controllers/admin/support_tickets_controller");
const AdminSupportController = () => import("#controllers/admin/support_controller");

/** A ticket, attachment or incident id in a path. */
const ID = /^[1-9]\d{0,17}$/;

/**
 * Raayti Support, the shop side (`docs/support.md` §5): every member opens and follows tickets
 * (`support.use`, staff and up); which tickets each member sees is decided per row (owner / admin
 * all, staff own + CC'd + shared, `#services/support/ticket_access`). Writes refuse a console
 * impersonation token in the handler (`E_SUPPORT_IMPERSONATED`), and none of these routes is
 * reachable over MCP yet (list / show / create / reply are planned tools, the rest dashboard-only,
 * `#authz/mcp_policy`). The literal routes come before `/tickets/:id`.
 */
router
    .group(() => {
        router.get("/support/meta", [AdminSupportController, "meta"]).as("admin.support.meta");
        router.get("/support/suggest", [AdminSupportController, "suggest"]).as("admin.support.suggest");
        router.get("/support/preferences", [AdminSupportController, "preferences"]).as("admin.support.preferences");
        router
            .patch("/support/preferences", [AdminSupportController, "updatePreferences"])
            .as("admin.support.preferences_update")
            .use(adminWriteLimiter);
        router
            .post("/support/deflections", [AdminSupportController, "deflect"])
            .as("admin.support.deflect")
            .use(adminWriteLimiter);
        router
            .post("/support/incidents/:id/subscribe", [AdminSupportController, "incidentSubscribe"])
            .as("admin.support.incident_subscribe")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .delete("/support/incidents/:id/subscribe", [AdminSupportController, "incidentUnsubscribe"])
            .as("admin.support.incident_unsubscribe")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/support/attachments", [AdminSupportController, "upload"])
            .as("admin.support.upload")
            .use([adminWriteLimiter, supportUploadLimiter]);
        router
            .get("/support/attachments/:attId", [AdminSupportController, "download"])
            .as("admin.support.download")
            .where("attId", ID);

        router.get("/support/tickets", [AdminSupportTicketsController, "index"]).as("admin.support.index");
        router.get("/support/tickets/counts", [AdminSupportTicketsController, "counts"]).as("admin.support.counts");
        router
            .post("/support/tickets", [AdminSupportTicketsController, "store"])
            .as("admin.support.store")
            .use([adminWriteLimiter, supportTicketCreateLimiter]);
        router.get("/support/tickets/:id", [AdminSupportTicketsController, "show"]).as("admin.support.show").where("id", ID);
        router
            .patch("/support/tickets/:id", [AdminSupportTicketsController, "update"])
            .as("admin.support.update")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/support/tickets/:id/messages", [AdminSupportTicketsController, "reply"])
            .as("admin.support.reply")
            .where("id", ID)
            .use([adminWriteLimiter, supportMessageLimiter]);
        router
            .post("/support/tickets/:id/solve", [AdminSupportTicketsController, "solve"])
            .as("admin.support.solve")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/support/tickets/:id/followup", [AdminSupportTicketsController, "followup"])
            .as("admin.support.followup")
            .where("id", ID)
            .use([adminWriteLimiter, supportTicketCreateLimiter]);
        router
            .post("/support/tickets/:id/escalate", [AdminSupportTicketsController, "escalate"])
            .as("admin.support.escalate")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .put("/support/tickets/:id/csat", [AdminSupportTicketsController, "csat"])
            .as("admin.support.csat")
            .where("id", ID)
            .use(adminWriteLimiter);
        router
            .post("/support/tickets/:id/read", [AdminSupportTicketsController, "read"])
            .as("admin.support.read")
            .where("id", ID);
        router
            .post("/support/tickets/:id/typing", [AdminSupportTicketsController, "typing"])
            .as("admin.support.typing")
            .where("id", ID)
            .use(supportMessageLimiter);
        router
            .delete("/support/tickets/:id/pending", [AdminSupportTicketsController, "cancel"])
            .as("admin.support.cancel")
            .where("id", ID)
            .use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin")
    .use(staffGate({ can: "support.use" }));
