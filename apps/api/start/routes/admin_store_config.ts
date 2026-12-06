import router from "@adonisjs/core/services/router";

import { staffGate } from "#start/staff_routes";

const AdminTaxRatesController = () => import("#controllers/admin/tax_rates_controller");
const AdminShippingMethodsController = () => import("#controllers/admin/shipping_methods_controller");
const AdminShippingZonesController = () => import("#controllers/admin/shipping_zones_controller");
const AdminShippingZoneMethodsController = () => import("#controllers/admin/shipping_zone_methods_controller");
const AdminDeliverySlotsController = () => import("#controllers/admin/delivery_slots_controller");
const AdminShippingDeliveryController = () => import("#controllers/admin/shipping_delivery_controller");

/** Store-configuration surface: tax rates, shipping zones / methods. Admin-only. */
router
    .group(() => {
        router.get("/tax-rates", [AdminTaxRatesController, "index"]).as("admin.taxRates.index");
        router.post("/tax-rates", [AdminTaxRatesController, "store"]).as("admin.taxRates.store");
        router.post("/tax-rates/reorder", [AdminTaxRatesController, "reorder"]).as("admin.taxRates.reorder");
        router.get("/tax-rates/:id", [AdminTaxRatesController, "show"]).as("admin.taxRates.show");
        router.patch("/tax-rates/:id", [AdminTaxRatesController, "update"]).as("admin.taxRates.update");
        router.delete("/tax-rates/:id", [AdminTaxRatesController, "destroy"]).as("admin.taxRates.destroy");

        router.get("/shipping-carriers", [AdminShippingDeliveryController, "carriers"]).as("admin.shippingCarriers.index");
        router.get("/shipping-calendar", [AdminShippingDeliveryController, "showCalendar"]).as("admin.shippingCalendar.show");
        router.put("/shipping-calendar", [AdminShippingDeliveryController, "updateCalendar"]).as("admin.shippingCalendar.update");
        router
            .post("/shipping-methods/estimate-preview", [AdminShippingDeliveryController, "estimatePreview"])
            .as("admin.shippingMethods.estimatePreview");
        router.get("/shipping-methods", [AdminShippingMethodsController, "index"]).as("admin.shippingMethods.index");
        router.post("/shipping-methods", [AdminShippingMethodsController, "store"]).as("admin.shippingMethods.store");
        router.get("/shipping-methods/:id", [AdminShippingMethodsController, "show"]).as("admin.shippingMethods.show");
        router.patch("/shipping-methods/:id", [AdminShippingMethodsController, "update"]).as("admin.shippingMethods.update");
        router.delete("/shipping-methods/:id", [AdminShippingMethodsController, "destroy"]).as("admin.shippingMethods.destroy");
        router
            .get("/shipping-methods/:id/delivery-slots", [AdminDeliverySlotsController, "show"])
            .as("admin.shippingMethods.deliverySlots.show");
        router
            .put("/shipping-methods/:id/delivery-slots", [AdminDeliverySlotsController, "update"])
            .as("admin.shippingMethods.deliverySlots.update");

        router.get("/shipping-zones", [AdminShippingZonesController, "index"]).as("admin.shippingZones.index");
        router.post("/shipping-zones", [AdminShippingZonesController, "store"]).as("admin.shippingZones.store");
        router.get("/shipping-zones/:id", [AdminShippingZonesController, "show"]).as("admin.shippingZones.show");
        router.patch("/shipping-zones/:id", [AdminShippingZonesController, "update"]).as("admin.shippingZones.update");
        router.delete("/shipping-zones/:id", [AdminShippingZonesController, "destroy"]).as("admin.shippingZones.destroy");

        router
            .get("/shipping-zones/:zone_id/methods", [AdminShippingZoneMethodsController, "index"])
            .as("admin.shippingZoneMethods.index");
        router
            .post("/shipping-zones/:zone_id/methods", [AdminShippingZoneMethodsController, "store"])
            .as("admin.shippingZoneMethods.store");
        router
            .post("/shipping-zones/:zone_id/methods/reorder", [AdminShippingZoneMethodsController, "reorder"])
            .as("admin.shippingZoneMethods.reorder");
        router
            .patch("/shipping-zones/:zone_id/methods/:id", [AdminShippingZoneMethodsController, "update"])
            .as("admin.shippingZoneMethods.update");
        router
            .delete("/shipping-zones/:zone_id/methods/:id", [AdminShippingZoneMethodsController, "destroy"])
            .as("admin.shippingZoneMethods.destroy");
    })
    .prefix("/api/v1/admin")
    .use(staffGate({ can: "settings.view", write: "settings.manage" }));
