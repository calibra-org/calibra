import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    amountReceived,
    attemptDisplayStatus,
    isAwaitingOfflinePayment,
    normalisePaymentStatus,
    ORDER_PAYMENT_STATUSES,
    type OrderPaymentStatus,
    paymentStatusTone,
} from "#/lib/payment-status";

import en from "../../messages/en.json";
import fa from "../../messages/fa.json";

import { PaymentStatusBadge } from "./PaymentStatusBadge";

/**
 * Regression guard for the cash-on-delivery bug: an offline order awaiting collection rendered as
 * «پرداخت‌شده» because the admin read a `verified` attempt as payment. The badge must come from the
 * server's `payment_status` alone, and only `paid` may be green.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(status: OrderPaymentStatus, locale: "fa" | "en", variant?: "full" | "short") {
    act(() => {
        root.render(
            <NextIntlClientProvider locale={locale} messages={locale === "fa" ? fa : en} timeZone="Asia/Tehran">
                <PaymentStatusBadge status={status} variant={variant} />
            </NextIntlClientProvider>,
        );
    });
    return container.textContent ?? "";
}

describe("PaymentStatusBadge", () => {
    it.each([
        ["awaiting_collection", "fa", "در انتظار دریافت وجه (پرداخت در محل)"],
        ["awaiting_transfer", "fa", "در انتظار تأیید واریز (کارت‌به‌کارت)"],
        ["paid", "fa", "پرداخت‌شده"],
        ["partially_refunded", "fa", "بخشی بازگشت داده شده"],
        ["awaiting_collection", "en", "Awaiting collection (cash on delivery)"],
        ["paid", "en", "Paid"],
    ] as const)("%s in %s reads %s", (status, locale, label) => {
        expect(render(status, locale)).toBe(label);
    });

    it("awaiting collection never reads as paid", () => {
        expect(render("awaiting_collection", "fa")).not.toContain(fa.PaymentStatus.label.paid);
        expect(render("awaiting_collection", "fa", "short")).toBe("در انتظار دریافت وجه");
    });

    it("has a full and a short label for every status in both locales", () => {
        for (const messages of [fa, en]) {
            for (const status of ORDER_PAYMENT_STATUSES) {
                expect(messages.PaymentStatus.label[status]).toBeTruthy();
                expect(messages.PaymentStatus.short[status]).toBeTruthy();
            }
        }
    });
});

describe("payment-status mapping", () => {
    it("only paid is green; every awaiting state is amber", () => {
        const green = ORDER_PAYMENT_STATUSES.filter((status) => paymentStatusTone(status) === "success");
        expect(green).toEqual(["paid"]);
        expect(paymentStatusTone("awaiting_collection")).toBe("warning");
        expect(paymentStatusTone("awaiting_transfer")).toBe("warning");
        expect(paymentStatusTone("awaiting_payment")).toBe("warning");
        expect(paymentStatusTone("failed")).toBe("danger");
    });

    it("an unknown or missing wire value is never treated as paid", () => {
        expect(normalisePaymentStatus(undefined)).toBe("awaiting_payment");
        expect(normalisePaymentStatus("verified")).toBe("awaiting_payment");
        expect(normalisePaymentStatus("awaiting_collection")).toBe("awaiting_collection");
    });

    it("mark-received is offered only for offline payments still awaited", () => {
        const offered = ORDER_PAYMENT_STATUSES.filter(isAwaitingOfflinePayment);
        expect(offered).toEqual(["awaiting_collection", "awaiting_transfer"]);
    });

    it("an offline gateway's verified attempt reads as accepted, a PSP's as verified", () => {
        expect(attemptDisplayStatus({ status: "verified", gateway_code: "cod" })).toBe("accepted");
        expect(attemptDisplayStatus({ status: "verified", gateway_code: "bank_transfer" })).toBe("accepted");
        expect(attemptDisplayStatus({ status: "verified", gateway_code: "mock" })).toBe("verified");
        expect(attemptDisplayStatus({ status: "failed", gateway_code: "cod" })).toBe("failed");
        expect(fa.Orders.detail.paymentsCard.status.accepted).not.toBe(fa.Orders.detail.paymentsCard.status.verified);
    });

    it("received amount follows the status, not the attempts", () => {
        expect(amountReceived({ paymentStatus: "awaiting_collection", grandTotal: 500 })).toBe(0);
        expect(amountReceived({ paymentStatus: "paid", grandTotal: 500 })).toBe(500);
        expect(amountReceived({ paymentStatus: "partially_refunded", grandTotal: 500 })).toBe(500);
        expect(amountReceived({ paymentStatus: "failed", grandTotal: 500 })).toBe(0);
    });
});
