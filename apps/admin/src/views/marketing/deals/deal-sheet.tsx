"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { MoneyInput } from "#/components/business/money-input";
import { Button } from "#/components/ui/button";
import { Label } from "#/components/ui/label";
import { NumberField } from "#/components/ui/number-field";
import { SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetRoot, SheetTitle } from "#/components/ui/sheet";
import { toast } from "#/components/ui/toast";
import { useMoney } from "#/lib/currency/provider";
import { formatNumber } from "#/lib/format";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { type AdminDeal, useUpdateDeal } from "#/lib/queries/marketing";

import { isInvertedWindow, isoToSchedule, previewDiscount, scheduleToIso } from "../shared/schedule";
import { ScheduleField } from "../shared/schedule-field";

/**
 * Edit one deal: the deal price with a live "regular → deal (−N%)" preview, the window (Jalali day +
 * time), the cap and the per-order limit. The product is fixed once the deal exists. A save that
 * repeats the stored values is a server no-op.
 */
export function DealSheet({ open, deal, onClose }: { open: boolean; deal: AdminDeal; onClose: () => void }) {
    const t = useTranslations("Marketing.deals.sheet");
    const locale = useLocale() as Locale;
    const money = useMoney();
    const update = useUpdateDeal();
    const [price, setPrice] = useState<number | null>(deal.deal_price);
    const [start, setStart] = useState(isoToSchedule(deal.starts_at));
    const [end, setEnd] = useState(isoToSchedule(deal.ends_at));
    const [cap, setCap] = useState<number | null>(deal.quantity_cap);
    const [limit, setLimit] = useState<number | null>(deal.per_order_limit);
    const inverted = isInvertedWindow(start, end);
    const discount = previewDiscount(deal.regular_price, price);
    const tooHigh = price !== null && deal.regular_price !== null && price >= deal.regular_price;

    const save = () => {
        const startsAt = scheduleToIso(start);
        const endsAt = scheduleToIso(end);
        if (price === null || startsAt === null || endsAt === null || inverted || tooHigh) return;
        update.mutate(
            {
                id: deal.id,
                body: { deal_price: price, starts_at: startsAt, ends_at: endsAt, quantity_cap: cap, per_order_limit: limit },
            },
            {
                onSuccess: () => {
                    toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
                    onClose();
                },
                onError: (error) =>
                    toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 5000, data: { tone: "error" } }),
            },
        );
    };

    return (
        <SheetRoot
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
        >
            <SheetContent side="end" className="sm:max-w-xl">
                <SheetHeader>
                    <SheetTitle>{t("editTitle")}</SheetTitle>
                    <SheetDescription>{deal.product.name ?? `#${deal.product.id}`}</SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-5 overflow-y-auto p-4">
                    <div className="grid gap-1.5">
                        <Label htmlFor="deal-price">{t("price")}</Label>
                        <MoneyInput
                            id="deal-price"
                            valueMinor={price}
                            onChangeMinor={setPrice}
                            nullable
                            aria-invalid={tooHigh || undefined}
                        />
                        <PricePreview
                            regular={deal.regular_price}
                            price={price}
                            discount={discount}
                            format={money.format}
                            locale={locale}
                        />
                        {tooHigh ? <p className="text-destructive text-meta">{t("priceTooHigh")}</p> : null}
                    </div>
                    <ScheduleField id="deal-start" label={t("startsAt")} value={start} onChange={setStart} />
                    <ScheduleField id="deal-end" label={t("endsAt")} value={end} invalid={inverted} onChange={setEnd} />
                    {inverted ? <p className="text-destructive text-meta">{t("invertedWindow")}</p> : null}
                    <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
                        <div className="grid gap-1.5">
                            <Label htmlFor="deal-cap">{t("cap")}</Label>
                            <NumberField
                                id="deal-cap"
                                value={cap}
                                onValueChange={setCap}
                                nullable
                                min={1}
                                placeholder={t("uncapped")}
                            />
                        </div>
                        <div className="grid gap-1.5">
                            <Label htmlFor="deal-limit">{t("perOrderLimit")}</Label>
                            <NumberField
                                id="deal-limit"
                                value={limit}
                                onValueChange={setLimit}
                                nullable
                                min={1}
                                placeholder={t("noLimit")}
                            />
                        </div>
                    </div>
                    {deal.quantity_sold > 0 ? (
                        <p className="text-muted-foreground text-meta">
                            {t("soldSoFar", { sold: formatNumber(deal.quantity_sold, locale) })}
                        </p>
                    ) : null}
                </div>
                <SheetFooter>
                    <Button variant="outline" onClick={onClose} disabled={update.isPending}>
                        {t("cancel")}
                    </Button>
                    <Button variant="primary" onClick={save} disabled={update.isPending || price === null || inverted || tooHigh}>
                        {t("save")}
                    </Button>
                </SheetFooter>
            </SheetContent>
        </SheetRoot>
    );
}

/** "12,000,000 → 9,870,000 (−20%)": the live preview under a price field (display only). */
export function PricePreview({
    regular,
    price,
    discount,
    format,
    locale,
}: {
    regular: number | null;
    price: number | null;
    discount: number | null;
    format: (minor: number) => string;
    locale: Locale;
}) {
    const t = useTranslations("Marketing.deals.sheet");
    if (regular === null) return null;
    return (
        <p
            className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-meta tabular-nums"
            data-testid="deal-price-preview"
        >
            <span className="line-through">{format(regular)}</span>
            <span aria-hidden="true" className="inline-block rtl:rotate-180">
                →
            </span>
            <span className="font-medium text-foreground">{price === null ? "—" : format(price)}</span>
            {discount !== null ? (
                <span className="rounded bg-destructive/10 px-1 font-medium text-destructive">
                    {t("discount", { percent: formatNumber(discount, locale) })}
                </span>
            ) : null}
        </p>
    );
}
