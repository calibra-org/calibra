import { test } from "@japa/runner";

import { hashLinkToken, mintLinkToken, revealLinkToken, SALES_INVOICE_TOKEN_LENGTH } from "#services/sales_invoices/links";
import {
    deadlineText,
    salesInvoiceReminderSms,
    salesInvoiceSentSms,
    salesInvoiceShareMessage,
    type SalesInvoiceTextInput,
    shareUrls,
    smsLength,
} from "#services/sales_invoices/share_texts";

/**
 * The texts a document goes out with (`docs/invoices.md` §9.1, §9.2): Tehran deadlines in Persian,
 * the SMS part rule (UCS-2 70 / 67, GSM-7 160 / 153), the worst case the spec budgets for (a 30-letter
 * shop domain and a long name still fit three parts), the share links, and the link token itself.
 */

/** 2026-12-15 14:30 UTC is 18:00 in Tehran, 24 Azar 1405. */
const DEADLINE = "2026-12-15T14:30:00.000Z";

const input = (patch: Partial<SalesInvoiceTextInput> = {}): SalesInvoiceTextInput => ({
    locale: "fa",
    shopName: "ولتا",
    kind: "proforma",
    number: 1024,
    total: "۱۲٬۵۰۰٬۰۰۰ تومان",
    deadlineAt: DEADLINE,
    link: `https://volta.raayti.com/i/${"a".repeat(SALES_INVOICE_TOKEN_LENGTH)}`,
    ...patch,
});

test.group("Sales invoice texts", () => {
    test("deadline: Tehran time, Persian digits, minutes only off the hour", ({ assert }) => {
        assert.equal(deadlineText(DEADLINE, "fa"), "۲۴ آذر ساعت ۱۸");
        assert.equal(deadlineText("2026-12-15T15:00:00.000Z", "fa"), "۲۴ آذر ساعت ۱۸:۳۰");
        assert.equal(deadlineText(DEADLINE, "en"), "Dec 15, 18:00");
        assert.equal(deadlineText("not a date", "fa"), "");
    });

    test("the link SMS and the reminder name the document, the amount, the deadline and the link", ({ assert }) => {
        const sent = salesInvoiceSentSms(input());
        assert.equal(sent, `ولتا\nپیش‌فاکتور ۱۰۲۴ به مبلغ ۱۲٬۵۰۰٬۰۰۰ تومان\nمشاهده و پرداخت تا ۲۴ آذر ساعت ۱۸:\n${input().link}`);
        const reminder = salesInvoiceReminderSms(input({ kind: "invoice" }));
        assert.include(reminder, "یادآوری: فاکتور ۱۰۲۴");
        assert.isTrue(reminder.endsWith(input().link));
    });

    test("SMS parts: UCS-2 70 then 67 per part, GSM-7 160 then 153", ({ assert }) => {
        assert.deepEqual(smsLength("س".repeat(70)), { encoding: "ucs2", characters: 70, parts: 1 });
        assert.equal(smsLength("س".repeat(71)).parts, 2);
        assert.equal(smsLength("س".repeat(134)).parts, 2);
        assert.equal(smsLength("س".repeat(135)).parts, 3);
        assert.deepEqual(smsLength("a".repeat(160)), { encoding: "gsm7", characters: 160, parts: 1 });
        assert.equal(smsLength("a".repeat(161)).parts, 2);
        assert.equal(smsLength("a{").encoding, "ucs2", "extension-table characters are not counted as GSM-7");
    });

    test("worst case: a 30-letter domain, a long shop name and a big total stay within three parts", ({ assert }) => {
        const text = salesInvoiceSentSms(
            input({
                shopName: "فروشگاه لوازم خانگی بزرگ",
                kind: "invoice",
                number: 1_234_567,
                total: "۱۲۳٬۴۵۶٬۷۸۹٬۰۰۰ ریال",
                link: `https://${"x".repeat(30)}.ir/i/${"a".repeat(SALES_INVOICE_TOKEN_LENGTH)}`,
            }),
        );
        assert.isAtMost(smsLength(text).parts, 3);
    });

    test("the share message greets by first name; the share links aim at the buyer", ({ assert }) => {
        const message = salesInvoiceShareMessage({ ...input(), firstName: " علی " });
        assert.isTrue(message.startsWith("سلام علی عزیز، پیش‌فاکتور ولتا به مبلغ"));
        assert.isTrue(salesInvoiceShareMessage({ ...input(), firstName: null }).startsWith("سلام، "));

        const urls = shareUrls(message, input().link, "+989121234567");
        assert.isTrue(urls.whatsapp_url.startsWith("https://wa.me/989121234567?text="));
        assert.equal(decodeURIComponent(urls.whatsapp_url.split("?text=")[1]!), message);
        const telegram = new URL(urls.telegram_url);
        assert.equal(telegram.searchParams.get("url"), input().link);
        assert.notInclude(telegram.searchParams.get("text")!, input().link);
        assert.isTrue(shareUrls(message, input().link, null).whatsapp_url.startsWith("https://wa.me/?text="));
    });

    test("link tokens: 22 url-safe characters, stored as a sha256 and revealed from the ciphertext only", ({ assert }) => {
        const minted = mintLinkToken();
        assert.match(minted.token, /^[A-Za-z0-9_-]{22}$/);
        assert.deepEqual(minted.hash, hashLinkToken(minted.token));
        assert.equal(revealLinkToken(minted.ciphertext), minted.token);
        assert.isNull(revealLinkToken("garbage"));
        assert.isNull(revealLinkToken(null));
    });
});
