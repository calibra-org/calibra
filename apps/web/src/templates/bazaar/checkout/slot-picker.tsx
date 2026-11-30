"use client";

import { Clock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { dayCardLabel, dayPrice, firstAvailableDay, reasonKey, type SlotDay, windowLabel } from "#/lib/delivery-slots";
import { localDigits } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Amount } from "../ui/amount";

/**
 * The delivery-time picker: a scrolling row of day cards (weekday, date — Jalali in Persian — and
 * the day's "from" price on a soft chip), then the chosen day's time windows as radio rows. Closed,
 * full or too-late days and windows stay visible but disabled, with the reason. Prices are the API's:
 * the rate's price plus the surcharges it reports; the chosen slot's cost comes back in the totals.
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

    return (
        <div className="space-y-3" data-testid="delivery-slots">
            <fieldset className="-mx-4 min-w-0 lg:mx-0">
                <legend className="sr-only">{t("chooseDay")}</legend>
                <div className="relative flex gap-2 overflow-x-auto scrollbar-none px-4 pt-0.5 pb-1 lg:px-0.5">
                    {days.map((day) => {
                        const label = dayCardLabel(day.date, locale);
                        const price = dayPrice(day, baseCost);
                        const isActive = day.date === active?.date;
                        const reason = t(`reasons.${reasonKey(day.reason)}`);
                        return (
                            <label
                                key={day.date}
                                data-testid="slot-day"
                                className={cn(
                                    "relative flex w-23 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-tile border px-1.5 pt-2.5 pb-1.5 text-center transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                                    isActive
                                        ? "border-foreground ring-1 ring-foreground"
                                        : "border-border hover:border-border-strong",
                                    !day.available && "cursor-not-allowed opacity-50",
                                )}
                            >
                                <input
                                    type="radio"
                                    name="bazaar-delivery-day"
                                    className="sr-only"
                                    checked={isActive}
                                    disabled={disabled || !day.available}
                                    aria-label={day.available ? label.full : `${label.full} — ${reason}`}
                                    onChange={() => setActiveDate(day.date)}
                                />
                                <span
                                    className={cn(
                                        "text-body-sm",
                                        isActive ? "font-bold text-foreground" : "text-muted-foreground",
                                    )}
                                >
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
                            </label>
                        );
                    })}
                </div>
            </fieldset>

            {active ? (
                <fieldset aria-describedby={error ? "bazaar-slot-error" : undefined} className="divide-y divide-divider">
                    <legend className="mb-1 flex items-center gap-2 text-body-sm font-bold text-foreground">
                        <Clock aria-hidden="true" className="size-4 text-muted-foreground" />
                        {t("chooseWindow", { day: dayCardLabel(active.date, locale).full })}
                    </legend>
                    {active.windows.map((window) => {
                        const checked = selected?.date === active.date && selected.window_id === window.id;
                        return (
                            <label
                                key={window.id}
                                data-testid="slot-window"
                                className={cn(
                                    "flex min-h-13 cursor-pointer items-center gap-3 py-2",
                                    !window.available && "cursor-not-allowed opacity-55",
                                )}
                            >
                                <input
                                    type="radio"
                                    name="bazaar-delivery-window"
                                    checked={checked}
                                    disabled={disabled || !window.available}
                                    onChange={() => onSelect(active.date, window.id)}
                                    className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-control-border bg-field transition-[border] checked:border-[6px] checked:border-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed"
                                />
                                <span className="flex-1 text-body text-foreground">
                                    {windowLabel(window.starts_at, window.ends_at, locale)}
                                </span>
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
                                    <span className="inline-flex items-baseline gap-0.5 text-body-sm text-muted-foreground">
                                        +<Amount value={window.total_surcharge} size="sm" className="font-medium" />
                                    </span>
                                ) : null}
                            </label>
                        );
                    })}
                </fieldset>
            ) : null}
            {error ? (
                <p id="bazaar-slot-error" role="alert" className="text-body-sm text-danger-ink">
                    {error}
                </p>
            ) : null}
        </div>
    );
}
