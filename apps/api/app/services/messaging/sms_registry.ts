import app from "@adonisjs/core/services/app";

import type { SmsProvider } from "#services/messaging/contracts";
import { GhasedakSmsProvider } from "#services/messaging/providers/ghasedak_provider";
import { KavenegarSmsProvider } from "#services/messaging/providers/kavenegar_provider";
import type { HttpProviderConfig } from "#services/messaging/providers/kavenegar_provider";
import { LogSmsProvider } from "#services/messaging/providers/log_provider";
import { MockSmsProvider } from "#services/messaging/providers/mock_provider";
import { SmsIrSmsProvider } from "#services/messaging/providers/smsir_provider";
import env from "#start/env";

export type SmsDriver = "log" | "mock" | "kavenegar" | "smsir" | "ghasedak";

/** The key the mock gateway accepts when `SMS_API_KEY` is unset. */
export const MOCK_DEFAULT_API_KEY = "mock-api-key";

const DEFAULT_TIMEOUT_MS = 8000;

/** Official API roots. `SMS_BASE_URL` overrides them for the platform account only. */
export const DEFAULT_BASE_URLS = {
    kavenegar: "https://api.kavenegar.com/v1",
    smsir: "https://api.sms.ir/v1",
    ghasedak: "https://gateway.ghasedak.me/rest/api/v1/WebService",
} as const;

/** Where the mock driver reaches the in-process gateway. */
export function mockGatewayBaseUrl(): string {
    return env.get("SMS_MOCK_BASE_URL") ?? `http://127.0.0.1:${env.get("PORT")}/__mock/sms/v1`;
}

/** Credentials a provider instance is built with — a shop's own account. Omitted = platform env. */
export interface SmsCredentials {
    apiKey: string;
    baseUrl?: string | null;
}

function httpConfig(defaultBaseUrl: string, credentials?: SmsCredentials): HttpProviderConfig {
    const timeoutMs = env.get("SMS_TIMEOUT_MS") ?? DEFAULT_TIMEOUT_MS;
    if (credentials) return { apiKey: credentials.apiKey, baseUrl: credentials.baseUrl || defaultBaseUrl, timeoutMs };
    return { apiKey: env.get("SMS_API_KEY") ?? "", baseUrl: env.get("SMS_BASE_URL") ?? defaultBaseUrl, timeoutMs };
}

/**
 * Driver registry — **adding a provider is one line here** plus its adapter file. A factory gets
 * explicit {@link SmsCredentials} for a shop-owned account, or nothing to read the platform env;
 * the engine only ever talks to the {@link SmsProvider} interface.
 */
const FACTORIES: Record<SmsDriver, (credentials?: SmsCredentials) => SmsProvider> = {
    log: () => new LogSmsProvider(),
    mock: (credentials) =>
        new MockSmsProvider({
            apiKey: credentials?.apiKey || (env.get("SMS_API_KEY") ?? MOCK_DEFAULT_API_KEY),
            baseUrl: mockGatewayBaseUrl(),
            timeoutMs: env.get("SMS_TIMEOUT_MS") ?? DEFAULT_TIMEOUT_MS,
        }),
    kavenegar: (credentials) => new KavenegarSmsProvider(httpConfig(DEFAULT_BASE_URLS.kavenegar, credentials)),
    smsir: (credentials) => new SmsIrSmsProvider(httpConfig(DEFAULT_BASE_URLS.smsir, credentials)),
    ghasedak: (credentials) => new GhasedakSmsProvider(httpConfig(DEFAULT_BASE_URLS.ghasedak, credentials)),
};

export const SMS_DRIVERS = Object.keys(FACTORIES) as SmsDriver[];

/** Real gateways a shop may connect its own account to (never `log` / `mock`). */
export const SHOP_SMS_DRIVERS = ["kavenegar", "smsir", "ghasedak"] as const;
export type ShopSmsDriver = (typeof SHOP_SMS_DRIVERS)[number];

export function isShopSmsDriver(value: unknown): value is ShopSmsDriver {
    return typeof value === "string" && (SHOP_SMS_DRIVERS as readonly string[]).includes(value);
}

/** `SMS_DRIVER`, defaulting to `mock` outside production and `log` in production. */
export function activeSmsDriver(): SmsDriver {
    return env.get("SMS_DRIVER") ?? (app.inProduction ? "log" : "mock");
}

/**
 * Build a provider by driver id. Non-production drivers (`mock`) are refused in production so a
 * misconfigured deploy fails loudly instead of "sending" OTPs into a dev inbox.
 */
export function createSmsProvider(driver: SmsDriver, inProduction = app.inProduction, credentials?: SmsCredentials): SmsProvider {
    const factory = FACTORIES[driver];
    if (!factory) throw new Error(`Unknown SMS driver "${driver}"`);
    const provider = factory(credentials);
    if (inProduction && !provider.metadata.production) {
        throw new Error(`SMS driver "${driver}" is not allowed in production`);
    }
    return provider;
}

let cached: { driver: SmsDriver; provider: SmsProvider } | null = null;

/** Process-wide provider for the platform account (`SMS_DRIVER` + `SMS_API_KEY`). */
export function smsProvider(): SmsProvider {
    const driver = activeSmsDriver();
    if (!cached || cached.driver !== driver) {
        cached = { driver, provider: createSmsProvider(driver) };
    }
    return cached.provider;
}
