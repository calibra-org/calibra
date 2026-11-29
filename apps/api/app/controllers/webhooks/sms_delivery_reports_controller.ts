import type { HttpContext } from "@adonisjs/core/http";
import logger from "@adonisjs/core/services/logger";
import { timingSafeEqual } from "node:crypto";

import { messagingService } from "#services/messaging/messaging_service";
import { createSmsProvider, SMS_DRIVERS, type SmsDriver } from "#services/messaging/sms_registry";
import env from "#start/env";

function tokenMatches(given: unknown, expected: string): boolean {
    if (typeof given !== "string") return false;
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * `POST|GET /api/v1/webhooks/sms/:provider` — delivery reports pushed by SMS gateways. Gateways do
 * not sign these callbacks, so when `SMS_WEBHOOK_TOKEN` is set the URL must carry `?token=` (configure
 * the full URL in the provider panel). The provider adapter parses its own payload; the engine maps
 * each report onto the matching `message_deliveries` row. Always answers 200 for well-formed calls
 * (unknown message ids included) so the gateway does not retry forever.
 */
export default class SmsDeliveryReportsController {
    async handle(ctx: HttpContext) {
        const driver = String(ctx.params.provider);
        const expectedToken = env.get("SMS_WEBHOOK_TOKEN");
        if (expectedToken && !tokenMatches(ctx.request.qs().token, expectedToken)) {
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
            if (await messagingService.applyDeliveryReport(driver, report)) matched += 1;
        }
        if (reports.length > 0 && matched === 0) {
            logger.info({ provider: driver, reports: reports.length }, "SMS delivery report for unknown message id");
        }
        return { data: { received: reports.length, matched } };
    }
}
