import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const AdminShopController = () => import("#controllers/admin/shop_controller");

/** The shop the signed-in owner manages (the top bar's account menu and "View shop" link). */
router
    .get("/api/v1/admin/shop", [AdminShopController, "show"])
    .as("admin.shop.show")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
