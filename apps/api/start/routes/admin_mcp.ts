import router from "@adonisjs/core/services/router";

import { staffGate } from "#start/staff_routes";

const ContextController = () => import("#controllers/admin/mcp/context_controller");
const FeedbackController = () => import("#controllers/admin/mcp/feedback_controller");

/**
 * Endpoints that exist only for `apps/mcp` (`docs/mcp.md` §4.6, §4.7): `mcp: "only"`, so a dashboard
 * session gets the 404 of an unknown route and only a grant request (`ctx.mcp`) reaches them. Wave 2
 * adds plans, job status and design drafts here.
 */
router
    .group(() => {
        router.get("/context", [ContextController, "show"]).as("admin.mcp.context");
        router.post("/feedback", [FeedbackController, "store"]).as("admin.mcp.feedback.store");
    })
    .prefix("/api/v1/admin/mcp")
    .use(staffGate({ min: "staff", mcp: "only" }));
