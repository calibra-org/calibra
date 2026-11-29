import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { productAlertLimiter } from "#start/limiter";

const WishlistsController = () => import("#controllers/account/wishlists_controller");
const RecentlyViewedController = () => import("#controllers/account/recently_viewed_controller");
const ProductAlertsController = () => import("#controllers/product_alerts_controller");

/**
 * Shopper retention: lists + the heart, recently viewed, and product alerts. The account surfaces
 * need a signed-in shopper; subscribing to an alert and unsubscribing by token are open (guests may
 * subscribe by email), rate-limited per IP.
 */
router
    .group(() => {
        router.get("/wishlists", [WishlistsController, "index"]).as("account.wishlists.index");
        router.post("/wishlists", [WishlistsController, "store"]).as("account.wishlists.store");
        router.patch("/wishlists/:id", [WishlistsController, "update"]).as("account.wishlists.update");
        router.delete("/wishlists/:id", [WishlistsController, "destroy"]).as("account.wishlists.destroy");
        router.get("/wishlists/:id/items", [WishlistsController, "items"]).as("account.wishlists.items.index");
        router.put("/wishlists/:id/items/:product_id", [WishlistsController, "addItem"]).as("account.wishlists.items.store");
        router
            .delete("/wishlists/:id/items/:product_id", [WishlistsController, "removeItem"])
            .as("account.wishlists.items.destroy");
        router
            .post("/wishlists/:id/items/:product_id/move", [WishlistsController, "moveItem"])
            .as("account.wishlists.items.move");

        router.get("/favorites", [WishlistsController, "favorites"]).as("account.favorites.index");
        router.put("/favorites/:product_id", [WishlistsController, "favorite"]).as("account.favorites.store");
        router.delete("/favorites/:product_id", [WishlistsController, "unfavorite"]).as("account.favorites.destroy");

        router.get("/recently-viewed", [RecentlyViewedController, "index"]).as("account.recently_viewed.index");
        router.post("/recently-viewed", [RecentlyViewedController, "store"]).as("account.recently_viewed.store");
        router.delete("/recently-viewed", [RecentlyViewedController, "clear"]).as("account.recently_viewed.clear");
        router
            .delete("/recently-viewed/:product_id", [RecentlyViewedController, "destroy"])
            .as("account.recently_viewed.destroy");

        router.get("/product-alerts", [ProductAlertsController, "index"]).as("account.product_alerts.index");
        router.delete("/product-alerts/:id", [ProductAlertsController, "destroy"]).as("account.product_alerts.destroy");
    })
    .prefix("/api/v1/account")
    .use(middleware.auth({ guards: ["api"] }));

router
    .group(() => {
        router.post("/", [ProductAlertsController, "store"]).as("product_alerts.store");
        router.post("/unsubscribe", [ProductAlertsController, "unsubscribe"]).as("product_alerts.unsubscribe");
    })
    .prefix("/api/v1/product-alerts")
    .use(productAlertLimiter);
