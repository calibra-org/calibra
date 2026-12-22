"use client";

import { useTabFileName } from "@raayti/panel-kit/tab";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";

import { Money } from "#/components/Money";
import { UserText } from "#/components/UserText";
import { formatCalendarDate, formatDateTime, formatMoneyExact, formatNumber, localizeDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useInvoice } from "#/lib/queries";
import { routes } from "#/lib/routes";
import { formatCardNumber } from "#/views/settings";

/**
 * Print-only invoice (§6.6): no console chrome, RTL, seller and buyer blocks, Jalali dates, lines and
 * totals in toman, and the card / IBAN payment instructions. Opens the browser print dialog once the
 * data is in — "Save as PDF" covers PDF needs without a server renderer. A draft carries a badge and a
 * diagonal watermark; without a legal name the seller falls back to the site name (with a screen-only
 * nudge to finish the seller details), and the payment block only prints when bank details exist.
 */
export function InvoicePrintView({ id }: { id: string }) {
    const t = useTranslations("Invoices");
    const site = useTranslations("Site");
    const locale = useLocale();
    const invoice = useInvoice(id);
    const inv = invoice.data;
    /** The browser names the saved PDF after the title, so it is the bare number, set before printing starts. */
    useTabFileName(inv?.number ?? null);

    useEffect(() => {
        if (!inv) return;
        const timer = window.setTimeout(() => window.print(), 300);
        return () => window.clearTimeout(timer);
    }, [inv]);

    if (!inv) return <p className="p-8 text-sm">{invoice.isError ? t("printError") : t("printLoading")}</p>;
    const s = inv.seller;
    const draft = inv.status === "draft";
    const hasBank = Boolean(s.bank_card_number || s.bank_iban || s.bank_account_holder || s.bank_name);
    return (
        <article className="relative mx-auto max-w-[210mm] overflow-hidden bg-white p-10 text-[13px] text-black leading-relaxed print:p-0">
            <style>{"@page { size: A4; margin: 14mm; } @media print { body { background: white; } }"}</style>
            {draft ? (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
                    <span className="-rotate-30 select-none font-black text-[7rem] text-black/[0.06] uppercase tracking-widest">
                        {t("draftNumber")}
                    </span>
                </div>
            ) : null}
            <header className="flex items-start justify-between gap-6 border-black/20 border-b pb-4 max-sm:flex-col max-sm:gap-3">
                <div>
                    <h1 className="flex items-center gap-2 font-bold text-xl">
                        {t("printTitle")}
                        {draft ? (
                            <span className="rounded border border-black/40 px-1.5 py-0.5 font-semibold text-xs">
                                {t("draftNumber")}
                            </span>
                        ) : null}
                    </h1>
                    <p className="mt-1">
                        {t("colNumber")}:{" "}
                        {inv.number ? (
                            <span dir="ltr" className="font-mono">
                                {inv.number}
                            </span>
                        ) : (
                            t("draftCrumb", { id: localizeDigits(String(inv.id), locale) })
                        )}
                    </p>
                    <p>
                        {t("colIssued")}: {formatDateTime(inv.issued_at, locale)}
                    </p>
                    <p>
                        {t("dueAt")}: {formatCalendarDate(inv.due_at, locale)}
                    </p>
                </div>
                <div className="text-end max-sm:text-start">
                    <p className="font-semibold">{s.legal_name ?? site("name")}</p>
                    {s.legal_name ? null : (
                        <Link href={routes.settings.generate()} className="text-black/60 text-xs underline print:hidden">
                            {t("sellerMissing")}
                        </Link>
                    )}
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
                        <th className="py-1.5 ps-4 text-end font-semibold">{t("quantity")}</th>
                        <th className="py-1.5 ps-4 text-end font-semibold">{t("unitAmount")}</th>
                        <th className="py-1.5 ps-4 text-end font-semibold">{t("lineTotal")}</th>
                    </tr>
                </thead>
                <tbody>
                    {inv.lines.map((line) => (
                        <tr key={line.id} className="border-black/10 border-b">
                            <td className="py-1.5">
                                <UserText>{line.description}</UserText>
                            </td>
                            <td className="py-1.5 ps-4 text-end tabular-nums">{formatNumber(line.quantity, locale)}</td>
                            <td className="whitespace-nowrap py-1.5 ps-4 text-end tabular-nums">
                                {formatMoneyExact(line.unit_amount, locale)}
                            </td>
                            <td className="whitespace-nowrap py-1.5 ps-4 text-end tabular-nums">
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

            {hasBank || s.reply_to_email ? (
                <footer className="mt-8 border-black/20 border-t pt-4">
                    {hasBank ? <h2 className="font-semibold">{t("payTo")}</h2> : null}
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
            ) : null}
        </article>
    );
}
