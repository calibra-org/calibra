import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { recsPersonalLimiter } from "#start/limiter";

const StorefrontTenantController = () => import("#controllers/storefront/tenant_controller");
const CheckoutOptionsController = () => import("#controllers/storefront/checkout_options_controller");
const StorefrontPlacementsController = () => import("#controllers/storefront/placements_controller");
const VisitsController = () => import("#controllers/storefront/visits_controller");
const VitalsController = () => import("#controllers/storefront/vitals_controller");
const RecsController = () => import("#controllers/storefront/recs_controller");

router
    .group(() => {
        router.get("/tenant", [StorefrontTenantController, "show"]).as("storefront.tenant.show");
        router.get("/placements", [StorefrontPlacementsController, "index"]).as("storefront.placements.index");
        router.get("/regions", [CheckoutOptionsController, "regions"]).as("storefront.regions.index");
        router.get("/regions/:id/cities", [CheckoutOptionsController, "cities"]).as("storefront.regions.cities");
        router.get("/shipping-estimate", [CheckoutOptionsController, "shippingEstimate"]).as("storefront.shipping_estimate");
        router.get("/payment-methods", [CheckoutOptionsController, "paymentMethods"]).as("storefront.payment_methods.index");
        router.get("/checkout-settings", [CheckoutOptionsController, "settings"]).as("storefront.checkout_settings.show");
        /** Signed by the storefront server only (`StorefrontBeaconMiddleware`); Caddy refuses them on the public host. */
        router.post("/visits", [VisitsController, "store"]).as("storefront.visits.store").use(middleware.storefrontBeacon());
        router.post("/vitals", [VitalsController, "store"]).as("storefront.vitals.store").use(middleware.storefrontBeacon());
        /** Personal recommendations (`docs/recommendations-reference.md`): the BFF's batched request and the measurement beacon. */
        router
            .post("/recs/personal", [RecsController, "personal"])
            .as("storefront.recs.personal")
            .use([middleware.storefrontBeacon(), recsPersonalLimiter]);
        router.post("/rec-events", [RecsController, "events"]).as("storefront.recs.events").use(middleware.storefrontBeacon());
        /** The shop's most searched terms (public aggregate: the no-results page's suggestion chips). */
        router.get("/search-terms", [RecsController, "searchTerms"]).as("storefront.search_terms.index");
    })
    .prefix("/api/v1/storefront");
