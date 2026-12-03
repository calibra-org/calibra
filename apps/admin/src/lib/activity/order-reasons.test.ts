import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { orderReason } from "./order-reasons";

const API = join(process.cwd(), "../api/app");

/** Every file that moves an order through the state machine with a reason. */
const SOURCES = [
    "services/order_finalizer.ts",
    "services/payment_service.ts",
    "services/refund_service.ts",
    "services/return_service.ts",
    "controllers/admin/orders_controller.ts",
    "controllers/checkout/pay_link_controller.ts",
    "controllers/account/orders_controller.ts",
];

/**
 * The reasons the API writes on `order_status_history`: string and template literals after
 * `reason:` that look like codes or the fixed English phrases. `${…}` holes become a sample value.
 */
function apiReasons(): string[] {
    const found = new Set<string>();
    for (const file of SOURCES) {
        const source = readFileSync(join(API, file), "utf8");
        for (const match of source.matchAll(/reason:\s*(?:[^,\n]*\?\s*)?(["`])([^"`\n]+)\1/g)) {
            const literal = (match[2] as string).replace(/\$\{[^}]+\}/g, (hole) => {
                if (/status/i.test(hole)) return "failed";
                return /tracking|number/i.test(hole) ? "1004" : "cod";
            });
            if (
                /^(payment|checkout|pay_link)[._]|^payment_verified$|^(Marked shipped|Shipped — |Refund #|Return #|Cancelled by customer)/.test(
                    literal,
                )
            ) {
                found.add(literal);
            }
        }
    }
    return [...found];
}

describe("orderReason", () => {
    it("knows every reason code the API writes", () => {
        const reasons = apiReasons();
        expect(reasons.length).toBeGreaterThan(5);
        for (const reason of reasons) {
            /** A customer's typed cancellation reason reads as their text; everything else is a known sentence. */
            expect(orderReason(reason, false)?.kind, reason).not.toBe("unknown");
        }
    });

    it("names the gateway in payment reasons", () => {
        expect(orderReason("payment.zarinpal.received", false)).toEqual({
            kind: "known",
            key: "paymentReceived",
            values: { gateway: "zarinpal" },
        });
        expect(orderReason("payment.zibal.reconcile_failed", false)).toMatchObject({ key: "paymentReconciled" });
    });

    it("keeps the tracking code and refund number", () => {
        expect(orderReason("Shipped — TPX-9", false)).toEqual({
            kind: "known",
            key: "shippedWithCode",
            values: { code: "TPX-9" },
        });
        expect(orderReason("Refund #1004", false)).toEqual({ kind: "known", key: "refundNumbered", values: { number: "1004" } });
    });

    it("never shows an unknown code raw, but shows a person's typed reason", () => {
        expect(orderReason("payment.zarinpal.something_new", false)).toEqual({
            kind: "unknown",
            code: "payment.zarinpal.something_new",
        });
        expect(orderReason("stock.released", true)).toEqual({ kind: "unknown", code: "stock.released" });
        expect(orderReason("مشتری پشیمان شد", true)).toEqual({ kind: "text", text: "مشتری پشیمان شد" });
        expect(orderReason("Something happened", false)).toEqual({ kind: "unknown", code: "Something happened" });
        expect(orderReason("Cancelled by customer: too slow", true)).toEqual({ kind: "text", text: "too slow" });
        expect(orderReason(null, true)).toBeNull();
        expect(orderReason("  ", true)).toBeNull();
    });
});
