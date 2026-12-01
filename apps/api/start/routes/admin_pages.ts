import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter } from "#start/limiter";

const AdminPagesController = () => import("#controllers/admin/pages_controller");

/**
 * Admin Pages (spec `apps/web/docs/pages.md` §6.2): merchant content pages. Any owner of the shop;
 * the body is designed in the Composer (`/api/v1/composer/pages/*`).
 */
router
    .group(() => {
        router.get("/pages", [AdminPagesController, "index"]).as("admin.pages.index");
        router.get("/pages/counts", [AdminPagesController, "counts"]).as("admin.pages.counts");
        router.get("/pages/presets", [AdminPagesController, "presets"]).as("admin.pages.presets");
        router.get("/pages/slug-check", [AdminPagesController, "slugCheck"]).as("admin.pages.slugCheck");
        router.post("/pages", [AdminPagesController, "store"]).as("admin.pages.store").use(adminWriteLimiter);
        router
            .post("/pages/recommended", [AdminPagesController, "recommended"])
            .as("admin.pages.recommended")
            .use(adminWriteLimiter);
        router.post("/pages/bulk", [AdminPagesController, "bulk"]).as("admin.pages.bulk").use(adminWriteLimiter);
        router.get("/pages/:id", [AdminPagesController, "show"]).as("admin.pages.show");
        router.patch("/pages/:id", [AdminPagesController, "update"]).as("admin.pages.update").use(adminWriteLimiter);
        router
            .post("/pages/:id/visibility", [AdminPagesController, "visibility"])
            .as("admin.pages.visibility")
            .use(adminWriteLimiter);
        router
            .post("/pages/:id/duplicate", [AdminPagesController, "duplicate"])
            .as("admin.pages.duplicate")
            .use(adminWriteLimiter);
        router.delete("/pages/:id", [AdminPagesController, "destroy"]).as("admin.pages.destroy").use(adminWriteLimiter);
        router.post("/pages/:id/restore", [AdminPagesController, "restore"]).as("admin.pages.restore").use(adminWriteLimiter);
        router
            .delete("/pages/:id/permanent", [AdminPagesController, "permanent"])
            .as("admin.pages.permanent")
            .use(adminWriteLimiter);
        router.get("/pages/:id/references", [AdminPagesController, "references"]).as("admin.pages.references");
    })
    .prefix("/api/v1/admin")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
