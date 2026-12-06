import router from "@adonisjs/core/services/router";

import { staffGate } from "#start/staff_routes";

const AdminNotificationsController = () => import("#controllers/admin/notifications_controller");

/** The signed-in admin's notification bell. */
router
    .group(() => {
        router.get("/", [AdminNotificationsController, "index"]).as("admin.notifications.index");
        router.get("/unread-count", [AdminNotificationsController, "unread"]).as("admin.notifications.unread");
        router.post("/read-all", [AdminNotificationsController, "markAllRead"]).as("admin.notifications.readAll");
        router.post("/:id/read", [AdminNotificationsController, "markRead"]).as("admin.notifications.read");
    })
    .prefix("/api/v1/admin/notifications")
    .use(staffGate({ can: "profile.self" }));
