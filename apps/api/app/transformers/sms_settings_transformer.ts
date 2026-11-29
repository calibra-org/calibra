import type { SmsCredit, SmsErrorKind, SmsSendResult } from "#services/messaging/contracts";
import { maskRecipient } from "#services/messaging/phone";
import { type ShopSmsConfig, type SmsAccountSource, shopWebhookUrl } from "#services/messaging/sms_account";
import { createSmsProvider, SHOP_SMS_DRIVERS, type SmsDriver } from "#services/messaging/sms_registry";

/** What a stored API key reads back as. The plaintext never leaves the server. */
export const SMS_API_KEY_MASK = "********";

/**
 * Shapes `GET/PATCH /api/v1/admin/settings/sms`. The API key is reported only as set/unset plus a
 * fixed mask; the delivery-report URL (carrying the shop's derived token) is shown only while the
 * shop's own account is active and the provider pushes reports.
 */
export function toSmsSettings(input: {
    tenantId: bigint | number;
    config: ShopSmsConfig;
    activeAccount: SmsAccountSource;
    platformDriver: SmsDriver;
}) {
    const { config } = input;
    const providers = SHOP_SMS_DRIVERS.map((id) => {
        const metadata = createSmsProvider(id, false, { apiKey: "" }).metadata;
        return {
            id,
            name: metadata.name,
            supports_templates: metadata.supportsTemplates,
            supports_delivery_reports: metadata.supportsDeliveryReports,
        };
    });
    const pushesReports = providers.find((p) => p.id === config.driver)?.supports_delivery_reports ?? false;
    return {
        driver: config.driver,
        api_key: config.apiKey ? SMS_API_KEY_MASK : "",
        api_key_set: config.apiKey !== null,
        from_number: config.fromNumber,
        template_otp: config.templateOtp,
        active_account: input.activeAccount,
        platform_driver: input.platformDriver,
        webhook_url:
            input.activeAccount === "shop" && config.driver && pushesReports
                ? shopWebhookUrl(input.tenantId, config.driver)
                : null,
        providers,
    };
}

/** Shapes the "send test SMS" outcome — a diagnostic, so provider errors are data, not HTTP errors. */
export function toSmsTestResult(input: {
    to: string;
    account: SmsAccountSource;
    driver: SmsDriver;
    result: SmsSendResult | null;
    error: { kind: SmsErrorKind; message: string; providerStatus: string | null } | null;
    credit: SmsCredit | null;
}) {
    return {
        ok: input.error === null,
        to_masked: maskRecipient(input.to),
        account: input.account,
        provider: input.driver,
        message_id: input.result?.messageId ?? null,
        status: input.result?.status ?? null,
        provider_status: input.result?.providerStatus ?? input.error?.providerStatus ?? null,
        cost: input.result?.cost ?? null,
        error: input.error
            ? { kind: input.error.kind, message: input.error.message, provider_status: input.error.providerStatus }
            : null,
        credit: input.credit ? { amount: input.credit.amount, unit: input.credit.unit } : null,
    };
}
