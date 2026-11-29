import app from "@adonisjs/core/services/app";
import router from "@adonisjs/core/services/router";

const MockPspController = () => import("#controllers/mock_psp_controller");

/**
 * The mock PSP and the dev shopper return pages are never mounted in production — the same rule
 * that keeps the `mock` provider out of the payment registry there. Exported so a test can assert
 * the production decision without booting a production app.
 */
export function shouldMountMockPsp(application: { inProduction: boolean }): boolean {
    return !application.inProduction;
}

/**
 * `/__mock/psp/*` — a fake Iranian PSP speaking the ZarinPal v4 dialect, reached by the `mock`
 * payment provider over real HTTP exactly like a real PSP (base URL is a gateway setting).
 * `/__mock/shop/checkout/*` — Persian return pages the engine sends shoppers to in dev/test while
 * the storefront has no checkout screens. Outside `/api/v1`, so `check:api-docs` ignores them —
 * they are a dev tool, not public API.
 */
if (shouldMountMockPsp(app)) {
    router
        .group(() => {
            router.post("/psp/pg/v4/payment/request.json", [MockPspController, "request"]).as("mock_psp.request");
            router.post("/psp/pg/v4/payment/verify.json", [MockPspController, "verify"]).as("mock_psp.verify");
            router.post("/psp/pg/v4/payment/inquiry.json", [MockPspController, "inquiry"]).as("mock_psp.inquiry");
            router.post("/psp/pg/v4/payment/refund.json", [MockPspController, "refund"]).as("mock_psp.refund");
            router.get("/psp/pg/StartPay/:authority", [MockPspController, "startPay"]).as("mock_psp.start_pay");
            router.post("/psp/pg/StartPay/:authority", [MockPspController, "submit"]).as("mock_psp.submit");
            router.get("/psp/_debug/payments", [MockPspController, "debug"]).as("mock_psp.debug.index");
            router.get("/psp/_debug/payments/:authority", [MockPspController, "debug"]).as("mock_psp.debug.show");
            router.get("/shop/checkout/:kind", [MockPspController, "shopReturn"]).as("mock_psp.shop_return");
        })
        .prefix("/__mock");
}
