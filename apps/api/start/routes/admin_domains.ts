import router from "@adonisjs/core/services/router";

import { adminWriteLimiter, domainCheckLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminDomainsController = () => import("#controllers/admin/domains_controller");
const AdminUsageController = () => import("#controllers/admin/usage_controller");

/** The shop's own domains. */
router
    .group(() => {
        router.get("/", [AdminDomainsController, "index"]).as("admin.domains.index");
        router.post("/", [AdminDomainsController, "store"]).as("admin.domains.store").use(domainCheckLimiter);
        router.post("/:id/check", [AdminDomainsController, "check"]).as("admin.domains.check").use(domainCheckLimiter);
        router.post("/:id/main", [AdminDomainsController, "main"]).as("admin.domains.main").use(adminWriteLimiter);
        router.delete("/:id", [AdminDomainsController, "destroy"]).as("admin.domains.destroy").use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin/domains")
    .use(staffGate({ can: "domains.manage" }));

/** What the shop uses of its plan. Every member may read it: whoever adds products meets the limits. */
router
    .get("/api/v1/admin/usage", [AdminUsageController, "show"])
    .as("admin.usage.show")
    .use(staffGate({ can: "billing.view" }));
