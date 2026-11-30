"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { Clock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { dayCardLabel, dayPrice, firstAvailableDay, reasonKey, type SlotDay, windowLabel } from "#/lib/delivery-slots";
import { localDigits } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Amount } from "../ui/amount";
import { RadioGroup } from "../ui/controls";
import { FOCUS_RING } from "../ui/styles";

/**
 * The delivery-time picker for scheduled (own-courier) methods: a scrolling row of day cards
 * (weekday, date — Jalali in Persian — and the day's "from" price on a soft chip), then the chosen
 * day's time windows as radio rows. Both are Base UI radio groups (arrow keys move the choice); the
 * day cards use Base UI `Radio.Root` directly as the card surface because the bazaar `RadioGroup`
 * lays options out as rows, not as a horizontal strip of tiles. Closed, full or too-late days and
 * windows stay visible but disabled, with the reason. Each window shows its own surcharge as
 * "+amount"; the chosen slot's cost comes back in the totals.
 */
export function SlotPicker({
    days,
    baseCost,
    selected,
    onSelect,
    disabled,
    error,
}: {
    days: SlotDay[];
    baseCost: number;
    selected: { date: string; window_id: number } | null;
    onSelect: (date: string, windowId: number) => void;
    disabled?: boolean;
    error?: string | null;
}) {
    const t = useTranslations("delivery");
    const locale = useLocale();
    const [activeDate, setActiveDate] = useState<string | null>(
        selected?.date ?? firstAvailableDay(days)?.date ?? days[0]?.date ?? null,
    );
    const active = days.find((day) => day.date === activeDate) ?? days[0];

    if (days.length === 0) {
        return <p className="rounded-card bg-muted px-4 py-3 text-body-sm text-muted-foreground">{t("noDays")}</p>;
    }

    const hasSurcharge = days.some((day) => day.windows.some((window) => window.available && window.total_surcharge > 0));

    return (
        <div className="space-y-3" data-testid="delivery-slots">
            <BaseRadioGroup
                value={active?.date ?? null}
                onValueChange={(next) => setActiveDate(String(next))}
                aria-label={t("chooseDay")}
                data-drag-scroll=""
                className="-mx-4 flex gap-2 overflow-x-auto scrollbar-none px-4 pt-0.5 pb-1 lg:mx-0 lg:px-0.5"
            >
                {days.map((day) => {
                    const label = dayCardLabel(day.date, locale);
                    const price = dayPrice(day, baseCost);
                    const reason = t(`reasons.${reasonKey(day.reason)}`);
                    return (
                        <Radio.Root
                            key={day.date}
                            value={day.date}
                            disabled={disabled || !day.available}
                            data-testid="slot-day"
                            className={cn(
                                "relative flex w-23 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-tile border border-border bg-surface px-1.5 pt-2.5 pb-1.5 text-center transition-colors hover:border-border-strong",
                                "data-checked:border-foreground data-checked:ring-1 data-checked:ring-foreground",
                                "data-disabled:cursor-not-allowed data-disabled:opacity-50",
                                FOCUS_RING,
                            )}
                        >
                            <span className="text-body-sm text-muted-foreground in-data-checked:font-bold in-data-checked:text-foreground">
                                {label.weekday}
                            </span>
                            <span className="text-title-sm font-bold text-foreground">{label.dayMonth}</span>
                            <span
                                className={cn(
                                    "mt-0.5 flex min-h-7 w-full items-center justify-center rounded-card px-1",
                                    price === null ? "bg-transparent" : "bg-muted",
                                )}
                            >
                                {price === null ? (
                                    <span className="text-caption text-muted-foreground">{reason}</span>
                                ) : price === 0 ? (
                                    <span className="text-caption font-bold text-success-ink">{t("free")}</span>
                                ) : (
                                    <Amount value={price} size="sm" className="text-caption text-foreground" />
                                )}
                            </span>
                        </Radio.Root>
                    );
                })}
            </BaseRadioGroup>

            {active ? (
                <div aria-describedby={error ? "bazaar-slot-error" : undefined}>
                    <p className="mb-1 flex items-center gap-2 text-body-sm font-bold text-foreground">
                        <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
                        {t("chooseWindow", { day: dayCardLabel(active.date, locale).full })}
                    </p>
                    <RadioGroup
                        key={active.date}
                        label={t("chooseWindow", { day: dayCardLabel(active.date, locale).full })}
                        name="bazaar-delivery-window"
                        value={selected?.date === active.date ? String(selected.window_id) : null}
                        onValueChange={(value) => onSelect(active.date, Number(value))}
                        options={active.windows.map((window) => ({
                            value: String(window.id),
                            disabled: disabled || !window.available,
                            label: <span data-testid="slot-window">{windowLabel(window.starts_at, window.ends_at, locale)}</span>,
                            end: (
                                <span className="flex items-center gap-2">
                                    {!window.available ? (
                                        <span className="text-body-sm text-muted-foreground">
                                            {t(`reasons.${reasonKey(window.reason)}`)}
                                        </span>
                                    ) : window.remaining !== null && window.remaining <= 3 ? (
                                        <span className="text-body-sm font-bold text-warning-ink">
                                            {t("remaining", { count: localDigits(window.remaining, locale) })}
                                        </span>
                                    ) : null}
                                    {window.available && window.total_surcharge > 0 ? (
                                        <span
                                            data-testid="slot-surcharge"
                                            className="inline-flex items-baseline gap-0.5 rounded-pill bg-muted px-2 py-0.5 text-body-sm text-foreground"
                                        >
                                            +<Amount value={window.total_surcharge} size="sm" className="font-medium" />
                                        </span>
                                    ) : null}
                                </span>
                            ),
                        }))}
                    />
                </div>
            ) : null}
            {hasSurcharge ? <p className="text-caption text-muted-foreground">{t("slotSurchargeNote")}</p> : null}
            {error ? (
                <p id="bazaar-slot-error" role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
