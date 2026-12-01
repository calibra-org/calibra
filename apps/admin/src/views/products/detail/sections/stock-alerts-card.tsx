"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { Spinner } from "#/components/ui/spinner";
import { toast } from "#/components/ui/toast";
import { Bell, Save, TrendingDown } from "#/icons";
import {
    type AdminInventoryItem,
    type InventoryEdit,
    useProductAlerts,
    useProductInventory,
    useUpdateProductInventory,
} from "#/lib/queries/product-stock";
import type { StockStatus } from "#/lib/types";

const STOCK_STATUSES: StockStatus[] = ["instock", "outofstock", "onbackorder"];
const STATUS_TONE: Record<StockStatus, "success" | "danger" | "warning"> = {
    instock: "success",
    outofstock: "danger",
    onbackorder: "warning",
};

/**
 * The edits a Save sends: a changed quantity for a tracked row, a changed status for an untracked
 * one. A tracked row's status is never sent: the API derives it from the quantity.
 */
export function inventoryEdits(
    rows: readonly AdminInventoryItem[],
    quantities: Readonly<Record<number, string>>,
    statuses: Readonly<Record<number, StockStatus>>,
): InventoryEdit[] {
    const edits: InventoryEdit[] = [];
    for (const row of rows) {
        if (row.manage_stock) {
            const draft = quantities[row.id];
            if (draft !== undefined && draft !== String(row.stock_quantity)) {
                edits.push({ variation_id: row.variation_id, stock_quantity: Math.max(0, Number(draft) || 0) });
            }
        } else {
            const draft = statuses[row.id];
            if (draft !== undefined && draft !== row.stock_status) {
                edits.push({ variation_id: row.variation_id, stock_status: draft });
            }
        }
    }
    return edits;
}

/**
 * Sidebar "Stock & waiting shoppers" card on a saved product: edit each inventory row's quantity
 * (product-level and per variation) with an explicit Save, and see how many shoppers asked to be
 * told when it's back in stock or cheaper ("اطلاع‌رسانی موجودی"). A tracked row's status is shown
 * read-only: it follows the quantity (and backorders). Only an untracked row has a status to pick.
 * Saving a sold-out row back to available notifies the waiting shoppers through the shop's SMS /
 * email settings.
 */
