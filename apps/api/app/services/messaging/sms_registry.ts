import app from "@adonisjs/core/services/app";

import type { SmsProvider } from "#services/messaging/contracts";
import { GhasedakSmsProvider } from "#services/messaging/providers/ghasedak_provider";
import type { HttpProviderConfig } from "#services/messaging/providers/kavenegar_provider";
import { KavenegarSmsProvider } from "#services/messaging/providers/kavenegar_provider";
import { LogSmsProvider } from "#services/messaging/providers/log_provider";
import { MockSmsProvider } from "#services/messaging/providers/mock_provider";
import { SmsIrSmsProvider } from "#services/messaging/providers/smsir_provider";
import env from "#start/env";

export type SmsDriver = "log" | "mock" | "kavenegar" | "smsir" | "ghasedak";

/** The key the mock gateway accepts when `SMS_API_KEY` is unset. */
export const MOCK_DEFAULT_API_KEY = "mock-api-key";

const DEFAULT_TIMEOUT_MS = 8000;

/** Where the mock driver reaches the in-process gateway. */
export function mockGatewayBaseUrl(): string {
    return env.get("SMS_MOCK_BASE_URL") ?? `http://127.0.0.1:${env.get("PORT")}/__mock/sms/v1`;
}

function httpConfig(defaultBaseUrl: string): HttpProviderConfig {
    return {
        apiKey: env.get("SMS_API_KEY") ?? "",
        baseUrl: env.get("SMS_BASE_URL") ?? defaultBaseUrl,
        timeoutMs: env.get("SMS_TIMEOUT_MS") ?? DEFAULT_TIMEOUT_MS,
    };
}

/**
 * Driver registry — **adding a provider is one line here** plus its adapter file. Each factory
 * receives nothing and reads its own env; the engine only ever talks to the {@link SmsProvider}
 * interface.
 */
const FACTORIES: Record<SmsDriver, () => SmsProvider> = {
    log: () => new LogSmsProvider(),
    mock: () =>
        new MockSmsProvider({
            apiKey: env.get("SMS_API_KEY") ?? MOCK_DEFAULT_API_KEY,
            baseUrl: mockGatewayBaseUrl(),
            timeoutMs: env.get("SMS_TIMEOUT_MS") ?? DEFAULT_TIMEOUT_MS,
        }),
    kavenegar: () => new KavenegarSmsProvider(httpConfig("https://api.kavenegar.com/v1")),
    smsir: () => new SmsIrSmsProvider(httpConfig("https://api.sms.ir/v1")),
    ghasedak: () => new GhasedakSmsProvider(httpConfig("https://api.ghasedak.me/v2")),
};

export const SMS_DRIVERS = Object.keys(FACTORIES) as SmsDriver[];

/** `SMS_DRIVER`, defaulting to `mock` outside production and `log` in production. */
export function activeSmsDriver(): SmsDriver {
    return env.get("SMS_DRIVER") ?? (app.inProduction ? "log" : "mock");
}

/**
 * Build a provider by driver id. Non-production drivers (`mock`) are refused in production so a
 * misconfigured deploy fails loudly instead of "sending" OTPs into a dev inbox.
 */
export function createSmsProvider(driver: SmsDriver, inProduction = app.inProduction): SmsProvider {
    const factory = FACTORIES[driver];
    if (!factory) throw new Error(`Unknown SMS driver "${driver}"`);
    const provider = factory();
    if (inProduction && !provider.metadata.production) {
        throw new Error(`SMS driver "${driver}" is not allowed in production`);
    }
    return provider;
}

let cached: { driver: SmsDriver; provider: SmsProvider } | null = null;

/** Process-wide provider for the active driver. */
export function smsProvider(): SmsProvider {
    const driver = activeSmsDriver();
    if (!cached || cached.driver !== driver) {
        cached = { driver, provider: createSmsProvider(driver) };
    }
    return cached.provider;
}
