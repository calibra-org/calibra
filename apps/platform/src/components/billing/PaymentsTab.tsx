"use client";

import { fillGrowClass } from "@calibra/panel-kit";
import { useTranslations } from "next-intl";
import { parseAsInteger, parseAsString, useQueryStates } from "nuqs";
import { useCallback, useState } from "react";

import { BillingDialogs, type BillingDialogState } from "#/components/billing/BillingDialogs";
import { DebouncedSearch, Pager } from "#/components/billing/ListParts";
import { PaymentsTable } from "#/components/billing/PaymentsTable";
import { ConsoleSelect } from "#/components/ConsoleSelect";
import { ListFrame } from "#/components/ListFrame";
import { Button } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/empty-state";
import { TriangleAlert, Wallet } from "#/icons";
import { usePayments } from "#/lib/queries";

const urlState = {
    pq: parseAsString.withDefault(""),
    pmethod: parseAsString.withDefault(""),
    ppage: parseAsInteger.withDefault(1),
};

/** Billing hub → Payments ledger: search (reference / shop / invoice number), method filter, reverse. */
export function PaymentsTab() {
    const t = useTranslations("Payments");
    const tc = useTranslations("Common");
    const [{ pq, pmethod, ppage }, setUrl] = useQueryStates(urlState);
    const [dialog, setDialog] = useState<BillingDialogState>(null);
    const list = usePayments({ page: ppage, q: pq || undefined, method: pmethod || undefined });
    const rows = list.data?.data ?? [];
    const meta = list.data?.meta;
    const onSearch = useCallback((q: string) => void setUrl({ pq: q || null, ppage: null }), [setUrl]);
    return (
        <div className={`flex flex-col gap-4 ${fillGrowClass}`}>
            <div className="flex flex-wrap items-center gap-2">
                <DebouncedSearch value={pq} onCommit={onSearch} placeholder={t("search")} />
                <div className="w-full sm:w-44">
                    <ConsoleSelect
                        ariaLabel={t("method")}
                        value={pmethod || "all"}
                        onValueChange={(v) => void setUrl({ pmethod: v === "all" ? null : v, ppage: null })}
                        options={[
                            { value: "all", label: t("methodAll") },
                            ...(["card_to_card", "bank_transfer", "cash", "other"] as const).map((m) => ({
                                value: m,
                                label: t(`method_${m}`),
                            })),
                        ]}
                    />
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
                    pq || pmethod ? (
                        <EmptyState
                            icon={Wallet}
                            title={t("empty")}
                            action={
                                <Button variant="outline" onClick={() => void setUrl({ pq: null, pmethod: null, ppage: null })}>
                                    {t("clearFilters")}
                                </Button>
                            }
                        />
                    ) : (
                        <EmptyState icon={Wallet} title={t("emptyAll")} />
                    )
                ) : (
                    <PaymentsTable rows={rows} loading={list.isPending} showShop onDialog={setDialog} />
                )}
            </ListFrame>
            {meta ? (
                <Pager
                    page={meta.page}
                    limit={meta.limit}
                    total={meta.total}
                    lastPage={meta.lastPage}
                    onPage={(p) => void setUrl({ ppage: p })}
                />
            ) : null}
            <BillingDialogs state={dialog} onClose={() => setDialog(null)} />
        </div>
    );
}
