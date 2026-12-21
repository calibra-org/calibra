import { afterEach, describe, expect, it } from "vitest";

import { isReportableError, registerSupportReporter, supportReporter } from "./report";

const withCode = (code: string) => ({ body: { errors: [{ code }] } });

/** Which error toasts offer «گزارش به پشتیبانی» (`docs/support.md` §2 "Error toasts"). */
describe("isReportableError", () => {
    it.each([500, 502, 503])("reports any %i", (status) => {
        expect(isReportableError(status, withCode("E_VALIDATION"))).toBe(true);
    });

    it.each([401, 403, 404, 409, 422, 429])("never reports %i (the panel explains it)", (status) => {
        expect(isReportableError(status, {})).toBe(false);
    });

    it("reports another 4xx unless its code is one the panel already explains", () => {
        expect(isReportableError(400, {})).toBe(true);
        expect(isReportableError(400, withCode("E_PAYMENT_GATEWAY_DOWN"))).toBe(true);
        expect(isReportableError(400, withCode("E_COUPON_EXPIRED"))).toBe(false);
        expect(isReportableError(400, withCode("E_VALIDATION"))).toBe(false);
    });

    it("never reports a call that did not reach the server", () => {
        expect(isReportableError(undefined, {})).toBe(false);
        expect(isReportableError(0, {})).toBe(false);
    });
});

describe("support reporter registry", () => {
    afterEach(() => registerSupportReporter(null));

    it("holds what the shop shell registers until it unmounts", () => {
        expect(supportReporter()).toBeNull();
        const reporter = { label: "Report", open: () => undefined, openEntry: () => undefined };
        registerSupportReporter(reporter);
        expect(supportReporter()).toBe(reporter);
        registerSupportReporter(null);
        expect(supportReporter()).toBeNull();
    });
});
