import { describe, expect, it } from "vitest";

import { formatPhone, phoneHref, resolveCustomerDisplay } from "./customer-display";

const labels = { guest: "Guest", unnamed: "Unnamed customer" };

describe("resolveCustomerDisplay", () => {
    it("prefers the customer's own full name", () => {
        const display = resolveCustomerDisplay(
            { isGuest: false, firstName: " Sara ", lastName: "T", recipientName: "Other", phone: "09121234567" },
            "en",
            labels,
        );
        expect(display).toEqual({ text: "Sara T", source: "name", ltr: false });
    });

    it("falls back to the order recipient when the customer has no name", () => {
        const display = resolveCustomerDisplay(
            { isGuest: false, firstName: "", lastName: "", recipientName: "محمد علی شهبازی", phone: "+989364521753" },
            "fa",
            labels,
        );
        expect(display.source).toBe("recipient");
        expect(display.text).toBe("محمد علی شهبازی");
    });

    it("shows the formatted phone, left-to-right, for an SMS-code shopper with no name", () => {
        const display = resolveCustomerDisplay({ isGuest: false, phone: "+989364521753", email: "a@b.c" }, "en", labels);
        expect(display).toEqual({ text: "0936 452 1753", source: "phone", ltr: true });
    });

    it("uses the email after the phone", () => {
        expect(resolveCustomerDisplay({ isGuest: false, email: "a@b.c" }, "en", labels)).toEqual({
            text: "a@b.c",
            source: "email",
            ltr: true,
        });
    });

    it("never calls a linked customer a guest", () => {
        expect(resolveCustomerDisplay({ isGuest: false }, "en", labels).text).toBe("Unnamed customer");
    });

    it("calls only a guest checkout with no contact a guest", () => {
        expect(resolveCustomerDisplay({ isGuest: true }, "en", labels)).toEqual({ text: "Guest", source: "guest", ltr: false });
        expect(resolveCustomerDisplay({ isGuest: true, recipientName: "Ali" }, "en", labels).text).toBe("Ali");
    });
});

describe("formatPhone", () => {
    it.each([
        ["+989364521753", "0936 452 1753"],
        ["00989364521753", "0936 452 1753"],
        ["09364521753", "0936 452 1753"],
        ["9364521753", "0936 452 1753"],
        ["0936-452-1753", "0936 452 1753"],
    ])("normalises the Iranian mobile %s", (raw, expected) => {
        expect(formatPhone(raw, "en")).toBe(expected);
    });

    it("leaves other numbers as typed", () => {
        expect(formatPhone(" +44 20 7946 0958 ", "en")).toBe("+44 20 7946 0958");
    });

    it("uses Persian digits under fa", () => {
        expect(formatPhone("09364521753", "fa")).toBe("۰۹۳۶ ۴۵۲ ۱۷۵۳");
    });

    it("builds a tel: link from the stored value", () => {
        expect(phoneHref("+98 936 452 1753")).toBe("tel:+989364521753");
    });
});
