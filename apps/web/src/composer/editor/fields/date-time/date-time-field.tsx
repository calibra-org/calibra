"use client";

import {
    calendarForLocale,
    clampDay,
    type DayBounds,
    dayPresets,
    formatDateTime,
    isDayOutOfBounds,
    isoToWallTime,
    SHOP_TIME_ZONE,
    todayIn,
    wallTimeToIso,
} from "@calibra/shared/date-time";
import { CalendarDays, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Button, chipClasses, cn, fieldClasses, IconButton, Sheet } from "../../ui";

import { CalendarGrid, TimeEntry } from "./parts";

export interface DateTimeFieldProps {
    id: string;
    /** Sheet title and the trigger's accessible name prefix. */
    label: string;
    /** ISO instant (UTC), or `null`. */
    value: string | null;
    onChange: (next: string | null) => void;
    /** Wall-clock zone the merchant picks in and reads back. Default the shop's ({@link SHOP_TIME_ZONE}). */
    timeZone?: string;
    /** Time set when a day is picked before any time (`HH:MM`). */
    defaultTime?: string;
    /** Inclusive ISO-day bounds in the zone (e.g. an end's `min` is its start's day). */
    bounds?: DayBounds;
    disabled?: boolean;
    invalid?: boolean;
    describedBy?: string;
}

/**
 * The editor's date + time field: a field-height chip that shows the value the way the merchant
 * reads dates («۱۰ آذر ۱۴۰۵، ۱۴:۳۰» in Persian, Gregorian in English) and opens a sheet (a bottom
 * sheet on phones, a centred dialog from `md`) with presets, a Jalali / Gregorian month grid, a 24h
 * time entry, Clear and Apply. Mirrors the operator panels' `DateTimePicker` interaction on the
 * editor's own primitives; the logic is `@calibra/shared/date-time`. Wall time is the shop's zone
 * (Tehran), never the browser's, and the value is the UTC ISO instant the package stores.
 */
export function DateTimeField({
    id,
    label,
    value,
    onChange,
    timeZone = SHOP_TIME_ZONE,
    defaultTime = "00:00",
    bounds,
    disabled = false,
    invalid = false,
    describedBy,
}: DateTimeFieldProps) {
    const t = useTranslations("composer.datePicker");
    const locale = useLocale();
    const calendar = calendarForLocale(locale);
    const dir = locale === "fa" ? "rtl" : "ltr";
    const [open, setOpen] = useState(false);
    const [day, setDay] = useState<string | null>(null);
    const [time, setTime] = useState<string | null>(null);
    const [focused, setFocused] = useState("");
    const today = todayIn(timeZone);
    const shown = value ? formatDateTime(value, locale, { timeZone, calendar }) : "";
    const staged = day !== null && time !== null ? wallTimeToIso({ ymd: day, time }, timeZone) : null;

    function openSheet() {
        const wall = isoToWallTime(value, timeZone);
        setDay(wall?.ymd ?? null);
        setTime(wall?.time ?? null);
        setFocused(clampDay(wall?.ymd ?? today, bounds));
        setOpen(true);
    }

    function pickDay(ymd: string) {
        setDay(ymd);
        setFocused(ymd);
        if (time === null) setTime(defaultTime);
    }

    const presets = [
        {
            key: "now",
            disabled: isDayOutOfBounds(today, bounds),
            pick: () => {
                const now = isoToWallTime(new Date().toISOString(), timeZone)!;
                setDay(now.ymd);
                setFocused(now.ymd);
                setTime(now.time);
            },
        },
        ...dayPresets(today, calendar).map((preset) => ({
            key: preset.key,
            disabled: isDayOutOfBounds(preset.ymd, bounds),
            pick: () => pickDay(preset.ymd),
        })),
    ];

    return (
        <div className="relative flex items-center">
            <button
                id={id}
                type="button"
                disabled={disabled}
                aria-haspopup="dialog"
                aria-label={shown ? `${label}: ${shown}` : label}
                data-invalid={invalid ? "" : undefined}
                aria-describedby={describedBy}
                onClick={openSheet}
                className={fieldClasses({
                    invalid,
                    className: cn("flex h-11 items-center gap-2 text-start", value && !disabled ? "pe-10" : null),
                })}
            >
                <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className={cn("truncate", !shown && "text-muted-foreground")}>{shown || t("placeholder")}</span>
            </button>
            {value && !disabled ? (
                <IconButton
                    size="sm"
                    label={t("clearValue", { label })}
                    onClick={() => onChange(null)}
                    className="absolute end-1"
                >
                    <X aria-hidden="true" className="size-4" />
                </IconButton>
            ) : null}
            <Sheet
                open={open}
                onOpenChange={setOpen}
                side="bottom"
                size="lg"
                detent="full"
                title={label}
                description={
                    <span aria-live="polite">
                        {staged ? formatDateTime(staged, locale, { timeZone, calendar }) : t("nothing")}
                        {timeZone === SHOP_TIME_ZONE ? ` · ${t("tehranTime")}` : null}
                    </span>
                }
                footer={
                    <div className="flex w-full items-center gap-2">
                        {value ? (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    onChange(null);
                                    setOpen(false);
                                }}
                            >
                                {t("clear")}
                            </Button>
                        ) : null}
                        <span className="flex-1" />
                        <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                        <Button
                            size="sm"
                            disabled={staged === null}
                            onClick={() => {
                                onChange(staged);
                                setOpen(false);
                            }}
                        >
                            {t("apply")}
                        </Button>
                    </div>
                }
            >
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap gap-1.5">
                        {presets.map((preset) => (
                            <button
                                key={preset.key}
                                type="button"
                                disabled={preset.disabled}
                                onClick={preset.pick}
                                className={chipClasses({ className: "disabled:opacity-40" })}
                            >
                                {t(`preset.${preset.key}`)}
                            </button>
                        ))}
                    </div>
                    <div className="grid gap-5 md:grid-cols-[1fr_15rem]">
                        {focused !== "" ? (
                            <CalendarGrid
                                calendar={calendar}
                                locale={locale}
                                dir={dir}
                                selected={day}
                                focused={focused}
                                onFocusedChange={setFocused}
                                onSelect={pickDay}
                                today={today}
                                bounds={bounds}
                                labels={{ previousMonth: t("previousMonth"), nextMonth: t("nextMonth") }}
                            />
                        ) : null}
                        <TimeEntry
                            value={time}
                            onChange={setTime}
                            locale={locale}
                            labels={{
                                time: t("time"),
                                hour: t("hour"),
                                minute: t("minute"),
                                placeholder: t("timePlaceholder"),
                                invalid: t("invalidTime"),
                            }}
                        />
                    </div>
                </div>
            </Sheet>
        </div>
    );
}
