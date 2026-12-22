import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const RefundsController = () => import("#controllers/admin/refunds_controller");

router
    .group(() => {
        router.get("/", [RefundsController, "index"]).as("admin.orders.refunds.index");
        router.get("/:id", [RefundsController, "show"]).as("admin.orders.refunds.show");
        router.post("/", [RefundsController, "store"]).as("admin.orders.refunds.store").use(adminWriteLimiter);
        router.delete("/:id", [RefundsController, "destroy"]).as("admin.orders.refunds.destroy").use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin/orders/:order_id/refunds")
    .use([...staffGate({ can: "orders.manage" }), middleware.sampleOrderGuard()]);
