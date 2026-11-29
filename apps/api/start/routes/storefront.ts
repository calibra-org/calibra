import router from "@adonisjs/core/services/router";

const StorefrontTenantController = () => import("#controllers/storefront/tenant_controller");
const CheckoutOptionsController = () => import("#controllers/storefront/checkout_options_controller");

router
    .group(() => {
        router.get("/tenant", [StorefrontTenantController, "show"]).as("storefront.tenant.show");
        router.get("/regions", [CheckoutOptionsController, "regions"]).as("storefront.regions.index");
        router.get("/payment-methods", [CheckoutOptionsController, "paymentMethods"]).as("storefront.payment_methods.index");
    })
    .prefix("/api/v1/storefront");
