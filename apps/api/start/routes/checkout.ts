import router from "@adonisjs/core/services/router";

import { middleware } from "#start/kernel";
import { authLimiter } from "#start/limiter";

const CheckoutDraftController = () => import("#controllers/checkout/draft_controller");
const CheckoutSubmitController = () => import("#controllers/checkout/submit_controller");
const PayLinkController = () => import("#controllers/checkout/pay_link_controller");
const PhoneVerificationController = () => import("#controllers/checkout/phone_verification_controller");

/**
 * Storefront checkout. All endpoints under the `cart` middleware so `ctx.cart` is resolved on
 * every request. `POST /submit` additionally runs the idempotency middleware so a replayed
 * `Idempotency-Key` short-circuits to the already-created order without re-running the finalize
 * flow. `POST /verify-phone` is the guest buyer's code check before placing the order (it signs them
 * up or in); it shares the auth routes' per-IP limiter on top of the OTP service's own limits.
 */
router
    .group(() => {
        router.get("/", [CheckoutDraftController, "show"]).as("checkout.show");
        router.put("/", [CheckoutDraftController, "update"]).as("checkout.update");
        router.post("/submit", [CheckoutSubmitController, "submit"]).as("checkout.submit").use(middleware.idempotency());
        router.post("/verify-phone", [PhoneVerificationController, "verify"]).as("checkout.verify_phone").use(authLimiter);
        router.post("/orders/:order_key/pay", [PayLinkController, "pay"]).as("checkout.pay_link");
    })
    .prefix("/api/v1/checkout")
    .use(middleware.cart());
