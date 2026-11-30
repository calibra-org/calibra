import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const AdminDealsController = () => import("#controllers/admin/deals_controller");
const AdminCollectionsController = () => import("#controllers/admin/collections_controller");
const StorefrontMerchandisingController = () => import("#controllers/storefront/merchandising_controller");

/** Marketing → Deals and Marketing → Collections. Admin-only. */
router
    .group(() => {
        router.get("/deals", [AdminDealsController, "index"]).as("admin.deals.index");
        router.post("/deals", [AdminDealsController, "store"]).as("admin.deals.store");
        router.post("/deals/bulk", [AdminDealsController, "bulk"]).as("admin.deals.bulk");
        router.post("/deals/reorder", [AdminDealsController, "reorder"]).as("admin.deals.reorder");
        router.get("/deals/:id", [AdminDealsController, "show"]).as("admin.deals.show");
        router.patch("/deals/:id", [AdminDealsController, "update"]).as("admin.deals.update");
        router.delete("/deals/:id", [AdminDealsController, "destroy"]).as("admin.deals.destroy");

        router.get("/collections", [AdminCollectionsController, "index"]).as("admin.collections.index");
        router.post("/collections", [AdminCollectionsController, "store"]).as("admin.collections.store");
        router.post("/collections/reorder", [AdminCollectionsController, "reorder"]).as("admin.collections.reorder");
        router.post("/collections/preview", [AdminCollectionsController, "preview"]).as("admin.collections.preview");
        router.get("/collections/:id", [AdminCollectionsController, "show"]).as("admin.collections.show");
        router.patch("/collections/:id", [AdminCollectionsController, "update"]).as("admin.collections.update");
        router.delete("/collections/:id", [AdminCollectionsController, "destroy"]).as("admin.collections.destroy");
    })
    .prefix("/api/v1/admin")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());

/** Public merchandising reads (the deals block, collection headers, home collection rails). */
router.get("/api/v1/storefront/deals", [StorefrontMerchandisingController, "deals"]).as("storefront.deals.index");
router
    .get("/api/v1/storefront/home-collections", [StorefrontMerchandisingController, "homeCollections"])
    .as("storefront.home_collections.index");
router.get("/api/v1/collections/:slug", [StorefrontMerchandisingController, "collection"]).as("catalog.collections.show");
