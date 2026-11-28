import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";

const AdminTaxRatesController = () => import("#controllers/admin/tax_rates_controller");

/** Store-configuration surface: tax rates, shipping zones / methods. Admin-only. */
router
    .group(() => {
        router.get("/tax-rates", [AdminTaxRatesController, "index"]).as("admin.taxRates.index");
        router.post("/tax-rates", [AdminTaxRatesController, "store"]).as("admin.taxRates.store");
        router.get("/tax-rates/:id", [AdminTaxRatesController, "show"]).as("admin.taxRates.show");
        router.patch("/tax-rates/:id", [AdminTaxRatesController, "update"]).as("admin.taxRates.update");
        router.delete("/tax-rates/:id", [AdminTaxRatesController, "destroy"]).as("admin.taxRates.destroy");
    })
    .prefix("/api/v1/admin")
    .use(middleware.auth({ guards: ["api"] }))
    .use(middleware.admin());
