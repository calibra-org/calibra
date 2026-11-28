"use client";

import { useLocale, useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback, useState } from "react";

import { BillingDialogs, type BillingDialogState } from "#/components/billing/BillingDialogs";
import { InvoicesTable } from "#/components/billing/InvoicesTable";
import { DebouncedSearch, Pager, SubTabs } from "#/components/billing/ListParts";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { Input } from "#/components/ui/input";
import { Plus, Receipt, TriangleAlert } from "#/icons";
import { formatMoneyExact } from "#/lib/format";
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
    const locale = useLocale();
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
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-4 text-sm">
                    <span>
                        <span className="text-muted-foreground">{t("totalOpen")}: </span>
                        <strong className="tabular-nums">{formatMoneyExact(meta?.totals.open ?? 0, locale)}</strong>
                    </span>
                    <span>
                        <span className="text-muted-foreground">{t("totalOverdue")}: </span>
                        <strong className={meta && meta.totals.overdue > 0 ? "text-danger tabular-nums" : "tabular-nums"}>
                            {formatMoneyExact(meta?.totals.overdue ?? 0, locale)}
                        </strong>
                    </span>
                </div>
                <Button onClick={() => setDialog({ kind: "new" })}>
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

            <div className="flex flex-wrap items-end gap-2">
                <DebouncedSearch value={iq} onCommit={onSearch} placeholder={t("search")} />
                <div className="w-40">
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
                <label className="flex items-center gap-1.5 text-muted-foreground text-xs">
                    {t("issuedFrom")}
                    <Input
                        type="date"
                        dir="ltr"
                        className="w-40"
                        value={ifrom}
                        onChange={(e) => void setUrl({ ifrom: e.target.value || null, ipage: null })}
                    />
                </label>
                <label className="flex items-center gap-1.5 text-muted-foreground text-xs">
                    {t("issuedTo")}
                    <Input
                        type="date"
                        dir="ltr"
                        className="w-40"
                        value={ito}
                        onChange={(e) => void setUrl({ ito: e.target.value || null, ipage: null })}
                    />
                </label>
            </div>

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
