import router from "@adonisjs/core/services/router";

const StorefrontTenantController = () => import("#controllers/storefront/tenant_controller");
const CheckoutOptionsController = () => import("#controllers/storefront/checkout_options_controller");
const StorefrontPlacementsController = () => import("#controllers/storefront/placements_controller");
const VisitsController = () => import("#controllers/storefront/visits_controller");

router
    .group(() => {
        router.get("/tenant", [StorefrontTenantController, "show"]).as("storefront.tenant.show");
        router.get("/placements", [StorefrontPlacementsController, "index"]).as("storefront.placements.index");
        router.get("/regions", [CheckoutOptionsController, "regions"]).as("storefront.regions.index");
        router.get("/regions/:id/cities", [CheckoutOptionsController, "cities"]).as("storefront.regions.cities");
        router.get("/shipping-estimate", [CheckoutOptionsController, "shippingEstimate"]).as("storefront.shipping_estimate");
        router.get("/payment-methods", [CheckoutOptionsController, "paymentMethods"]).as("storefront.payment_methods.index");
        router.get("/checkout-settings", [CheckoutOptionsController, "settings"]).as("storefront.checkout_settings.show");
        router.post("/visits", [VisitsController, "store"]).as("storefront.visits.store");
    })
    .prefix("/api/v1/storefront");
