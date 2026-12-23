import router from "@adonisjs/core/services/router";

import { adminWriteLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminSamplesController = () => import("#controllers/admin/samples_controller");

/** The sample data of a new shop: what is left of it, adding it and removing it for good (`docs/samples.md`). */
router
    .group(() => {
        router.get("/", [AdminSamplesController, "show"]).as("admin.samples.show");
        router.post("/", [AdminSamplesController, "store"]).as("admin.samples.store").use(adminWriteLimiter);
        router.delete("/", [AdminSamplesController, "destroy"]).as("admin.samples.destroy").use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin/samples")
    .use(staffGate({ can: "settings.manage" }));
