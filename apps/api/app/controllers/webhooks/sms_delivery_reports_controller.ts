import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import { timingSafeEqual } from "node:crypto";

import { type DeliveryReportScope, messagingService } from "#services/messaging/messaging_service";
import { tenantFromWebhookToken } from "#services/messaging/sms_account";
import { createSmsProvider, SMS_DRIVERS, type SmsDriver } from "#services/messaging/sms_registry";
import env from "#start/env";

function tokenMatches(given: unknown, expected: string): boolean {
    if (typeof given !== "string") return false;
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Which account a call speaks for. A per-shop token (`s<tenant>.<hmac>`, shown in the shop's SMS
 * settings) scopes the call to that shop's own provider account. Anything else is the platform
 * account and must carry `SMS_WEBHOOK_TOKEN` when one is configured. `null` = reject.
 */
function resolveScope(token: unknown): DeliveryReportScope | null {
    const tenantId = tenantFromWebhookToken(token);
    if (tenantId !== null) return { account: "shop", tenantId };
    const expected = env.get("SMS_WEBHOOK_TOKEN");
    if (expected && !tokenMatches(token, expected)) return null;
    return { account: "platform" };
}

/**
 * `POST|GET /api/v1/webhooks/sms/:provider` — delivery reports pushed by SMS gateways. Gateways do
 * not sign these callbacks, so the URL carries a `?token=`: `SMS_WEBHOOK_TOKEN` for the platform
 * account, or the shop's derived token for a shop that connected its own provider account (the row
 * is then matched only within that shop). The provider adapter parses its own payload; the engine
 * maps each report onto the matching `message_deliveries` row. Always answers 200 for well-formed
 * calls (unknown message ids included) so the gateway does not retry forever.
 */
export default class SmsDeliveryReportsController {
    async handle(ctx: HttpContext) {
        const driver = String(ctx.params.provider);
        const scope = resolveScope(ctx.request.qs().token);
        if (!scope) {
            return ctx.response.status(401).send({ errors: [{ message: "Invalid webhook token", code: "E_UNAUTHORIZED" }] });
        }
        if (!(SMS_DRIVERS as string[]).includes(driver)) {
            return ctx.response.status(404).send({ errors: [{ message: "Unknown SMS provider", code: "E_NOT_FOUND" }] });
        }

        let provider;
        try {
            provider = createSmsProvider(driver as SmsDriver);
        } catch {
            return ctx.response.status(404).send({ errors: [{ message: "Unknown SMS provider", code: "E_NOT_FOUND" }] });
        }
        if (!provider.parseDeliveryReport) {
            return ctx.response
                .status(404)
                .send({ errors: [{ message: "Provider has no delivery reports", code: "E_NOT_FOUND" }] });
        }

        const reports = provider.parseDeliveryReport({
            body: ctx.request.body() as Record<string, unknown>,
            query: ctx.request.qs(),
            headers: ctx.request.headers() as Record<string, string | undefined>,
        });
        let matched = 0;
        for (const report of reports) {
            if (await messagingService.applyDeliveryReport(driver, report, scope)) matched += 1;
        }
        if (reports.length > 0 && matched === 0) {
            logger.info(
                { provider: driver, account: scope.account, reports: reports.length },
                "SMS delivery report for unknown message id",
            );
        }
        return { data: { received: reports.length, matched } };
    }
}
