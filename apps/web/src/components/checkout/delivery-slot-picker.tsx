"use client";

import { cn } from "@calibra/shared";
import { CalendarClock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Price } from "#/components/money";
import { dayCardLabel, dayPrice, firstAvailableDay, reasonKey, type SlotDay, windowLabel } from "#/lib/delivery-slots";
import { localDigits } from "#/lib/format";

/**
 * Digikala-style delivery time picker: a horizontally scrolling row of day cards (weekday, Jalali
 * date for Persian, the day's "from" price) and, under it, the chosen day's time windows as radios.
 * Closed, full or too-late days and windows stay visible but disabled, with the reason. Prices are
 * the API's numbers: the rate's price plus the day / window surcharge it reports.
 */
export function DeliverySlotPicker({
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
        return <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">{t("noDays")}</p>;
    }

    return (
        <div className="space-y-4" data-testid="delivery-slots">
            <fieldset className="scrollbar-none -mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 pb-1">
                <legend className="sr-only">{t("chooseDay")}</legend>
                {days.map((day) => {
                    const label = dayCardLabel(day.date, locale);
                    const price = dayPrice(day, baseCost);
                    const isActive = day.date === active?.date;
                    return (
                        <label
                            key={day.date}
                            data-testid="slot-day"
                            className={cn(
                                "flex w-24 shrink-0 cursor-pointer flex-col items-center gap-0.5 rounded-lg border px-2 py-3 text-center transition has-focus-visible:ring-4 has-focus-visible:ring-ring",
                                isActive
                                    ? "border-accent-ink bg-accent-soft ring-1 ring-accent-ink"
                                    : "border-border-strong bg-surface hover:bg-muted",
                                !day.available && "cursor-not-allowed opacity-50 hover:bg-surface",
                            )}
                        >
                            <input
                                type="radio"
                                name="delivery-day"
                                className="sr-only"
                                checked={isActive}
                                disabled={disabled || !day.available}
                                aria-label={
                                    day.available ? label.full : `${label.full} — ${t(`reasons.${reasonKey(day.reason)}`)}`
                                }
                                onChange={() => setActiveDate(day.date)}
                            />
                            <span className="text-xs text-muted-foreground">{label.weekday}</span>
                            <span className="text-sm font-bold text-foreground">{label.dayMonth}</span>
                            {price === null ? (
                                <span className="text-2xs text-muted-foreground">{t(`reasons.${reasonKey(day.reason)}`)}</span>
                            ) : price === 0 ? (
                                <span className="text-2xs font-semibold text-success-ink">{t("free")}</span>
                            ) : (
                                <Price value={price} className="text-2xs font-semibold text-muted-foreground" />
                            )}
                        </label>
                    );
                })}
            </fieldset>

            {active ? (
                <fieldset className="space-y-2" aria-describedby={error ? "slot-error" : undefined}>
                    <legend className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
                        <CalendarClock aria-hidden="true" className="size-4 text-muted-foreground" />
                        {t("chooseWindow", { day: dayCardLabel(active.date, locale).full })}
                    </legend>
                    {active.windows.map((window) => {
                        const checked = selected?.date === active.date && selected.window_id === window.id;
                        return (
                            <label
                                key={window.id}
                                data-testid="slot-window"
                                className={cn(
                                    "flex cursor-pointer items-center gap-3 rounded-lg border bg-surface px-4 py-3 transition",
                                    checked
                                        ? "border-accent-ink ring-1 ring-accent-ink"
                                        : "border-border-strong hover:bg-muted/60",
                                    !window.available && "cursor-not-allowed opacity-55 hover:bg-surface",
                                )}
                            >
                                <input
                                    type="radio"
                                    name="delivery-window"
                                    checked={checked}
                                    disabled={disabled || !window.available}
                                    onChange={() => onSelect(active.date, window.id)}
                                    className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border border-border-strong bg-field transition checked:border-[6px] checked:border-accent-ink focus-visible:ring-4 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed"
                                />
                                <span className="flex-1 text-sm font-medium text-foreground">
                                    {windowLabel(window.starts_at, window.ends_at, locale)}
                                </span>
                                {!window.available ? (
                                    <span className="text-xs text-muted-foreground">
                                        {t(`reasons.${reasonKey(window.reason)}`)}
                                    </span>
                                ) : window.remaining !== null && window.remaining <= 3 ? (
                                    <span className="text-xs font-semibold text-warning-ink">
                                        {t("remaining", { count: localDigits(window.remaining, locale) })}
                                    </span>
                                ) : null}
                                {window.available && window.total_surcharge > 0 ? (
                                    <span className="text-xs text-muted-foreground">
                                        + <Price value={window.total_surcharge} className="text-xs" />
                                    </span>
                                ) : null}
                            </label>
                        );
                    })}
                </fieldset>
            ) : null}
            {error ? (
                <p id="slot-error" role="alert" className="text-xs text-danger-ink">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
