import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter } from "#start/limiter";

const AdminProfileController = () => import("#controllers/admin/profile_controller");

/** The signed-in shop admin's own profile (identity fields + password). */
router
    .group(() => {
        router.get("/", [AdminProfileController, "show"]).as("admin.profile.show");
        router.patch("/", [AdminProfileController, "update"]).as("admin.profile.update");
        router.post("/password", [AdminProfileController, "changePassword"]).as("admin.profile.password").use(adminWriteLimiter);
        router.post("/avatar", [AdminProfileController, "uploadAvatar"]).as("admin.profile.avatar.upload").use(adminWriteLimiter);
        router.delete("/avatar", [AdminProfileController, "removeAvatar"]).as("admin.profile.avatar.remove");
    })
    .prefix("/api/v1/admin/profile")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
