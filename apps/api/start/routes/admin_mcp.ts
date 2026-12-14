import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { staffGate } from "#start/staff_routes";

const ContextController = () => import("#controllers/admin/mcp/context_controller");
const FeedbackController = () => import("#controllers/admin/mcp/feedback_controller");
const PlansController = () => import("#controllers/admin/mcp/plans_controller");
const JobsController = () => import("#controllers/admin/mcp/jobs_controller");
const DraftsController = () => import("#controllers/admin/mcp/drafts_controller");

/** A post id: a positive integer without leading zeros (blog spec §3.2.2). */
const POST_ID = /^[1-9]\d{0,17}$/;

/** `mpl_` + 22 base64url characters (`MCP_HANDLE_BYTES.mpl_`). */
const PLAN_ID = /^mpl_[A-Za-z0-9_-]{22}$/;

/**
 * Endpoints that exist only for `apps/mcp` (`docs/mcp.md` §4.6, §4.7): `mcp: "only"`, so a dashboard
 * session gets the 404 of an unknown route and only a grant request (`ctx.mcp`) reaches them: the
 * context, feedback, the plans of §4.6 (create, read, claim, complete, customer-export pages), job
 * status, and the design, page and post drafts (which also need the capability of their dashboard twin).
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
        router
            .get("/jobs/product-exports/:id", [JobsController, "productExport"])
            .where("id", router.matchers.number())
            .as("admin.mcp.jobs.product_exports.show")
            .use(middleware.member({ can: "catalog.manage" }));
        router
            .get("/drafts/design", [DraftsController, "showDesign"])
            .as("admin.mcp.drafts.design.show")
            .use(middleware.member({ can: "design.manage" }));
        router
            .put("/drafts/design", [DraftsController, "updateDesign"])
            .as("admin.mcp.drafts.design.update")
            .use(middleware.member({ can: "design.manage" }));
        router
            .get("/drafts/pages/:id", [DraftsController, "showPage"])
            .where("id", router.matchers.number())
            .as("admin.mcp.drafts.pages.show")
            .use(middleware.member({ can: "content.manage" }));
        router
            .put("/drafts/pages/:id", [DraftsController, "updatePage"])
            .where("id", router.matchers.number())
            .as("admin.mcp.drafts.pages.update")
            .use(middleware.member({ can: "content.manage" }));
        router
            .get("/drafts/posts/:id", [DraftsController, "showPost"])
            .where("id", POST_ID)
            .as("admin.mcp.drafts.posts.show")
            .use(middleware.member({ can: "content.manage" }));
        router
            .put("/drafts/posts/:id", [DraftsController, "updatePost"])
            .where("id", POST_ID)
            .as("admin.mcp.drafts.posts.update")
            .use(middleware.member({ can: "content.manage" }));
    })
    .prefix("/api/v1/admin/mcp")
    .use(staffGate({ min: "staff", mcp: "only" }));
