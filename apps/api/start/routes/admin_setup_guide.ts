import router from "@adonisjs/core/services/router";

import { adminWriteLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminSetupGuideController = () => import("#controllers/admin/setup_guide_controller");

/** The setup guide of a new shop: every member reads their own steps, `settings.manage` hides it. */
router
    .group(() => {
        router.get("/", [AdminSetupGuideController, "show"]).as("admin.setup_guide.show");
        router.patch("/", [AdminSetupGuideController, "update"]).as("admin.setup_guide.update").use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin/setup-guide")
    .use(staffGate({ can: "settings.view", write: "settings.manage" }));
