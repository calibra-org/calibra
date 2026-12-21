import type { Locale } from "@raayti/shared/i18n";

import type { StatusTone } from "#/components/StatusBadge";
import { formatNumber, formatOrderNumber } from "#/lib/format";
import type { SalesInvoiceKind, SalesInvoiceState } from "#/lib/queries/sales-invoices";

/**
 * How a sales invoice reads everywhere in the admin (`docs/invoices.md` §6.2, §6.5): one tone per
 * state, its number per kind, and how long the customer still has. Pure, unit-tested.
 */

export const INVOICE_STATE_TONE: Record<SalesInvoiceState, StatusTone> = {
    draft: "neutral",
    open: "info",
    paying: "warning",
    expired: "warning",
    paid: "success",
    cancelled: "neutral",
};

/** The status pill of a list row or a header: a document being paid still reads «در انتظار پرداخت» (plus a badge). */
export function pillState(state: SalesInvoiceState): Exclude<SalesInvoiceState, "paying"> {
    return state === "paying" ? "open" : state;
}

interface Numbered {
    kind: SalesInvoiceKind;
    proforma_number: number | null;
    invoice_number: number | null;
}

/** The number the document goes by now: its own kind's, else the other one (a proforma that became an invoice). */
export function invoiceNumber(doc: Numbered): number | null {
    return doc.kind === "invoice" ? (doc.invoice_number ?? doc.proforma_number) : (doc.proforma_number ?? doc.invoice_number);
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** «پیش‌فاکتور ۱۰۲۴», or «پیش‌فاکتور بدون شماره» for a draft that has none yet. `t` is the `SalesInvoices` translator. */
export function invoiceTitle(doc: Numbered, t: Translate, locale: Locale): string {
    const number = invoiceNumber(doc);
    if (number === null) return t(`titleDraft.${doc.kind}`);
    return t(`title.${doc.kind}`, { number: formatOrderNumber(number, locale) });
}

interface BuyerName {
    kind?: "person" | "company" | null;
    first_name?: string | null;
    last_name?: string | null;
    company_name?: string | null;
}

export function buyerName(buyer: BuyerName): string | null {
    const person = [buyer.first_name, buyer.last_name].filter(Boolean).join(" ").trim();
    if (buyer.kind === "company" && buyer.company_name) return buyer.company_name;
    return person || buyer.company_name || null;
}

export type RemainingUnit = "minutes" | "hours" | "days";

export interface Remaining {
    past: boolean;
    unit: RemainingUnit;
    count: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Time to (or since) a deadline in the unit people say it in: hours up to three days, then days. */
export function remaining(expiresAt: string | null, now: number): Remaining | null {
    if (expiresAt === null) return null;
    const diff = new Date(expiresAt).getTime() - now;
    if (!Number.isFinite(diff)) return null;
    const past = diff <= 0;
    const span = Math.abs(diff);
    if (span < HOUR) return { past, unit: "minutes", count: Math.max(1, Math.round(span / MINUTE)) };
    const hoursUntil = past ? DAY : 3 * DAY;
    if (span <= hoursUntil) return { past, unit: "hours", count: Math.floor(span / HOUR) };
    return { past, unit: "days", count: Math.floor(span / DAY) };
}

/** «۳۱ ساعت مانده» / «۲ روز پیش منقضی شد». */
export function remainingText(expiresAt: string | null, now: number, t: Translate, locale: Locale): string | null {
    const left = remaining(expiresAt, now);
    if (left === null) return null;
    return t(`deadline.${left.past ? "past" : "left"}.${left.unit}`, { count: formatNumber(left.count, locale) });
}
