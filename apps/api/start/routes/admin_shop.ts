import router from "@adonisjs/core/services/router";

import { adminWriteLimiter } from "#start/limiter";
import { staffGate } from "#start/staff_routes";

const AdminShopController = () => import("#controllers/admin/shop_controller");
const AdminSubscriptionController = () => import("#controllers/admin/subscription_controller");
const AdminStorefrontTemplatesController = () => import("#controllers/admin/storefront_templates_controller");
const AdminMembershipController = () => import("#controllers/admin/membership_controller");

/** The caller's membership in this shop: role + the capability matrix the admin UI gates on (any member). */
router
    .get("/api/v1/admin/membership", [AdminMembershipController, "show"])
    .as("admin.membership.show")
    .use(staffGate({ min: "staff" }));

/** The shop the signed-in owner manages (the top bar's account menu and "View shop" link). */
router
    .get("/api/v1/admin/shop", [AdminShopController, "show"])
    .as("admin.shop.show")
    .use(staffGate({ can: "settings.view" }));

/** The shop's own subscription: the trial banner and the `/subscription` page (read-only; no online payment yet). */
router
    .get("/api/v1/admin/subscription", [AdminSubscriptionController, "show"])
    .as("admin.subscription.show")
    .use(staffGate({ can: "billing.view" }));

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
    .use(staffGate({ can: "design.manage" }));
