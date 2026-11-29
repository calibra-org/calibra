import encryption from "@adonisjs/core/services/encryption";
import logger from "@adonisjs/core/services/logger";
import { createHmac, timingSafeEqual } from "node:crypto";

import type { SmsProvider } from "#services/messaging/contracts";
import {
    activeSmsDriver,
    createSmsProvider,
    isShopSmsDriver,
    type ShopSmsDriver,
    type SmsDriver,
    smsProvider,
} from "#services/messaging/sms_registry";
import SettingsService from "#services/settings_service";
import { maybeTenantId } from "#services/tenant_context";
import env from "#start/env";

/** Settings storage group + keys of a shop's SMS account. */
export const SMS_SETTINGS_GROUP = "sms";
export const SMS_SETTING_KEYS = {
    driver: "driver",
    apiKey: "api_key",
    fromNumber: "from_number",
    templateOtp: "template_otp",
} as const;

/** Which credentials sent a delivery (`message_deliveries.sms_account`). */
export type SmsAccountSource = "platform" | "shop";

/** A shop's own SMS account as stored (API key decrypted). Empty strings mean "unset". */
export interface ShopSmsConfig {
    driver: ShopSmsDriver | null;
    apiKey: string | null;
    fromNumber: string;
    templateOtp: string;
}

/** The account a send resolves to: provider instance + sender line + OTP template name. */
export interface ResolvedSmsAccount {
    source: SmsAccountSource;
    driver: SmsDriver;
    provider: SmsProvider;
    from: string | null;
    templateOtp: string | null;
}

function trimmed(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

/**
 * Decrypt a stored API key. Keys are written with the app's `encryption` service (chacha20 keyed
 * by `APP_KEY`, the same mechanism that protects `message_deliveries.secret_payload`); a value that
 * no longer decrypts (rotated `APP_KEY`, tampering) is treated as unset so sends fall back to the
 * platform account instead of failing with a garbage key.
 */
export function decryptApiKey(stored: unknown): string | null {
    if (typeof stored !== "string" || stored.length === 0) return null;
    const value = encryption.decrypt<string>(stored);
    if (typeof value !== "string" || value.length === 0) {
        logger.warn({ tenant_id: maybeTenantId()?.toString() ?? null }, "shop SMS api key could not be decrypted");
        return null;
    }
    return value;
}

export function encryptApiKey(plain: string): string {
    return encryption.encrypt(plain);
}

/** The active shop's stored SMS account (tenant context required). */
export async function readShopSmsConfig(): Promise<ShopSmsConfig> {
    const values = await new SettingsService().all(SMS_SETTINGS_GROUP);
    const driver = values[SMS_SETTING_KEYS.driver];
    return {
        driver: isShopSmsDriver(driver) ? driver : null,
        apiKey: decryptApiKey(values[SMS_SETTING_KEYS.apiKey]),
        fromNumber: trimmed(values[SMS_SETTING_KEYS.fromNumber]),
        templateOtp: trimmed(values[SMS_SETTING_KEYS.templateOtp]),
    };
}

/**
 * Resolve the credentials for the active shop. A shop with its own provider + API key sends
 * through that account, from its own line (or the provider's default line) with its own template —
 * never the platform's `SMS_FROM` / `SMS_TEMPLATE_OTP`, which belong to a different account.
 * Otherwise the platform account (`SMS_DRIVER` + `SMS_API_KEY`) is used, with the shop's line and
 * template overriding the env defaults. Off tenant context it is always the platform account.
 */
export async function resolveSmsAccount(): Promise<ResolvedSmsAccount> {
    const platformFrom = env.get("SMS_FROM")?.trim() || null;
    const platformTemplate = env.get("SMS_TEMPLATE_OTP")?.trim() || null;
    if (maybeTenantId() === null) {
        return {
            source: "platform",
            driver: activeSmsDriver(),
            provider: smsProvider(),
            from: platformFrom,
            templateOtp: platformTemplate,
        };
    }
    const shop = await readShopSmsConfig();
    if (shop.driver && shop.apiKey) {
        return {
            source: "shop",
            driver: shop.driver,
            provider: createSmsProvider(shop.driver, undefined, { apiKey: shop.apiKey }),
            from: shop.fromNumber || null,
            templateOtp: shop.templateOtp || null,
        };
    }
    return {
        source: "platform",
        driver: activeSmsDriver(),
        provider: smsProvider(),
        from: shop.fromNumber || platformFrom,
        templateOtp: shop.templateOtp || platformTemplate,
    };
}

const TOKEN_RE = /^s([1-9][0-9]{0,18})\.([A-Za-z0-9_-]{22,64})$/;

function tokenSignature(tenantId: bigint | number): string {
    return createHmac("sha256", env.get("APP_KEY")).update(`sms-delivery-report:${tenantId}`).digest("base64url").slice(0, 32);
}

/**
 * Per-shop delivery-report token: `s<tenantId>.<HMAC(APP_KEY)>`. Derived, not stored, so there is
 * nothing to leak from the settings table and nothing to provision; it rotates with `APP_KEY`.
 * Shops that bring their own provider account paste the URL carrying it into their provider panel.
 */
export function shopWebhookToken(tenantId: bigint | number): string {
    return `s${tenantId}.${tokenSignature(tenantId)}`;
}

/** The tenant a per-shop delivery-report token was minted for, or `null` when it is not one / forged. */
export function tenantFromWebhookToken(token: unknown): number | null {
    if (typeof token !== "string") return null;
    const match = TOKEN_RE.exec(token);
    if (!match) return null;
    const tenantId = Number(match[1]);
    if (!Number.isSafeInteger(tenantId)) return null;
    const expected = Buffer.from(tokenSignature(tenantId));
    const given = Buffer.from(match[2]);
    return expected.length === given.length && timingSafeEqual(expected, given) ? tenantId : null;
}

/** Public base the provider panels call back into. */
export function apiPublicBase(): string {
    return (env.get("API_PUBLIC_URL") ?? `http://127.0.0.1:${env.get("PORT")}`).replace(/\/+$/, "");
}

/** Delivery-report URL for a shop-owned account. */
export function shopWebhookUrl(tenantId: bigint | number, driver: ShopSmsDriver): string {
    return `${apiPublicBase()}/api/v1/webhooks/sms/${driver}?token=${encodeURIComponent(shopWebhookToken(tenantId))}`;
}
