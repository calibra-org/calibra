import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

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
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
