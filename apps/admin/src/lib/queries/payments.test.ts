import type { AdminSchemas } from "@calibra/sdk";
import { describe, expect, it } from "vitest";

import { toAdminPaymentGateway } from "./payments";

type SdkGateway = AdminSchemas["schemas"]["AdminPaymentGateway"];

function gateway(overrides: Partial<SdkGateway> = {}): SdkGateway {
    return {
        id: 8,
        code: "mock",
        enabled: true,
        ordering: 8,
        supports: { refunds: true },
        implementation_status: "live",
        settings: { merchant_id: "***", amount_unit: "toman", latency_ms: 0 },
        provider: {
            kind: "redirect",
            display_name: { fa: "درگاه آزمایشی", en: "Mock PSP (test)" },
            dev_only: true,
            amount_unit: "rial",
            capabilities: { refunds: true, partial_refunds: true, inquiry: true, webhook: true },
            settings_schema: [
                {
                    key: "amount_unit",
                    type: "select",
                    label: { fa: "واحد", en: "Unit" },
                    help: null,
                    required: false,
                    default: "rial",
                    options: [{ value: "rial", label: { fa: "ریال", en: "Rial" } }],
                },
            ],
        },
        ...overrides,
    };
}

describe("toAdminPaymentGateway", () => {
    it("uses the provider's display name, dev-only flag and settings schema", () => {
        const view = toAdminPaymentGateway(gateway());
        expect(view.title).toEqual({ fa: "درگاه آزمایشی", en: "Mock PSP (test)" });
        expect(view.devOnly).toBe(true);
        expect(view.settingsSchema.map((f) => f.key)).toEqual(["amount_unit"]);
        expect(view.settings).toEqual({ merchant_id: "***", amount_unit: "toman", latency_ms: "0" });
    });

    it("falls back to the known titles and an empty schema when the API sends no provider", () => {
        const view = toAdminPaymentGateway(gateway({ code: "cod", provider: null }));
        expect(view.title.en).toBe("Cash on Delivery");
        expect(view.devOnly).toBe(false);
        expect(view.settingsSchema).toEqual([]);
    });
});
