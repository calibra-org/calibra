import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { staffGate } from "#start/staff_routes";

const AdminPaymentGatewaysController = () => import("#controllers/admin/payment_gateways_controller");
const AdminPaymentGatewayOrderController = () => import("#controllers/admin/payment_gateway_order_controller");
const AdminPaymentAttemptsController = () => import("#controllers/admin/payment_attempts_controller");

router
    .group(() => {
        /** The names-only gateway list day-to-day screens read; `settings` is left out without `payments.manage`. */
        router
            .get("/payment-gateways", [AdminPaymentGatewaysController, "index"])
            .as("admin.payment_gateways.index")
            .use(middleware.member({ can: "settings.view" }));
        router
            .post("/payment-gateways/reorder", [AdminPaymentGatewayOrderController, "update"])
            .as("admin.payment_gateways.reorder")
            .use(middleware.member({ can: "payments.manage" }));
        router
            .get("/payment-gateways/:id", [AdminPaymentGatewaysController, "show"])
            .as("admin.payment_gateways.show")
            .use(middleware.member({ can: "payments.manage" }));
        router
            .patch("/payment-gateways/:id", [AdminPaymentGatewaysController, "update"])
            .as("admin.payment_gateways.update")
            .use(middleware.member({ can: "payments.manage" }));

        router.get("/payment-attempts", [AdminPaymentAttemptsController, "index"]).as("admin.payment_attempts.index");
        router.get("/payment-attempts/:id", [AdminPaymentAttemptsController, "show"]).as("admin.payment_attempts.show");
    })
    .prefix("/api/v1/admin")
    .use(staffGate({ can: "orders.manage" }));
