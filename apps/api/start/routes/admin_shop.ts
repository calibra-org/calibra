import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { adminWriteLimiter } from "#start/limiter";

const AdminShopController = () => import("#controllers/admin/shop_controller");
const AdminSubscriptionController = () => import("#controllers/admin/subscription_controller");
const AdminStorefrontTemplatesController = () => import("#controllers/admin/storefront_templates_controller");

/** The shop the signed-in owner manages (the top bar's account menu and "View shop" link). */
router
    .get("/api/v1/admin/shop", [AdminShopController, "show"])
    .as("admin.shop.show")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());

/** The shop's own subscription: the trial banner and the `/subscription` page (read-only; no online payment yet). */
router
    .get("/api/v1/admin/subscription", [AdminSubscriptionController, "show"])
    .as("admin.subscription.show")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());

/** Online store → Shop template: the storefront template picker (any owner of the shop). */
router
    .group(() => {
        router.get("/templates", [AdminStorefrontTemplatesController, "index"]).as("admin.storefront.templates.index");
        router
            .put("/template", [AdminStorefrontTemplatesController, "update"])
            .as("admin.storefront.template.update")
            .use(adminWriteLimiter);
    })
    .prefix("/api/v1/admin/storefront")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
