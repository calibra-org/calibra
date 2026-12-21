"use client";

import { formatQuantity } from "@raayti/invoicing";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { RecordCard } from "#/components/record/record-card";
import { SettingRow } from "#/components/record/setting-row";
import { SheetDescription, SheetHeader, SheetTitle } from "#/components/ui/sheet";
import { Switch } from "#/components/ui/switch";
import { formatDateTime, formatMoney, formatNumber } from "#/lib/format";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import {
    type SalesInvoice,
    type SalesInvoiceVersion,
    useSalesInvoice,
    useSalesInvoiceVersion,
} from "#/lib/queries/sales-invoices";
import { SheetBackButton, SheetLoading, SheetNotFound } from "#/lib/sheets";

import {
    InvoiceBuyerView,
    type InvoiceContent,
    InvoiceLinesView,
    InvoiceNotesView,
    InvoiceShippingView,
} from "../shared/document-view";
import { InvoiceTotals, storedTotals } from "../shared/invoice-totals";
import { salesInvoiceVersionSheet } from "../shared/sheets-definition";

import { compareVersions, isSameVersion } from "./compare";

/** Content of `?sheets=sales-invoices.version~<id>:<v>`: what the customer saw at that version (§6.5). */
export function VersionSheet(): ReactNode {
    const params = salesInvoiceVersionSheet.useParams();
    const version = useSalesInvoiceVersion(params?.id ?? null, params?.version ?? null);
    const current = useSalesInvoice(params?.id ?? null);
    if ([version.error, current.error].some((error) => error && proxyErrorStatus(error) === 404)) return <SheetNotFound />;
    if (version.data === undefined || current.data === undefined) return <SheetLoading />;
    return <VersionView version={version.data} current={current.data} />;
}

function VersionView({ version, current }: { version: SalesInvoiceVersion; current: SalesInvoice }) {
    const t = useTranslations("SalesInvoices.version");
    const locale = useLocale() as Locale;
    const [comparing, setComparing] = useState(false);
    const isCurrent = version.version === current.version;
    return (
        <>
            <SheetHeader>
                <div className="flex min-w-0 items-center gap-1">
                    <SheetBackButton />
                    <SheetTitle>{t("title", { version: formatNumber(version.version, locale) })}</SheetTitle>
                </div>
                <SheetDescription>
                    {version.recorded_at === null
                        ? t("body")
                        : t("recordedAt", { at: formatDateTime(version.recorded_at, locale) })}
                </SheetDescription>
            </SheetHeader>
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
                {isCurrent ? (
                    <p className="text-muted-foreground text-ui">{t("isCurrent")}</p>
                ) : (
                    <SettingRow
                        htmlFor="invoice-version-compare"
                        label={t("compare")}
                        control={
                            <Switch
                                id="invoice-version-compare"
                                checked={comparing}
                                onCheckedChange={(checked) => setComparing(checked === true)}
                            />
                        }
                    />
                )}
                {comparing ? <VersionChanges before={version} after={current} /> : <Snapshot content={version} />}
            </div>
        </>
    );
}

function Snapshot({ content }: { content: SalesInvoiceVersion }) {
    const t = useTranslations("SalesInvoices.totals");
    return (
        <>
            <InvoiceBuyerView content={content} />
            <InvoiceLinesView content={content} />
            <InvoiceShippingView content={content} />
            <InvoiceNotesView customer={content.notes_customer} />
            <RecordCard title={t("title")}>
                <InvoiceTotals
                    totals={storedTotals(content.totals)}
                    taxEnabled={content.tax_enabled}
                    pricesIncludeTax={content.prices_include_tax}
                    hasShipping={content.shipping.mode !== "none"}
                />
            </RecordCard>
        </>
    );
}

function VersionChanges({ before, after }: { before: InvoiceContent; after: InvoiceContent }) {
    const t = useTranslations("SalesInvoices");
    const locale = useLocale() as Locale;
    const diff = compareVersions(before, after);
    if (isSameVersion(diff)) return <p className="text-muted-foreground text-ui">{t("version.same")}</p>;
    const line = (row: InvoiceContent["lines"][number]) =>
        `${formatQuantity(row.quantity_milli, locale)} ${row.unit ?? ""} × ${formatMoney(row.unit_price, locale)}`;
    return (
        <div className="flex flex-col gap-4" data-testid="version-changes">
            {diff.fields.length === 0 ? null : (
                <p className="text-foreground text-ui">
                    {t("version.fields", { fields: diff.fields.map((field) => t(`changed.${field}`)).join("، ") })}
                </p>
            )}
            <ul className="flex flex-col divide-y divide-border-subtle text-ui">
                {diff.added.map((row) => (
                    <Change key={`a${row.position}`} label={t("version.added")} name={row.name} after={line(row)} />
                ))}
                {diff.removed.map((row) => (
                    <Change key={`r${row.position}`} label={t("version.removed")} name={row.name} before={line(row)} />
                ))}
                {diff.changed.map((row) => (
                    <Change
                        key={`c${row.after.position}`}
                        label={t("version.changed")}
                        name={row.name}
                        before={line(row.before)}
                        after={line(row.after)}
                    />
                ))}
                {diff.grandTotal === null ? null : (
                    <Change
                        label={t("totals.payable")}
                        before={formatMoney(diff.grandTotal[0], locale)}
                        after={formatMoney(diff.grandTotal[1], locale)}
                    />
                )}
            </ul>
        </div>
    );
}

function Change({ label, name, before, after }: { label: string; name?: string; before?: string; after?: string }) {
    return (
        <li className="flex flex-col gap-1 py-2.5">
            <span className="flex flex-wrap gap-x-2">
                <span className="text-muted-foreground">{label}</span>
                {name === undefined ? null : <bdi className="font-medium text-foreground">{name}</bdi>}
            </span>
            <span className="flex flex-wrap gap-x-3 tabular-nums">
                {before === undefined ? null : <del className="text-muted-foreground">{before}</del>}
                {after === undefined || after === before ? null : <ins className="text-foreground no-underline">{after}</ins>}
            </span>
        </li>
    );
}
