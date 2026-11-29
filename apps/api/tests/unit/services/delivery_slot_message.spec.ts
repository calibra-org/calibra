import { test } from "@japa/runner";

import { deliveryText, TEMPLATES } from "#services/messaging/templates";

const params = { order_number: "1042", total: "۱۲۰٬۰۰۰ تومان", delivery_date: "2026-12-06", delivery_window: "17:00-22:00" };

test.group("order messages — delivery slot", () => {
    test("Persian renders the Jalali date with Persian digits", ({ assert }) => {
        const text = deliveryText({ locale: "fa", params });
        assert.include(text, "آذر");
        assert.include(text, "۱۵");
        assert.include(text, "ساعت ۱۷:۰۰ تا ۲۲:۰۰");
    });

    test("English renders the Gregorian date and window", ({ assert }) => {
        assert.equal(deliveryText({ locale: "en", params }), "Sunday, Dec 6, 17:00–22:00");
    });

    test("no slot → nothing, and the order-placed SMS stays as before", ({ assert }) => {
        const bare = { order_number: "1042", total: "x" };
        assert.equal(deliveryText({ locale: "fa", params: bare }), "");
        const sms = TEMPLATES.order_placed.smsText!({ locale: "en", shopName: "Volta", params: bare, secret: {} });
        assert.notInclude(sms, "Delivery");
        const withSlot = TEMPLATES.order_placed.smsText!({ locale: "en", shopName: "Volta", params, secret: {} });
        assert.include(withSlot, "Delivery: Sunday, Dec 6, 17:00–22:00");
    });
});
