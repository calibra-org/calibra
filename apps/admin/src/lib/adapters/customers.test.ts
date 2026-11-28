import type { AdminSchemas } from "@calibra/sdk";
import { describe, expect, it } from "vitest";

import { formatCountry } from "#/lib/format";

import { toAdminCustomer } from "./customers";

type SdkAdminCustomer = AdminSchemas["schemas"]["AdminCustomer"];

function sdkCustomer(overrides: Partial<SdkAdminCustomer> = {}): SdkAdminCustomer {
    return {
        id: "7",
        user_id: null,
        first_name: "Sara",
        last_name: "Ahmadi",
        phone: null,
        country_default: "IR",
        is_paying_customer: false,
        status: "active",
        acquisition_channel: "instagram",
        ...overrides,
    } as SdkAdminCustomer;
}

describe("toAdminCustomer country vs acquisition channel", () => {
    it("maps country_default to countryDefault and keeps the channel separate", () => {
        const customer = toAdminCustomer(sdkCustomer());
        expect(customer.countryDefault).toBe("IR");
        expect(customer.acquisitionChannel).toBe("instagram");
    });

    it("uppercases a lowercase country code", () => {
        expect(toAdminCustomer(sdkCustomer({ country_default: "de" })).countryDefault).toBe("DE");
    });

    it("returns null for an empty country code instead of leaking the channel", () => {
        const customer = toAdminCustomer(sdkCustomer({ country_default: "" }));
        expect(customer.countryDefault).toBeNull();
        expect(customer.acquisitionChannel).toBe("instagram");
    });
});

describe("formatCountry", () => {
    it.each([
        ["IR", "en", "Iran"],
        ["us", "en", "United States"],
        ["DE", "fa", "آلمان"],
    ] as const)("renders %s in %s as %s", (code, locale, expected) => {
        expect(formatCountry(code, locale)).toBe(expected);
    });

    it.each([null, undefined, "", "   "])("returns null for %j", (code) => {
        expect(formatCountry(code, "en")).toBeNull();
    });

    it("never renders an acquisition-channel value as a country name", () => {
        expect(formatCountry("instagram", "en")).not.toBe("Iran");
    });
});
