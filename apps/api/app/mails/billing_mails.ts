import { BaseMail } from "@adonisjs/mail";

import { escapeHtml, layout } from "#mails/_layout";

/**
 * Billing mail (fa, RTL): invoice issued, payment reminder (tone escalates with the cadence offset),
 * payment received. Amounts are toman with Persian digits, dates Jalali. Every mail carries the
 * invoice number, the amount due, the due date and the seller's card / IBAN / holder, and asks the
 * owner to send the bank tracking number to the reply-to address.
 */

export interface BillingMailSeller {
    legalName: string | null;
    cardNumber: string | null;
    iban: string | null;
    holder: string | null;
    bankName: string | null;
    replyTo: string | null;
}

export interface BillingMailInvoice {
    number: string;
    shopName: string;
    /** Rial minor units. */
    amountDue: number;
    total: number;
    dueAt: string;
}

interface BaseBillingPayload {
    to: string;
    invoice: BillingMailInvoice;
    seller: BillingMailSeller;
}

/** Rial minor units → `۱٬۵۰۰٬۰۰۰ تومان`. */
export function tomanFa(rial: number): string {
    return `${new Intl.NumberFormat("fa-IR").format(Math.round(rial / 10))} تومان`;
}

/** `YYYY-MM-DD` → Jalali date. */
export function jalaliDate(ymd: string): string {
    try {
        return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "long", timeZone: "UTC" }).format(
            new Date(`${ymd}T00:00:00Z`),
        );
    } catch {
        return ymd;
    }
}

function groupCard(card: string): string {
    return card.replace(/(\d{4})(?=\d)/g, "$1 ");
}

const P = 'style="margin:0 0 14px;font-size:14px;line-height:1.9;color:#334155"';

