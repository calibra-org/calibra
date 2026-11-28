"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";

import { Money } from "#/components/Money";
import { UserText } from "#/components/UserText";
import { formatCalendarDate, formatDateTime, formatMoneyExact, formatNumber } from "#/lib/format";
import { useInvoice } from "#/lib/queries";
import { formatCardNumber } from "#/views/settings";

/**
 * Print-only invoice (§6.6): no console chrome, RTL, seller and buyer blocks, Jalali dates, lines and
 * totals in toman, and the card / IBAN payment instructions. Opens the browser print dialog once the
 * data is in — "Save as PDF" covers PDF needs without a server renderer.
 */
export function InvoicePrintView({ id }: { id: string }) {
    const t = useTranslations("Invoices");
    const locale = useLocale();
    const invoice = useInvoice(id);
    const inv = invoice.data;

    useEffect(() => {
        if (!inv) return;
        const timer = window.setTimeout(() => window.print(), 300);
        return () => window.clearTimeout(timer);
    }, [inv]);

    if (!inv) return <p className="p-8 text-sm">{invoice.isError ? t("printError") : t("printLoading")}</p>;
    const s = inv.seller;
    return (
        <article className="mx-auto max-w-[210mm] bg-white p-10 text-[13px] text-black leading-relaxed print:p-0">
            <style>{"@page { size: A4; margin: 14mm; } @media print { body { background: white; } }"}</style>
            <header className="flex items-start justify-between gap-6 border-black/20 border-b pb-4">
                <div>
                    <h1 className="font-bold text-xl">{t("printTitle")}</h1>
                    <p className="mt-1">
                        {t("colNumber")}:{" "}
                        <span dir="ltr" className="font-mono">
                            {inv.number ?? "—"}
                        </span>
                    </p>
                    <p>
                        {t("colIssued")}: {formatDateTime(inv.issued_at, locale)}
                    </p>
                    <p>
                        {t("dueAt")}: {formatCalendarDate(inv.due_at, locale)}
                    </p>
                </div>
                <div className="text-end">
                    <p className="font-semibold">{s.legal_name ?? "—"}</p>
                    {s.national_id ? <p>{t("sellerNationalId", { value: s.national_id })}</p> : null}
                    {s.economic_code ? <p>{t("sellerEconomicCode", { value: s.economic_code })}</p> : null}
                    {s.address ? <p className="max-w-64">{s.address}</p> : null}
                    {s.phone ? (
                        <p dir="ltr" className="text-end">
                            {s.phone}
                        </p>
                    ) : null}
                </div>
            </header>

            <section className="mt-4">
                <h2 className="font-semibold">{t("buyer")}</h2>
                <p>{inv.billing_contact.name ?? inv.tenant.name}</p>
                <p className="text-black/60">{inv.tenant.slug}</p>
                {inv.period_start ? (
                    <p>
                        {t("colPeriod")}: {formatCalendarDate(inv.period_start, locale)} –{" "}
                        {formatCalendarDate(inv.period_end, locale)}
                    </p>
                ) : null}
            </section>

            <table className="mt-5 w-full border-collapse">
                <thead>
                    <tr className="border-black/30 border-b text-start">
                        <th className="py-1.5 text-start font-semibold">{t("lineDescription")}</th>
                        <th className="py-1.5 text-end font-semibold">{t("quantity")}</th>
                        <th className="py-1.5 text-end font-semibold">{t("unitAmount")}</th>
                        <th className="py-1.5 text-end font-semibold">{t("lineTotal")}</th>
                    </tr>
                </thead>
                <tbody>
                    {inv.lines.map((line) => (
                        <tr key={line.id} className="border-black/10 border-b">
                            <td className="py-1.5">
                                <UserText>{line.description}</UserText>
                            </td>
                            <td className="py-1.5 text-end tabular-nums">{formatNumber(line.quantity, locale)}</td>
                            <td className="py-1.5 text-end tabular-nums">{formatMoneyExact(line.unit_amount, locale)}</td>
                            <td className="py-1.5 text-end tabular-nums">
                                <Money value={line.line_total} />
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>

            <dl className="ms-auto mt-4 grid w-72 grid-cols-2 gap-1 tabular-nums">
                <dt>{t("subtotal")}</dt>
                <dd className="text-end">{formatMoneyExact(inv.subtotal, locale)}</dd>
                {inv.discount_total > 0 ? (
                    <>
                        <dt>{t("discount")}</dt>
                        <dd className="text-end">
                            <Money value={inv.discount_total} negative />
                        </dd>
                    </>
                ) : null}
                {inv.tax_total > 0 ? (
                    <>
                        <dt>{t("tax")}</dt>
                        <dd className="text-end">{formatMoneyExact(inv.tax_total, locale)}</dd>
                    </>
                ) : null}
                <dt className="font-bold">{t("total")}</dt>
                <dd className="text-end font-bold">{formatMoneyExact(inv.total, locale)}</dd>
                {inv.amount_paid > 0 ? (
                    <>
                        <dt>{t("paid")}</dt>
                        <dd className="text-end">{formatMoneyExact(inv.amount_paid, locale)}</dd>
                        <dt className="font-semibold">{t("colDue")}</dt>
                        <dd className="text-end font-semibold">{formatMoneyExact(inv.amount_due, locale)}</dd>
                    </>
                ) : null}
            </dl>

            {inv.notes ? (
                <p className="mt-6 whitespace-pre-wrap">
                    <UserText>{inv.notes}</UserText>
                </p>
            ) : null}

            <footer className="mt-8 border-black/20 border-t pt-4">
                <h2 className="font-semibold">{t("payTo")}</h2>
                {s.bank_card_number ? (
                    <p>
                        {t("cardNumber")}:{" "}
                        <span dir="ltr" className="font-mono">
                            {formatCardNumber(s.bank_card_number)}
                        </span>
                    </p>
                ) : null}
                {s.bank_iban ? (
                    <p>
                        {t("iban")}:{" "}
                        <span dir="ltr" className="font-mono">
                            {s.bank_iban}
                        </span>
                    </p>
                ) : null}
                {s.bank_account_holder ? <p>{t("accountHolder", { value: s.bank_account_holder })}</p> : null}
                {s.bank_name ? <p>{s.bank_name}</p> : null}
                {s.reply_to_email ? (
                    <p className="mt-2 text-black/70">
                        {t("sendReference")}{" "}
                        <span dir="ltr" className="font-mono">
                            {s.reply_to_email}
                        </span>
                    </p>
                ) : null}
            </footer>
        </article>
    );
}
