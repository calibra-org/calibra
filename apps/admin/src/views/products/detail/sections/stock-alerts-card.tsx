"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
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

/**
 * Sidebar "Stock & waiting shoppers" card on a saved product: edit each inventory row's quantity
 * (product-level and per variation) with an explicit Save, and see how many shoppers asked to be
 * told when it's back in stock or cheaper ("اطلاع‌رسانی موجودی"). Saving a sold-out row back above
 * zero notifies the waiting shoppers through the shop's SMS / email settings.
 */
export function StockAlertsBody({ productId }: { productId: number }) {
    const t = useTranslations("Products.detail.stockAlerts");
    const inventory = useProductInventory(productId);
    const alerts = useProductAlerts(productId);
    const update = useUpdateProductInventory(productId);
    const [drafts, setDrafts] = useState<Record<number, string>>({});

    const rows = useMemo(() => inventory.data ?? [], [inventory.data]);
    const edits: InventoryEdit[] = rows
        .filter((row) => drafts[row.id] !== undefined && drafts[row.id] !== String(row.stock_quantity))
        .map((row) => ({ variation_id: row.variation_id, stock_quantity: Math.max(0, Number(drafts[row.id]) || 0) }));

    const save = () =>
        update.mutate(edits, {
            onSuccess: () => {
                setDrafts({});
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
                <p className="text-xs font-medium text-muted-foreground">{t("stockTitle")}</p>
                {inventory.isPending ? (
                    <Skeleton className="h-9 w-full" />
                ) : rows.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("noRows")}</p>
                ) : (
                    rows.map((row) => (
                        <StockRow
                            key={row.id}
                            row={row}
                            value={drafts[row.id] ?? String(row.stock_quantity)}
                            onChange={(value) => setDrafts((current) => ({ ...current, [row.id]: value }))}
                        />
                    ))
                )}
                <Button type="button" size="sm" onClick={save} disabled={edits.length === 0 || update.isPending}>
                    {update.isPending ? <Spinner className="size-3.5" /> : <Save className="size-3.5" aria-hidden />}
                    {t("save")}
                </Button>
                <p className="text-xs leading-5 text-muted-foreground">{t("notifyHint")}</p>
            </div>

            {(alerts.data?.data.length ?? 0) > 0 ? (
                <div className="flex flex-col gap-1.5">
                    <p className="text-xs font-medium text-muted-foreground">{t("latest")}</p>
                    <ul className="flex flex-col divide-y divide-border rounded-md border border-border text-xs">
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
        <div className="flex flex-col gap-1 rounded-md border border-border p-2.5">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {icon}
                {label}
            </span>
            <span className="text-lg font-semibold tabular-nums">
                {value === undefined ? "—" : new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(value)}
            </span>
        </div>
    );
}

function StockRow({ row, value, onChange }: { row: AdminInventoryItem; value: string; onChange: (value: string) => void }) {
    const t = useTranslations("Products.detail.stockAlerts");
    const label = row.variation_id === null ? t("productLevel") : t("variation", { id: row.variation_id });
    return (
        <label className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {row.stock_status === "outofstock" ? <Badge variant="destructive">{t("soldOut")}</Badge> : null}
            {row.manage_stock ? (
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
            ) : (
                <span className="text-xs text-muted-foreground">{t("untracked")}</span>
            )}
        </label>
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
