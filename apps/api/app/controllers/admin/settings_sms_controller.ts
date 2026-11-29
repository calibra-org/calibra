import type { HttpContext } from "@adonisjs/core/http";

import { BusinessRuleException } from "#exceptions/domain_exceptions";
import { recordAudit } from "#services/admin_audit_log_service";
import { type SmsCredit, type SmsErrorKind, SmsProviderError, type SmsSendResult } from "#services/messaging/contracts";
import { maskRecipient, normalizeIranianMobile } from "#services/messaging/phone";
import { shopIdentity } from "#services/messaging/shop_urls";
import {
    encryptApiKey,
    readShopSmsConfig,
    resolveSmsAccount,
    SMS_SETTING_KEYS,
    SMS_SETTINGS_GROUP,
} from "#services/messaging/sms_account";
import { activeSmsDriver } from "#services/messaging/sms_registry";
import SettingsService from "#services/settings_service";
import { currentTenantId } from "#services/tenant_context";
import { SMS_API_KEY_MASK, toSmsSettings, toSmsTestResult } from "#transformers/sms_settings_transformer";
import { adminSmsSettingsUpdateValidator, adminSmsTestValidator } from "#validators/admin/sms_settings_validator";

/**
 * `GET/PATCH /api/v1/admin/settings/sms` + `POST /api/v1/admin/settings/sms/test` — the shop's own
 * SMS account (provider, API key, sender line, OTP template). Unset → the platform account is used.
 *
 * The API key is encrypted at rest with the app `encryption` service (see `sms_account.ts`) and
 * never read back — the response carries a fixed mask, and a PATCH echoing the mask leaves the key
 * alone (same posture as the payment gateway secrets). Same-value PATCH is a no-op with no audit row.
 */
export default class AdminSettingsSmsController {
    private settings = new SettingsService();

    async show() {
        return { data: await this.view() };
    }

    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(adminSmsSettingsUpdateValidator);
        const before = await readShopSmsConfig();

        let driver = before.driver;
        if (payload.driver !== undefined) driver = payload.driver;
        let apiKey = before.apiKey;
        let apiKeyChanged = false;
        if (payload.driver === null) {
            apiKeyChanged = apiKey !== null;
            apiKey = null;
        } else if (payload.api_key !== undefined && payload.api_key !== SMS_API_KEY_MASK) {
            const next = payload.api_key && payload.api_key.length > 0 ? payload.api_key : null;
            apiKeyChanged = next !== apiKey;
            apiKey = next;
        }
        if (driver && !apiKey) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.sms.api_key_required", {}, "Enter the provider API key to use your own SMS account."),
                "sms_api_key_required",
            );
        }

        const changed: Record<string, unknown> = {};
        if (driver !== before.driver) {
            await this.settings.set(SMS_SETTINGS_GROUP, SMS_SETTING_KEYS.driver, driver ?? "", "string");
            changed.driver = driver;
        }
        if (apiKeyChanged) {
            await this.settings.set(SMS_SETTINGS_GROUP, SMS_SETTING_KEYS.apiKey, apiKey ? encryptApiKey(apiKey) : "", "string");
            changed.api_key = apiKey ? "[changed]" : "[cleared]";
        }
        const fromNumber = payload.from_number === undefined ? undefined : (payload.from_number ?? "");
        if (fromNumber !== undefined && fromNumber !== before.fromNumber) {
            await this.settings.set(SMS_SETTINGS_GROUP, SMS_SETTING_KEYS.fromNumber, fromNumber, "string");
            changed.from_number = fromNumber;
        }
        const templateOtp = payload.template_otp === undefined ? undefined : (payload.template_otp ?? "");
        if (templateOtp !== undefined && templateOtp !== before.templateOtp) {
            await this.settings.set(SMS_SETTINGS_GROUP, SMS_SETTING_KEYS.templateOtp, templateOtp, "string");
            changed.template_otp = templateOtp;
        }

        if (Object.keys(changed).length > 0) {
            await recordAudit({ ctx, action: "settings.sms.patch", entityKind: "settings", entityId: null, payload: changed });
        }
        return { data: await this.view() };
    }

    /**
     * Send one free-text SMS to the number the operator typed, through whichever account the shop
     * resolves to right now (saved settings), and report the provider's verdict verbatim. Runs
     * synchronously (no outbox row) because the point is the immediate answer; rate-limited per
     * shop (`smsTestLimiter`) and audited with the masked number.
     */
    async test(ctx: HttpContext) {
        const { to } = await ctx.request.validateUsing(adminSmsTestValidator);
        const phone = normalizeIranianMobile(to);
        if (!phone) {
            throw new BusinessRuleException(
                ctx.i18n.t("messages.errors.sms.invalid_phone", {}, "Enter a valid Iranian mobile number."),
                "sms_invalid_phone",
            );
        }
        const account = await resolveSmsAccount();
        const shop = await shopIdentity(currentTenantId());
        const text =
            ctx.i18n.locale === "en"
                ? `${shop.name}: test message — your SMS settings work.`
                : `${shop.name}: پیامک آزمایشی — تنظیمات پیامک شما درست کار می‌کند.`;

        let result: SmsSendResult | null = null;
        let error: { kind: SmsErrorKind; message: string; providerStatus: string | null } | null = null;
        try {
            result = await account.provider.sendText({ to: phone, from: account.from, text });
        } catch (err) {
            error =
                err instanceof SmsProviderError
                    ? { kind: err.kind, message: err.message, providerStatus: err.providerStatus ?? null }
                    : { kind: "unknown", message: (err as Error)?.message ?? "send failed", providerStatus: null };
        }
        let credit: SmsCredit | null = null;
        if (account.provider.getCredit) {
            try {
                credit = await account.provider.getCredit();
            } catch {
                credit = null;
            }
        }

        await recordAudit({
            ctx,
            action: "settings.sms.test",
            entityKind: "settings",
            entityId: null,
            payload: { to: maskRecipient(phone), account: account.source, provider: account.driver, ok: error === null },
        });
        return { data: toSmsTestResult({ to: phone, account: account.source, driver: account.driver, result, error, credit }) };
    }

    private async view() {
        const [config, account] = await Promise.all([readShopSmsConfig(), resolveSmsAccount()]);
        return toSmsSettings({
            tenantId: currentTenantId(),
            config,
            activeAccount: account.source,
            platformDriver: activeSmsDriver(),
        });
    }
}