export function StockAlertsBody({ productId }: { productId: number }) {
    const t = useTranslations("Products.detail.stockAlerts");
    const inventory = useProductInventory(productId);
    const alerts = useProductAlerts(productId);
    const update = useUpdateProductInventory(productId);
    const [drafts, setDrafts] = useState<Record<number, string>>({});
    const [statusDrafts, setStatusDrafts] = useState<Record<number, StockStatus>>({});

    const rows = useMemo(() => inventory.data ?? [], [inventory.data]);
    const edits = inventoryEdits(rows, drafts, statusDrafts);

    const save = () =>
        update.mutate(edits, {
            onSuccess: () => {
                setDrafts({});
                setStatusDrafts({});
                toast.add({ title: t("saved"), data: { tone: "success" } });
            },
            onError: () => toast.add({ title: t("saveError"), data: { tone: "error" } }),
        });

    const summary = alerts.data?.summary;
    return (
        <div className="flex flex-col gap-4" data-testid="stock-alerts-card">
            <div className="grid grid-cols-2 gap-2">
                <Waiting
                    icon={<Bell className="size-4" aria-hidden />}
                    label={t("waitingStock")}
                    value={summary?.back_in_stock_waiting}
                />
                <Waiting
                    icon={<TrendingDown className="size-4" aria-hidden />}
                    label={t("waitingPrice")}
                    value={summary?.price_drop_waiting}
                />
            </div>

            <div className="flex flex-col gap-2">
                <p className="text-meta font-medium text-muted-foreground">{t("stockTitle")}</p>
                {inventory.isPending ? (
                    <Skeleton className="h-9 w-full" />
                ) : rows.length === 0 ? (
                    <p className="text-meta text-muted-foreground">{t("noRows")}</p>
                ) : (
                    rows.map((row) => (
                        <StockRow
                            key={row.id}
                            row={row}
                            value={drafts[row.id] ?? String(row.stock_quantity)}
                            onChange={(value) => setDrafts((current) => ({ ...current, [row.id]: value }))}
                            status={statusDrafts[row.id] ?? (row.stock_status as StockStatus)}
                            onStatusChange={(value) => setStatusDrafts((current) => ({ ...current, [row.id]: value }))}
                        />
                    ))
                )}
                <Button type="button" size="sm" onClick={save} disabled={edits.length === 0 || update.isPending}>
                    {update.isPending ? <Spinner className="size-3.5" /> : <Save className="size-3.5" aria-hidden />}
                    {t("save")}
                </Button>
                <p className="text-meta leading-5 text-muted-foreground">{t("notifyHint")}</p>
            </div>

            {(alerts.data?.data.length ?? 0) > 0 ? (
                <div className="flex flex-col gap-1.5">
                    <p className="text-meta font-medium text-muted-foreground">{t("latest")}</p>
                    <ul className="flex flex-col divide-y divide-border rounded-md border border-border text-meta">
                        {alerts.data!.data.map((alert) => (
                            <AlertRow key={alert.id} alert={alert} />
                        ))}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

function Waiting({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | undefined }) {
    const locale = useLocale();
    return (
        <div className="flex flex-col gap-1 rounded-md bg-muted/50 p-2.5">
            <span className="flex items-center gap-1.5 text-meta text-muted-foreground">
                {icon}
                {label}
            </span>
            <span className="text-heading font-semibold tabular-nums">
                {value === undefined ? "—" : new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(value)}
            </span>
        </div>
    );
}

function StockRow({
    row,
    value,
    onChange,
    status,
    onStatusChange,
}: {
    row: AdminInventoryItem;
    value: string;
    onChange: (value: string) => void;
    status: StockStatus;
    onStatusChange: (value: StockStatus) => void;
}) {
    const t = useTranslations("Products.detail.stockAlerts");
    const stockT = useTranslations("StockStatus");
    const label = row.variation_id === null ? t("productLevel") : t("variation", { id: row.variation_id });
    const derived = row.stock_status as StockStatus;
    return (
        <div className="flex items-center gap-2 text-ui">
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {row.manage_stock ? (
                <>
                    {/** Only a state that needs attention is a tinted pill (spec §6.7); "in stock" is plain muted text. */}
                    {derived === "instock" ? (
                        <span className="text-meta text-muted-foreground" title={t("derivedHint")}>
                            {stockT(derived)}
                        </span>
                    ) : (
                        <Badge variant="secondary" tone={STATUS_TONE[derived]} title={t("derivedHint")}>
                            {stockT(derived)}
                        </Badge>
                    )}
                    <Input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        dir="ltr"
                        aria-label={t("quantityFor", { label })}
                        className="h-8 w-20 text-end tabular-nums"
                        value={value}
                        onChange={(event) => onChange(event.target.value)}
                    />
                </>
            ) : (
                <>
                    <span className="text-meta text-muted-foreground">{t("untracked")}</span>
                    <Select value={status} onValueChange={(next) => onStatusChange(next as StockStatus)}>
                        <SelectTrigger className="h-8 w-32" aria-label={t("statusFor", { label })}>
                            <SelectValue>{stockT(status)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {STOCK_STATUSES.map((option) => (
                                <SelectItem key={option} value={option}>
                                    {stockT(option)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </>
            )}
        </div>
    );
}

function AlertRow({
    alert,
}: {
    alert: { id: number; type: string; status: string; recipient: string | null; created_at: string | null };
}) {
    const t = useTranslations("Products.detail.stockAlerts");
    return (
        <li className="flex items-center gap-2 px-2.5 py-1.5">
            <span dir="ltr" className="flex-1 truncate font-mono">
                {alert.recipient ?? "—"}
            </span>
            <span className="text-muted-foreground">{alert.type === "back_in_stock" ? t("typeStock") : t("typePrice")}</span>
            <Badge variant={alert.status === "active" ? "secondary" : "outline"}>{t(`status.${alert.status}`)}</Badge>
        </li>
    );
}
