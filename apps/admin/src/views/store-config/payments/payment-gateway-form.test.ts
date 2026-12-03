import { describe, expect, it, vi } from "vitest";

import type { AdminPaymentGateway } from "#/lib/types";

vi.mock("#/lib/i18n/navigation", () => ({ Link: () => null }));

const { isSandbox, settingKeys, toUpdate } = await import("./payment-gateway-detail-view");

const ZARINPAL: AdminPaymentGateway = {
    id: 3,
    code: "zarinpal" as AdminPaymentGateway["code"],
    title: { fa: "زرین‌پال", en: "ZarinPal" },
    description: { fa: "", en: "" },
    enabled: false,
    ordering: 0,
    supportsRefunds: true,
    implementationStatus: "live",
    devOnly: false,
    settingsSchema: [
        { key: "merchant_id", type: "secret", label: { fa: "مرچنت", en: "Merchant" } },
        { key: "sandbox", type: "boolean", label: { fa: "Sandbox", en: "Sandbox" }, default: false },
    ] as AdminPaymentGateway["settingsSchema"],
    settings: { merchant_id: "***", sandbox: "true" },
    callbackUrl: "https://shop.test/api/v1/payment/callback/zarinpal",
    offline: false,
};

describe("payment gateway form", () => {
    it("lists the provider's fields first", () => {
        expect(settingKeys(ZARINPAL)).toEqual(["merchant_id", "sandbox"]);
    });

    it("reads test mode from the saved setting or the schema default", () => {
        expect(isSandbox(ZARINPAL)).toBe(true);
        expect(isSandbox({ ...ZARINPAL, settings: {} })).toBe(false);
        expect(isSandbox(ZARINPAL, "false")).toBe(false);
    });

    it("sends only changed fields and never an empty secret (empty keeps the stored one)", () => {
        const values = { enabled: true, settings: { merchant_id: "", sandbox: "false" } };
        expect(toUpdate(ZARINPAL, values, { enabled: true, settings: { merchant_id: true, sandbox: true } })).toEqual({
            enabled: true,
            settings: { sandbox: "false" },
        });
        expect(toUpdate(ZARINPAL, values, {})).toEqual({});
    });
});
