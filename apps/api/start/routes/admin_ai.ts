import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AuthorizationsController = () => import("#controllers/admin/ai/authorizations_controller");
const ConnectionsController = () => import("#controllers/admin/ai/connections_controller");
const PersonalTokensController = () => import("#controllers/admin/ai/personal_tokens_controller");
const PolicyController = () => import("#controllers/admin/ai/policy_controller");

/**
 * The AI features in the dashboard (`docs/mcp.md` §2.4, §4.2–§4.4): consent approval, connected apps,
 * personal tokens and the owner's AI policy. Every route refuses a grant request (`mcp: "refuse"`: an
 * AI app never manages AI access, and the capabilities are in `MCP_NEVER` too) and a console
 * impersonation token (a connection would outlive the 30-minute grant). Wave 2 adds approvals and
 * activity here.
 */
router
    .group(() => {
        router
            .post("/authorizations", [AuthorizationsController, "store"])
            .as("admin.ai.authorizations.store")
            .use(adminWriteLimiter);
        router.get("/connections", [ConnectionsController, "index"]).as("admin.ai.connections.index");
        router
            .delete("/connections/:id", [ConnectionsController, "destroy"])
            .where("id", router.matchers.number())
            .as("admin.ai.connections.destroy")
            .use(adminWriteLimiter);
        router
            .delete("/connections", [ConnectionsController, "destroyAll"])
            .as("admin.ai.connections.destroy_all")
            .use([middleware.member({ can: "ai.policy", impersonation: "refuse", mcp: "refuse" }), adminWriteLimiter]);
        router
            .post("/personal-tokens", [PersonalTokensController, "store"])
            .as("admin.ai.personal_tokens.store")
            .use(adminWriteLimiter);
        router.get("/policy", [PolicyController, "show"]).as("admin.ai.policy.show");
        router
            .patch("/policy", [PolicyController, "update"])
            .as("admin.ai.policy.update")
            .use([middleware.member({ can: "ai.policy", impersonation: "refuse", mcp: "refuse" }), adminWriteLimiter]);
    })
    .prefix("/api/v1/admin/ai")
    .use(staffGate({ can: "ai.connect", impersonation: "refuse", mcp: "refuse" }));
