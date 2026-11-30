import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const AdminBannersController = () => import("#controllers/admin/banners_controller");

/** Merchandising surface (Storefront → Banners): placements and their ordered banners. Admin-only. */
router
    .group(() => {
        router.get("/banner-placements", [AdminBannersController, "placements"]).as("admin.bannerPlacements.index");
        router.get("/banners", [AdminBannersController, "index"]).as("admin.banners.index");
        router.post("/banners", [AdminBannersController, "store"]).as("admin.banners.store");
        router.post("/banners/reorder", [AdminBannersController, "reorder"]).as("admin.banners.reorder");
        router.get("/banners/:id", [AdminBannersController, "show"]).as("admin.banners.show");
        router.patch("/banners/:id", [AdminBannersController, "update"]).as("admin.banners.update");
        router.delete("/banners/:id", [AdminBannersController, "destroy"]).as("admin.banners.destroy");
    })
    .prefix("/api/v1/admin")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
