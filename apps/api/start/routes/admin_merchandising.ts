import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const AdminBannersController = () => import("#controllers/admin/banners_controller");

/**
 * Legacy merchandising banners: placements and their ordered banners (read only; admin-only). The
 * writes moved to the storefront Composer and answer 410 `E_MOVED_TO_COMPOSER`.
 */
router
    .group(() => {
        router.get("/banner-placements", [AdminBannersController, "placements"]).as("admin.bannerPlacements.index");
        router.get("/banners", [AdminBannersController, "index"]).as("admin.banners.index");
        router.post("/banners", [AdminBannersController, "moved"]).as("admin.banners.store");
        router.post("/banners/reorder", [AdminBannersController, "moved"]).as("admin.banners.reorder");
        router.get("/banners/:id", [AdminBannersController, "show"]).as("admin.banners.show");
        router.patch("/banners/:id", [AdminBannersController, "moved"]).as("admin.banners.update");
        router.delete("/banners/:id", [AdminBannersController, "moved"]).as("admin.banners.destroy");
    })
    .prefix("/api/v1/admin")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
