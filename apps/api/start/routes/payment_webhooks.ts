import router from "@adonisjs/core/services/router";

import { webhookLimiter } from "#start/limiter";

const PaymentController = () => import("#controllers/payment_controller");

/**
 * Server-to-server PSP notifications. Unlike `/payment/callback/*` (the shopper's browser), these
 * are authenticated by an HMAC-SHA256 of the raw body in the provider's signature header — the
 * check lives in `PaymentService.handleWebhook` because the header + secret are provider metadata.
 * The tenant resolves from `?tenant=<slug>` on the URL the engine handed the PSP.
 */
router.post("/api/v1/payment/webhook/:gateway_code", [PaymentController, "webhook"]).as("payment.webhook").use(webhookLimiter);
