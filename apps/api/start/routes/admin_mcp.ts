import router from "@adonisjs/core/services/router";

import { staffGate } from "#start/staff_routes";

const ContextController = () => import("#controllers/admin/mcp/context_controller");
const FeedbackController = () => import("#controllers/admin/mcp/feedback_controller");
const PlansController = () => import("#controllers/admin/mcp/plans_controller");

/** `mpl_` + 22 base64url characters (`MCP_HANDLE_BYTES.mpl_`). */
const PLAN_ID = /^mpl_[A-Za-z0-9_-]{22}$/;

/**
 * Endpoints that exist only for `apps/mcp` (`docs/mcp.md` §4.6, §4.7): `mcp: "only"`, so a dashboard
 * session gets the 404 of an unknown route and only a grant request (`ctx.mcp`) reaches them: the
 * context, feedback, and the plans of §4.6 (create, read, claim, complete, customer-export pages).
 * Job status and design drafts come later.
 */
router
    .group(() => {
        router.get("/context", [ContextController, "show"]).as("admin.mcp.context");
        router.post("/feedback", [FeedbackController, "store"]).as("admin.mcp.feedback.store");
        router.post("/plans", [PlansController, "store"]).as("admin.mcp.plans.store");
        router.get("/plans/:public_id", [PlansController, "show"]).where("public_id", PLAN_ID).as("admin.mcp.plans.show");
        router
            .post("/plans/:public_id/claim", [PlansController, "claim"])
            .where("public_id", PLAN_ID)
            .as("admin.mcp.plans.claim");
        router
            .post("/plans/:public_id/complete", [PlansController, "complete"])
            .where("public_id", PLAN_ID)
            .as("admin.mcp.plans.complete");
        router
            .post("/plans/:public_id/export/next", [PlansController, "exportNext"])
            .where("public_id", PLAN_ID)
            .as("admin.mcp.plans.export_next");
    })
    .prefix("/api/v1/admin/mcp")
    .use(staffGate({ min: "staff", mcp: "only" }));
