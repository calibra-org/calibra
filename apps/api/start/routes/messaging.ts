import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { webhookLimiter } from "#start/limiter";

const SmsDeliveryReportsController = () => import("#controllers/webhooks/sms_delivery_reports_controller");
const AdminMessageDeliveriesController = () => import("#controllers/admin/message_deliveries_controller");

/**
 * Messaging surface: inbound SMS delivery reports (public, tenant-less — the row is located by
 * provider message id) and the admin Messages log.
 */
router
    .route("/api/v1/webhooks/sms/:provider", ["GET", "POST"], [SmsDeliveryReportsController, "handle"])
    .as("webhooks.sms.delivery_report")
    .use(webhookLimiter);

router
    .group(() => {
        router.get("/messages", [AdminMessageDeliveriesController, "index"]).as("admin.messages.index");
    })
    .prefix("/api/v1/admin")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