function summary(invoice: BillingMailInvoice): string {
    const row = (label: string, value: string, ltr = false) =>
        `<tr><td style="padding:6px 0;color:#64748b;font-size:13px">${label}</td><td style="padding:6px 0;font-size:13px;font-weight:600;text-align:left${ltr ? ";direction:ltr" : ""}">${value}</td></tr>`;
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;border-top:1px solid #f1f5f9;border-bottom:1px solid #f1f5f9">
        ${row("شمارهٔ صورتحساب", escapeHtml(invoice.number), true)}
        ${row("مبلغ قابل پرداخت", escapeHtml(tomanFa(invoice.amountDue)))}
        ${row("سررسید", escapeHtml(jalaliDate(invoice.dueAt)))}
    </table>`;
}

function payment(seller: BillingMailSeller): string {
    const lines: string[] = [];
    if (seller.cardNumber)
        lines.push(
            `کارت: <span style="direction:ltr;display:inline-block;font-family:Consolas,monospace">${escapeHtml(groupCard(seller.cardNumber))}</span>`,
        );
    if (seller.iban)
        lines.push(
            `شبا: <span style="direction:ltr;display:inline-block;font-family:Consolas,monospace">${escapeHtml(seller.iban)}</span>`,
        );
    if (seller.holder)
        lines.push(`به نام: ${escapeHtml(seller.holder)}${seller.bankName ? ` — ${escapeHtml(seller.bankName)}` : ""}`);
    if (lines.length === 0) return "";
    const reply = seller.replyTo
        ? `<p ${P}>پس از پرداخت، کد پیگیری را به <span style="direction:ltr;display:inline-block">${escapeHtml(seller.replyTo)}</span> بفرستید.</p>`
        : "";
    return `<div style="background:#f8fafc;border-radius:8px;padding:12px 16px;margin:0 0 14px;font-size:13px;line-height:2;color:#334155">${lines.join("<br/>")}</div>${reply}`;
}

/** Sent when the renewal job issues an invoice. */
export class InvoiceIssuedMail extends BaseMail {
    subject: string;
    constructor(private readonly payload: BaseBillingPayload) {
        super();
        this.subject = `صورتحساب ${payload.invoice.number} — ${payload.invoice.shopName}`;
    }
    prepare() {
        const { to, invoice, seller } = this.payload;
        const body = `<p ${P}>صورتحساب جدید اشتراک فروشگاه <strong>${escapeHtml(invoice.shopName)}</strong> صادر شد.</p>${summary(invoice)}${payment(seller)}`;
        if (seller.replyTo) this.message.replyTo(seller.replyTo);
        this.message
            .to(to)
            .html(
                layout({
                    subject: this.subject,
                    category: "صورتحساب",
                    title: this.subject,
                    accent: "#2563eb",
                    body,
                    footerId: invoice.number,
                    footerLabel: "صورتحساب",
                }),
            );
    }
}

/** Reminder copy by cadence day: friendly before due, a reminder at / just after due, a warning from +7. */
export function reminderTone(offset: number | null): "friendly" | "reminder" | "warning" {
    if (offset === null) return "reminder";
    if (offset < 0) return "friendly";
    if (offset < 7) return "reminder";
    return "warning";
}

export class InvoiceReminderMail extends BaseMail {
    subject: string;
    constructor(private readonly payload: BaseBillingPayload & { offset: number | null }) {
        super();
        const tone = reminderTone(payload.offset);
        const prefix = tone === "friendly" ? "یادآوری دوستانه" : tone === "reminder" ? "یادآوری پرداخت" : "هشدار پرداخت";
        this.subject = `${prefix}: صورتحساب ${payload.invoice.number}`;
    }
    prepare() {
        const { to, invoice, seller, offset } = this.payload;
        const tone = reminderTone(offset);
        const lead =
            tone === "friendly"
                ? `سررسید صورتحساب اشتراک <strong>${escapeHtml(invoice.shopName)}</strong> نزدیک است. لطفاً تا تاریخ سررسید پرداخت کنید.`
                : tone === "reminder"
                  ? `صورتحساب اشتراک <strong>${escapeHtml(invoice.shopName)}</strong> هنوز پرداخت نشده است. لطفاً در اولین فرصت پرداخت کنید.`
                  : `صورتحساب اشتراک <strong>${escapeHtml(invoice.shopName)}</strong> از سررسید گذشته است. در صورت عدم پرداخت، ممکن است سرویس فروشگاه موقتاً متوقف شود.`;
        const accent = tone === "warning" ? "#dc2626" : tone === "reminder" ? "#d97706" : "#2563eb";
        const body = `<p ${P}>${lead}</p>${summary(invoice)}${payment(seller)}`;
        if (seller.replyTo) this.message.replyTo(seller.replyTo);
        this.message
            .to(to)
            .html(
                layout({
                    subject: this.subject,
                    category: "یادآوری صورتحساب",
                    title: this.subject,
                    accent,
                    body,
                    footerId: invoice.number,
                    footerLabel: "صورتحساب",
                }),
            );
    }
}

export class PaymentReceivedMail extends BaseMail {
    subject: string;
    constructor(private readonly payload: BaseBillingPayload & { amount: number; reference: string | null }) {
        super();
        this.subject = `پرداخت شما برای صورتحساب ${payload.invoice.number} ثبت شد`;
    }
    prepare() {
        const { to, invoice, seller, amount, reference } = this.payload;
        const ref = reference
            ? ` (کد پیگیری <span style="direction:ltr;display:inline-block">${escapeHtml(reference)}</span>)`
            : "";
        const rest =
            invoice.amountDue > 0
                ? `<p ${P}>ماندهٔ این صورتحساب: <strong>${escapeHtml(tomanFa(invoice.amountDue))}</strong></p>`
                : `<p ${P}>این صورتحساب به‌طور کامل پرداخت شده است. سپاس!</p>`;
        const body = `<p ${P}>پرداخت <strong>${escapeHtml(tomanFa(amount))}</strong>${ref} برای فروشگاه <strong>${escapeHtml(invoice.shopName)}</strong> ثبت شد.</p>${rest}`;
        if (seller.replyTo) this.message.replyTo(seller.replyTo);
        this.message
            .to(to)
            .html(
                layout({
                    subject: this.subject,
                    category: "رسید پرداخت",
                    title: this.subject,
                    accent: "#16a34a",
                    body,
                    footerId: invoice.number,
                    footerLabel: "صورتحساب",
                }),
            );
    }
}
