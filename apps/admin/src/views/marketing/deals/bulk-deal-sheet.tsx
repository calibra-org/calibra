"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { MoneyInput } from "#/components/business/money-input";
import { ProductPicker } from "#/components/business/product-picker";
import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { toast } from "#/components/ui/toast";
import { useMoney } from "#/lib/currency/provider";
import { formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminDealBulkRequest, type AdminDealBulkRow, useBulkDeals } from "#/lib/queries/marketing";

import { defaultWindow, isInvertedWindow, scheduleToIso } from "../shared/schedule";
import { ScheduleField } from "../shared/schedule-field";

type PricingMode = AdminDealBulkRequest["pricing"]["mode"];

/** Quiet time after the last edit before the live preview asks the API (`dry_run`). */
const PREVIEW_DELAY_MS = 400;

/**
 * Add deals: pick one or more products, one shared window, cap and per-order limit, and one price
 * rule — "N% off the regular price" (rounded down to a printable price by the API) or a fixed deal
 * price. The table below is the API's own dry run, so the operator sees each product's regular price,
 * deal price and discount, and which products will be skipped (and why), before anything is saved.
 */
export function BulkDealSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const t = useTranslations("Marketing.deals.bulk");
    const tr = useTranslations("Marketing.deals.reasons");
    const locale = useLocale() as Locale;
    const money = useMoney();
    const [productIds, setProductIds] = useState<number[]>([]);
    const [mode, setMode] = useState<PricingMode>("percent_off");
    const [percent, setPercent] = useState<number | null>(20);
    const [price, setPrice] = useState<number | null>(null);
    const initial = defaultWindow();
    const [start, setStart] = useState(initial.start);
    const [end, setEnd] = useState(initial.end);
    const [cap, setCap] = useState<number | null>(null);
    const [limit, setLimit] = useState<number | null>(null);
    const [preview, setPreview] = useState<AdminDealBulkRow[]>([]);
    const dryRun = useBulkDeals();
    const create = useBulkDeals();

    const inverted = isInvertedWindow(start, end);
    const value = mode === "percent_off" ? percent : price;
    const startsAt = scheduleToIso(start);
    const endsAt = scheduleToIso(end);
    const request: AdminDealBulkRequest | null =
        productIds.length > 0 && value !== null && value > 0 && startsAt !== null && endsAt !== null && !inverted
            ? {
                  product_ids: productIds,
                  pricing: { mode, value },
                  starts_at: startsAt,
                  ends_at: endsAt,
                  quantity_cap: cap,
                  per_order_limit: limit,
              }
            : null;
    const requestKey = request === null ? "" : JSON.stringify(request);

    useEffect(() => {
        if (!open || requestKey === "") return;
        const timer = setTimeout(() => {
            dryRun.mutate(
                { ...(JSON.parse(requestKey) as AdminDealBulkRequest), dry_run: true },
                { onSuccess: (rows) => setPreview(rows) },
            );
        }, PREVIEW_DELAY_MS);
        return () => clearTimeout(timer);
        // oxlint-disable-next-line react-hooks/exhaustive-deps -- `requestKey` is the request's identity; `dryRun` is a stable mutation handle
    }, [open, requestKey]);

    const visible = requestKey === "" ? [] : preview;
    const creatable = visible.filter((row) => row.status !== "skipped").length;

    const submit = () => {
        if (request === null) return;
        create.mutate(request, {
            onSuccess: (rows) => {
                const made = rows.filter((row) => row.status === "created").length;
                toast.add({ title: t("created", { count: made }), timeout: 3000, data: { tone: "success" } });
                onOpenChange(false);
                setProductIds([]);
                setPreview([]);
            },
            onError: (error) =>
                toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 5000, data: { tone: "error" } }),
        });
    };

    return (
        <SheetRoot open={open} onOpenChange={onOpenChange}>
            <SheetContent side="end" className="sm:max-w-xl">
                <SheetHeader>
                    <SheetTitle>{t("title")}</SheetTitle>
                    <SheetDescription>{t("description")}</SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-5 overflow-y-auto p-4">
                    <div className="grid gap-1.5">
                        <Label>{t("products")}</Label>
                        <ProductPicker
                            value={productIds}
                            onChange={setProductIds}
                            placeholder={t("productsPlaceholder")}
                            aria-label={t("products")}
                        />
                    </div>
                    <div className="grid gap-2">
                        <Label>{t("pricing")}</Label>
                        <SegmentedControl<PricingMode> value={mode} onValueChange={setMode} aria-label={t("pricing")}>
                            <SegmentedControlItem value="percent_off">{t("percentOff")}</SegmentedControlItem>
                            <SegmentedControlItem value="fixed">{t("fixed")}</SegmentedControlItem>
                        </SegmentedControl>
                        {mode === "percent_off" ? (
                            <NumberField
                                id="bulk-percent"
                                value={percent}
                                onValueChange={setPercent}
                                nullable
                                min={1}
                                max={99}
                                suffix="٪"
                            />
                        ) : (
                            <MoneyInput id="bulk-price" valueMinor={price} onChangeMinor={setPrice} nullable />
                        )}
                    </div>
                    <ScheduleField id="bulk-start" label={t("startsAt")} value={start} onChange={setStart} />
                    <ScheduleField id="bulk-end" label={t("endsAt")} value={end} invalid={inverted} onChange={setEnd} />
                    {inverted ? <p className="text-danger text-meta">{t("invertedWindow")}</p> : null}
                    <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
                        <div className="grid gap-1.5">
                            <Label htmlFor="bulk-cap">{t("cap")}</Label>
                            <NumberField
                                id="bulk-cap"
                                value={cap}
                                onValueChange={setCap}
                                nullable
                                min={1}
                                placeholder={t("uncapped")}
                            />
                        </div>
                        <div className="grid gap-1.5">
                            <Label htmlFor="bulk-limit">{t("perOrderLimit")}</Label>
                            <NumberField
                                id="bulk-limit"
                                value={limit}
                                onValueChange={setLimit}
                                nullable
                                min={1}
                                placeholder={t("noLimit")}
                            />
                        </div>
                    </div>
                    {visible.length > 0 ? (
                        <div className="overflow-hidden rounded-md border border-border" data-testid="bulk-preview">
                            <table className="w-full text-ui">
                                <thead className="bg-card text-faint text-meta">
                                    <tr>
                                        <th className="px-3 py-2 text-start font-medium">{t("previewProduct")}</th>
                                        <th className="px-3 py-2 text-end font-medium">{t("previewPrice")}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visible.map((row) => (
                                        <tr key={row.product_id} className="border-border border-t">
                                            <td className="px-3 py-2">
                                                <span className="line-clamp-1">{row.name ?? `#${row.product_id}`}</span>
                                                {row.status === "skipped" && row.reason ? (
                                                    <span className="text-danger text-meta">
                                                        {tr(row.reason.replace("deal.", ""))}
                                                    </span>
                                                ) : null}
                                            </td>
                                            <td className="px-3 py-2 text-end tabular-nums">
                                                {row.deal_price !== null && row.status !== "skipped" ? (
                                                    <span className="flex flex-col items-end">
                                                        <span className="font-medium">{money.format(row.deal_price)}</span>
                                                        <span className="text-muted-foreground text-meta">
                                                            {row.regular_price !== null ? (
                                                                <span className="line-through">
                                                                    {money.format(row.regular_price)}
                                                                </span>
                                                            ) : null}{" "}
                                                            <span className="text-danger">
                                                                {t("discount", {
                                                                    percent: formatNumber(row.discount_percent, locale),
                                                                })}
                                                            </span>
                                                        </span>
                                                    </span>
                                                ) : (
                                                    "—"
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : null}
                </div>
                <SheetFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        onClick={submit}
                        disabled={request === null || create.isPending || (visible.length > 0 && creatable === 0)}
                    >
                        {t("submit", { count: creatable || productIds.length })}
                    </Button>
                </SheetFooter>
            </SheetContent>
        </SheetRoot>
    );
}
