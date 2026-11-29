import type { SmsProviderMetadata } from "#services/messaging/contracts";
import { type HttpProviderConfig, KavenegarSmsProvider } from "#services/messaging/providers/kavenegar_provider";

/**
 * Dev/test SMS driver. It is the real {@link KavenegarSmsProvider} pointed at the in-process mock
 * gateway (`/__mock/sms/v1`, see `#services/mock_sms/mock_sms_gateway`), so every OTP and
 * notification in development travels the same adapter → HTTP → delivery-report path a production
 * send does. Refused in production by `sms_registry.ts`.
 */
export class MockSmsProvider extends KavenegarSmsProvider {
    override readonly metadata: SmsProviderMetadata = {
        id: "mock",
        name: "Mock gateway (dev inbox)",
        production: false,
        supportsTemplates: true,
        supportsDeliveryReports: true,
        settings: [
            { key: "base_url", env: "SMS_MOCK_BASE_URL", label: "Mock gateway URL", secret: false, required: false },
            { key: "api_key", env: "SMS_API_KEY", label: "API key the mock accepts", secret: true, required: false },
        ],
    };

    constructor(config: HttpProviderConfig) {
        super(config);
    }
}
