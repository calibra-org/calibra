/**
 * The words a document goes out with (`docs/invoices.md` §9.1, §9.2): the link SMS, the reminder SMS
 * and the share text the dashboard's WhatsApp, Telegram, system-share and copy buttons use. Built in
 * the API so every client says the same, and pure (no clock, no database), so the messaging template,
 * the send sheet's preview and the unit tests render exactly the same characters.
 */

export type ShareLocale = "fa" | "en";

/** What every text names. `total` is already formatted with the shop's currency label. */
export interface SalesInvoiceTextInput {
    locale: ShareLocale;
    shopName: string;
    kind: "proforma" | "invoice";
    /** The document number as stored; written in Persian digits for `fa`. */
    number: number | string;
    total: string;
    /** The end of the validity window (ISO 8601). */
    deadlineAt: string;
    link: string;
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** ASCII digits → Persian. */
export function persianDigits(value: string): string {
    return value.replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)]!);
}

/** «پیش‌فاکتور» / «فاکتور» (Proforma / Invoice). */
export function kindLabel(kind: "proforma" | "invoice", locale: ShareLocale): string {
    if (locale === "en") return kind === "proforma" ? "Proforma" : "Invoice";
    return kind === "proforma" ? "پیش‌فاکتور" : "فاکتور";
}

function numberText(number: number | string, locale: ShareLocale): string {
    const text = String(number);
    return locale === "fa" ? persianDigits(text) : text;
}

/**
 * The deadline in Tehran time: «۲۵ آذر ساعت ۱۸» (minutes only when not on the hour, «ساعت ۱۸:۳۰»),
 * or "Dec 15, 18:00" in English. Empty for an unreadable date.
 */
export function deadlineText(iso: string, locale: ShareLocale): string {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return "";
    const clock = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Asia/Tehran",
    }).formatToParts(at);
    const hour = clock.find((part) => part.type === "hour")?.value ?? "00";
    const minute = clock.find((part) => part.type === "minute")?.value ?? "00";
    if (locale === "en") {
        const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "Asia/Tehran" }).format(at);
        return `${day}, ${hour}:${minute}`;
    }
    const day = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", timeZone: "Asia/Tehran" }).format(
        at,
    );
    const time = minute === "00" ? String(Number(hour)) : `${Number(hour)}:${minute}`;
    return `${day} ساعت ${persianDigits(time)}`;
}

/** The link SMS (`sales_invoice_sent`). */
export function salesInvoiceSentSms(input: SalesInvoiceTextInput): string {
    const label = kindLabel(input.kind, input.locale);
    const number = numberText(input.number, input.locale);
    const deadline = deadlineText(input.deadlineAt, input.locale);
    if (input.locale === "en") {
        return `${input.shopName}\n${label} ${number}, total ${input.total}\nView and pay by ${deadline}:\n${input.link}`;
    }
    return `${input.shopName}\n${label} ${number} به مبلغ ${input.total}\nمشاهده و پرداخت تا ${deadline}:\n${input.link}`;
}

/** The halfway reminder SMS (`sales_invoice_reminder`). */
export function salesInvoiceReminderSms(input: SalesInvoiceTextInput): string {
    const label = kindLabel(input.kind, input.locale);
    const number = numberText(input.number, input.locale);
    const deadline = deadlineText(input.deadlineAt, input.locale);
    if (input.locale === "en") {
        return `${input.shopName}\nReminder: ${label} ${number} (${input.total}) is valid until ${deadline}.\n${input.link}`;
    }
    return `${input.shopName}\nیادآوری: ${label} ${number} (${input.total}) تا ${deadline} معتبر است.\n${input.link}`;
}

/** The share text: a greeting by first name, the document, the amount, the deadline and the link. */
export function salesInvoiceShareMessage(input: SalesInvoiceTextInput & { firstName: string | null }): string {
    const label = kindLabel(input.kind, input.locale);
    const deadline = deadlineText(input.deadlineAt, input.locale);
    const name = input.firstName?.trim() || null;
    if (input.locale === "en") {
        const greeting = name ? `Hi ${name}, ` : "Hi, ";
        return `${greeting}your ${label.toLowerCase()} from ${input.shopName} for ${input.total} is ready. View and pay by ${deadline}:\n${input.link}`;
    }
    const greeting = name ? `سلام ${name} عزیز، ` : "سلام، ";
    return `${greeting}${label} ${input.shopName} به مبلغ ${input.total} آماده است. مشاهده و پرداخت تا ${deadline}:\n${input.link}`;
}

/** How many SMS parts a text costs (§9.1). */
export interface SmsLength {
    /** `gsm7` for plain ASCII text, `ucs2` as soon as one other character (Persian) appears. */
    encoding: "gsm7" | "ucs2";
    /** Characters as the gateway counts them (UTF-16 code units for UCS-2). */
    characters: number;
    parts: number;
}

/** Characters every GSM-7 phone can show from the basic table (the extension table is left out). */
const GSM7 = /^[A-Za-z0-9 \n\r@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà]*$/;

/**
 * Parts of an SMS: UCS-2 holds 70 characters in one part and 67 in each part of a joined message;
 * GSM-7 holds 160 and 153. An empty text is one part.
 */
export function smsLength(text: string): SmsLength {
    const encoding = GSM7.test(text) ? "gsm7" : "ucs2";
    const characters = text.length;
    const [single, joined] = encoding === "gsm7" ? [160, 153] : [70, 67];
    const parts = characters <= single ? 1 : Math.ceil(characters / joined);
    return { encoding, characters, parts };
}

/** Deep links of the share row. The share text carries the link already. */
export interface ShareUrls {
    /** `wa.me` aimed at the buyer when their mobile is known, else WhatsApp's own picker. */
    whatsapp_url: string;
    /** Telegram's share page: the link plus the text before it. */
    telegram_url: string;
}

/**
 * WhatsApp and Telegram share links. Bale publishes no web share URL, so its button copies the text
 * and opens Bale (and the system share sheet covers Bale, Eitaa and Rubika on phones).
 */
export function shareUrls(message: string, link: string, buyerE164: string | null): ShareUrls {
    const target = buyerE164 && /^\+\d{8,15}$/.test(buyerE164) ? buyerE164.slice(1) : "";
    const withoutLink = message.endsWith(link) ? message.slice(0, -link.length).trimEnd() : message;
    return {
        whatsapp_url: `https://wa.me/${target}?text=${encodeURIComponent(message)}`,
        telegram_url: `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(withoutLink)}`,
    };
}
