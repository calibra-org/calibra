import router from "@adonisjs/core/services/router";

const MockSmsController = () => import("#controllers/mock/mock_sms_controller");

/**
 * Dev/test-only mock SMS gateway + dev inbox. Imported from `start/routes.ts` only when
 * `shouldRegisterMockSmsRoutes(app.inProduction)` is true — production never registers these
 * paths (asserted by `tests/functional/messaging/mock_sms_gateway.spec.ts`). Unversioned and
 * outside `/api/v1`, so the API spec lint ignores them; tenant resolution skips `/__mock/*`.
 */
router
    .group(() => {
        router.get("/", [MockSmsController, "inbox"]).as("mock_sms.inbox");

        /** Kavenegar-compatible gateway surface (what the `mock` driver calls). */
        router.any("/v1/:key/sms/send.json", [MockSmsController, "send"]).as("mock_sms.send");
        router.any("/v1/:key/verify/lookup.json", [MockSmsController, "lookup"]).as("mock_sms.lookup");
        router.any("/v1/:key/sms/status.json", [MockSmsController, "status"]).as("mock_sms.status");
        router.any("/v1/:key/account/info.json", [MockSmsController, "accountInfo"]).as("mock_sms.account_info");

        /** Inbox + test controls. */
        router.get("/api/messages", [MockSmsController, "messages"]).as("mock_sms.messages");
        router.get("/api/messages/latest", [MockSmsController, "latest"]).as("mock_sms.latest");
        router.delete("/api/messages", [MockSmsController, "clear"]).as("mock_sms.clear");
        router.get("/api/config", [MockSmsController, "showConfig"]).as("mock_sms.config.show");
        router.post("/api/config", [MockSmsController, "updateConfig"]).as("mock_sms.config.update");
        router.post("/api/reports/flush", [MockSmsController, "flushReports"]).as("mock_sms.reports.flush");
    })
    .prefix("/__mock/sms");
