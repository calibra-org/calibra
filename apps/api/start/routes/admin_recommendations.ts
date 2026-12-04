import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter } from "#start/limiter";

const AdminRecommendationsController = () => import("#controllers/admin/recommendations_controller");

/**
 * The merchant's recommendation controls (`docs/recommendations.md` §6.7, §6.10): exclusions, the
 * per-product automatic-suggestions switch, per-category card headlines and the explain view.
 * Owners only, like every `/admin/*` route; writes are settle-then-persist no-ops when unchanged.
 */
router
    .group(() => {
        router.get("/settings", [AdminRecommendationsController, "showSettings"]).as("admin.recommendations.settings.show");
        router
            .patch("/settings", [AdminRecommendationsController, "updateSettings"])
            .as("admin.recommendations.settings.update")
            .use(adminWriteLimiter);
        router
            .get("/products/:id", [AdminRecommendationsController, "showProduct"])
            .where("id", router.matchers.number())
            .as("admin.recommendations.products.show");
        router
            .patch("/products/:id", [AdminRecommendationsController, "updateProduct"])
            .where("id", router.matchers.number())
            .as("admin.recommendations.products.update")
            .use(adminWriteLimiter);
        router
            .get("/categories", [AdminRecommendationsController, "listCategories"])
            .as("admin.recommendations.categories.index");
        router
            .get("/categories/:id", [AdminRecommendationsController, "showCategory"])
            .where("id", router.matchers.number())
            .as("admin.recommendations.categories.show");
        router
            .patch("/categories/:id", [AdminRecommendationsController, "updateCategory"])
            .where("id", router.matchers.number())
            .as("admin.recommendations.categories.update")
            .use(adminWriteLimiter);
        router
            .get("/explain/:id", [AdminRecommendationsController, "explain"])
            .where("id", router.matchers.number())
            .as("admin.recommendations.explain");
    })
    .prefix("/api/v1/admin/recommendations")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
