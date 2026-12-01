"use client";

import { fillGrowClass } from "@raayti/panel-kit";
import { useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback, useState } from "react";

import { BillingDialogs, type BillingDialogState } from "#/components/billing/BillingDialogs";
import { InvoicesTable } from "#/components/billing/InvoicesTable";
import { DebouncedSearch, Pager, SubTabs } from "#/components/billing/ListParts";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { DateInput } from "#/components/DateInput";
import { ListFrame } from "#/components/ListFrame";
import { Money } from "#/components/Money";
import { Field } from "#/components/Panel";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Plus, Receipt, TriangleAlert } from "#/icons";
import { useInvoices } from "#/lib/queries";

export const INVOICE_TABS = ["all", "draft", "open", "overdue", "flagged", "paid", "void"] as const;

const urlState = {
    iq: parseAsString.withDefault(""),
    itab: parseAsStringLiteral(INVOICE_TABS).withDefault("all"),
    ikind: parseAsString.withDefault(""),
    ifrom: parseAsString.withDefault(""),
    ito: parseAsString.withDefault(""),
    ipage: parseAsInteger.withDefault(1),
};

/**
 * Billing hub → Invoices (§6.5): state sub-tabs with counts, a totals strip that follows the search,
 * search / kind / issued-date filters (all in the URL), and the shared invoice table.
 */
export function InvoicesTab() {
    const t = useTranslations("Invoices");
    const tc = useTranslations("Common");
    const [{ iq, itab, ikind, ifrom, ito, ipage }, setUrl] = useQueryStates(urlState);
    const [dialog, setDialog] = useState<BillingDialogState>(null);
    const list = useInvoices({
        page: ipage,
        q: iq || undefined,
        tab: itab,
        kind: ikind || undefined,
        issuedFrom: ifrom || undefined,
        issuedTo: ito || undefined,
    });
    const rows = list.data?.data ?? [];
    const meta = list.data?.meta;
    const onSearch = useCallback((q: string) => void setUrl({ iq: q || null, ipage: null }), [setUrl]);

    return (
        <div className={`flex flex-col gap-4 ${fillGrowClass}`}>
            <div className="mission-panel flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3">
                <dl className="flex flex-wrap gap-x-8 gap-y-3">
                    <Field label={t("totalOpen")}>
                        <Money
                            value={meta?.totals.open ?? 0}
                            className={meta && meta.totals.open > 0 ? "font-semibold" : undefined}
                        />
                    </Field>
                    <Field label={t("totalOverdue")}>
                        <Money
                            value={meta?.totals.overdue ?? 0}
                            className={meta && meta.totals.overdue > 0 ? "font-semibold text-danger" : undefined}
                        />
                    </Field>
                </dl>
                <Button variant="primary" className="ms-auto" onClick={() => setDialog({ kind: "new" })}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t("new")}
                </Button>
            </div>

            <SubTabs
                tabs={INVOICE_TABS}
                value={itab}
                counts={meta?.tab_counts}
                label={t("tabsLabel")}
                labelFor={(key) => t(`tab_${key}`)}
                onChange={(key) => void setUrl({ itab: key === "all" ? null : key, ipage: null })}
            />

            <div className="flex flex-wrap items-center gap-2">
                <DebouncedSearch
                    value={iq}
                    onCommit={onSearch}
                    placeholder={t("search")}
                    className="min-w-48 max-w-none flex-1"
                />
                <div className="w-full sm:w-40">
                    <ConsoleSelect
                        ariaLabel={t("kind")}
                        value={ikind || "all"}
                        onValueChange={(v) => void setUrl({ ikind: v === "all" ? null : v, ipage: null })}
                        options={[
                            { value: "all", label: t("kindAll") },
                            { value: "subscription", label: t("kind_subscription") },
                            { value: "setup", label: t("kind_setup") },
                            { value: "manual", label: t("kind_manual") },
                        ]}
                    />
                </div>
                <div className="grid w-full grid-cols-2 gap-2 text-muted-foreground text-sm sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                        <span className="whitespace-nowrap">{t("issuedFrom")}</span>
                        <DateInput
                            className="w-full sm:w-40"
                            ariaLabel={t("issuedFrom")}
                            max={ito || undefined}
                            value={ifrom}
                            onChange={(v) => void setUrl({ ifrom: v || null, ipage: null })}
                        />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                        <span className="whitespace-nowrap">{t("issuedTo")}</span>
                        <DateInput
                            className="w-full sm:w-40"
                            ariaLabel={t("issuedTo")}
                            min={ifrom || undefined}
                            value={ito}
                            onChange={(v) => void setUrl({ ito: v || null, ipage: null })}
                        />
                    </div>
                </div>
            </div>

            <ListFrame busy={list.isPlaceholderData} rows={rows.length} meta={meta} pending={list.isPending}>
                {list.isError ? (
                    <EmptyState
                        icon={TriangleAlert}
                        title={tc("errorTitle")}
                        description={tc("error")}
                        action={
                            <Button variant="outline" onClick={() => list.refetch()}>
                                {tc("retry")}
                            </Button>
                        }
                    />
                ) : !list.isPending && rows.length === 0 ? (
                    <EmptyState
                        icon={Receipt}
                        title={t("empty")}
                        action={<Button onClick={() => setDialog({ kind: "new" })}>{t("new")}</Button>}
                    />
                ) : (
                    <InvoicesTable rows={rows} loading={list.isPending} showShop onDialog={setDialog} />
                )}
            </ListFrame>
            {meta ? (
                <Pager
                    page={meta.page}
                    limit={meta.limit}
                    total={meta.total}
                    lastPage={meta.lastPage}
                    onPage={(p) => void setUrl({ ipage: p })}
                />
            ) : null}
            <BillingDialogs state={dialog} onClose={() => setDialog(null)} />
        </div>
    );
}
