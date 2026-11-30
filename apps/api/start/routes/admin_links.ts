import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const LinksController = () => import("#controllers/admin/links_controller");

/**
 * The link picker (any admin form that links to a page of the shop): one ranked search across
 * products, categories, brands, tags, collections and pages, and a batch resolve for chips. The
 * Composer editor reaches the same controller under `/api/v1/composer/links/*`.
 */
router
    .group(() => {
        router.get("/search", [LinksController, "search"]).as("admin.links.search");
        router.get("/resolve", [LinksController, "resolve"]).as("admin.links.resolve");
    })
    .prefix("/api/v1/admin/links")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
