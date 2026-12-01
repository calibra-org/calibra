"use client";

import {
    type CalendarSystem,
    calendarForLocale,
    clampDay,
    type DayBounds,
    dayPresets,
    formatDateTime,
    formatDay,
    formatTime,
    isDayOutOfBounds,
    isIsoDay,
    isoToWallTime,
    parseTime,
    SHOP_TIME_ZONE,
    todayIn,
    wallTimeToIso,
} from "@raayti/shared/date-time";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Button, IconButton } from "../button";
import { DialogContent, DialogFooter, DialogHeader, DialogRoot, DialogTitle } from "../dialog";
import { CalendarDays, Clock, X } from "../icons";
import { cn } from "../lib/cn";

import { CalendarMonth } from "./calendar-month";
import { TimeSelect } from "./time-select";

export { CalendarMonth, type CalendarMonthProps } from "./calendar-month";
export { TimeSelect, type TimeSelectProps } from "./time-select";

interface TriggerProps {
    id?: string;
    icon: ReactNode;
    text: string | null;
    placeholder: string;
    disabled?: boolean;
    invalid?: boolean;
    clearLabel: string;
    onOpen: () => void;
    onClear: (() => void) | null;
    className?: string;
    "aria-label"?: string;
    "aria-describedby"?: string;
}

/** The field face every picker shares: a form-height button with the value (or placeholder) and an optional ×. */
function PickerTrigger({
    id,
    icon,
    text,
    placeholder,
    disabled,
    invalid,
    clearLabel,
    onOpen,
    onClear,
    className,
    "aria-label": ariaLabel,
    "aria-describedby": ariaDescribedBy,
}: TriggerProps) {
    return (
        <div className={cn("relative flex w-full min-w-0 items-center", className)}>
            <button
                id={id}
                type="button"
                disabled={disabled}
                aria-haspopup="dialog"
                aria-label={ariaLabel === undefined ? undefined : `${ariaLabel}${text ? `: ${text}` : ""}`}
                data-invalid={invalid ? "" : undefined}
                aria-describedby={ariaDescribedBy}
                onClick={onOpen}
                className={cn(
                    "flex h-8 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-field ps-2.5 text-start text-ui outline-none transition-[color,box-shadow,border-color] pointer-coarse:h-9",
                    "hover:border-ring/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20",
                    "data-[invalid]:border-destructive data-[invalid]:focus-visible:ring-destructive/30",
                    "disabled:pointer-events-none disabled:opacity-50",
                    onClear !== null && text ? "pe-9" : "pe-3",
                )}
            >
                <span className="shrink-0 text-muted-foreground [&_svg]:size-4" aria-hidden="true">
                    {icon}
                </span>
                <span className={cn("truncate", !text && "text-muted-foreground/70")}>{text || placeholder}</span>
            </button>
            {onClear !== null && text && !disabled ? (
                <IconButton variant="ghost" size="xs" aria-label={clearLabel} onClick={onClear} className="absolute end-1">
                    <X className="size-3.5" aria-hidden="true" />
                </IconButton>
            ) : null}
        </div>
    );
}

function useCalendarLocale(override?: CalendarSystem) {
    const locale = useLocale();
    return { locale, calendar: override ?? calendarForLocale(locale) };
}

function PresetChips({ items }: { items: { key: string; label: string; disabled?: boolean; onPick: () => void }[] }) {
    return (
        <div className="flex flex-wrap gap-1.5">
            {items.map((item) => (
                <Button key={item.key} type="button" variant="outline" size="xs" disabled={item.disabled} onClick={item.onPick}>
                    {item.label}
                </Button>
            ))}
        </div>
    );
}

interface CommonProps {
    id?: string;
    /** Dialog title, and the trigger's accessible name prefix. */
    label?: string;
    placeholder?: string;
    disabled?: boolean;
    invalid?: boolean;
    /** Show a × on the field and a Clear action in the dialog while a value is set. Default true. */
    clearable?: boolean;
    className?: string;
    "aria-label"?: string;
    "aria-describedby"?: string;
}

export interface DatePickerProps extends CommonProps {
    /** Gregorian ISO day `YYYY-MM-DD`, or `null` / `""` when unset. */
    value: string | null;
    onChange: (next: string | null) => void;
    /** Inclusive ISO-day bounds. */
    min?: string | null;
    max?: string | null;
    /** Force a calendar (default: Jalali under `fa`, Gregorian otherwise). */
    calendar?: CalendarSystem;
    /** The zone "today" is read in. Default {@link SHOP_TIME_ZONE}. */
    timeZone?: string;
}

/**
 * Single-day field that opens a dialog with the month grid (Jalali + Persian digits under `fa`)
 * and quick picks (today, tomorrow, next week, end of month). Picking a day commits and closes.
 * Value in and out: a Gregorian ISO day, so it replaces `<input type="date">` without touching the
 * API contract.
 */
export function DatePicker({
    value,
    onChange,
    min,
    max,
    calendar: calendarOverride,
    timeZone = SHOP_TIME_ZONE,
    label,
    placeholder,
    clearable = true,
    ...rest
}: DatePickerProps) {
    const t = useTranslations("PanelKit.datePicker");
    const { locale, calendar } = useCalendarLocale(calendarOverride);
    const [open, setOpen] = useState(false);
    const [focused, setFocused] = useState<string | null>(null);
    const current = isIsoDay(value) ? value : null;
    const bounds: DayBounds = { min, max };
    const today = todayIn(timeZone);

    function pick(ymd: string) {
        onChange(ymd);
        setOpen(false);
    }

    return (
        <>
            <PickerTrigger
                {...rest}
                icon={<CalendarDays />}
                text={current ? formatDay(current, locale, { calendar }) : null}
                placeholder={placeholder ?? t("pickDate")}
                clearLabel={t("clear")}
                onOpen={() => {
                    setFocused(clampDay(current ?? today, bounds));
                    setOpen(true);
                }}
                onClear={clearable ? () => onChange(null) : null}
                aria-label={rest["aria-label"] ?? label}
            />
            <DialogRoot open={open} onOpenChange={setOpen}>
                <DialogContent size="sm" className="gap-3 p-4">
                    <DialogHeader>
                        <DialogTitle className="text-base">{label ?? t("pickDate")}</DialogTitle>
                    </DialogHeader>
                    <PresetChips
                        items={dayPresets(today, calendar).map((preset) => ({
                            key: preset.key,
                            label: t(`preset.${preset.key}`),
                            disabled: isDayOutOfBounds(preset.ymd, bounds),
                            onPick: () => pick(preset.ymd),
                        }))}
                    />
                    {focused !== null ? (
                        <CalendarMonth
                            calendar={calendar}
                            locale={locale}
                            selected={current}
                            focused={focused}
                            onFocusedChange={setFocused}
                            onSelect={pick}
                            today={today}
                            bounds={bounds}
                            autoFocus
                            labels={{ previousMonth: t("previousMonth"), nextMonth: t("nextMonth") }}
                        />
                    ) : null}
                    <DialogFooter>
                        {clearable && current ? (
                            <Button
                                type="button"
                                variant="ghost"
                                className="me-auto"
                                onClick={() => {
                                    onChange(null);
                                    setOpen(false);
                                }}
                            >
                                {t("clear")}
                            </Button>
                        ) : null}
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </DialogRoot>
        </>
    );
}
DatePicker.displayName = "DatePicker";

export interface DateTimePickerProps extends CommonProps {
    /** ISO instant (UTC), or `null` when unset. */
    value: string | null;
    onChange: (next: string | null) => void;
    /** The wall-clock zone the operator picks in and reads back. Default {@link SHOP_TIME_ZONE}. */
    timeZone?: string;
    /** Time used when a day is picked before any time (`HH:MM`). Default `00:00`. */
    defaultTime?: string;
    /** Inclusive ISO-day bounds (in the zone). */
    min?: string | null;
    max?: string | null;
    calendar?: CalendarSystem;
    minuteStep?: number;
}

/**
 * Date + time field: a dialog with presets (now, today, tomorrow, next week, end of month), the
 * month grid beside a 24h time select, and Apply. The operator picks wall time in the shop's zone
 * (Tehran by default, whatever the laptop's zone is); the value stored is the UTC ISO instant.
 */
export function DateTimePicker({
    value,
    onChange,
    timeZone = SHOP_TIME_ZONE,
    defaultTime = "00:00",
    min,
    max,
    calendar: calendarOverride,
    minuteStep = 5,
    label,
    placeholder,
    clearable = true,
    ...rest
}: DateTimePickerProps) {
    const t = useTranslations("PanelKit.datePicker");
    const { locale, calendar } = useCalendarLocale(calendarOverride);
    const [open, setOpen] = useState(false);
    const [day, setDay] = useState<string | null>(null);
    const [time, setTime] = useState<string | null>(null);
    const [focused, setFocused] = useState<string>("");
    const bounds: DayBounds = { min, max };
    const wall = isoToWallTime(value, timeZone);
    const today = todayIn(timeZone);
    const staged = day !== null && time !== null ? wallTimeToIso({ ymd: day, time }, timeZone) : null;

    function openDialog() {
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
            label: t("preset.now"),
            disabled: isDayOutOfBounds(today, bounds),
            onPick: () => {
                const now = isoToWallTime(new Date().toISOString(), timeZone)!;
                setDay(now.ymd);
                setFocused(now.ymd);
                setTime(now.time);
            },
        },
        ...dayPresets(today, calendar).map((preset) => ({
            key: preset.key,
            label: t(`preset.${preset.key}`),
            disabled: isDayOutOfBounds(preset.ymd, bounds),
            onPick: () => pickDay(preset.ymd),
        })),
    ];

    return (
        <>
            <PickerTrigger
                {...rest}
                icon={<CalendarDays />}
                text={value ? formatDateTime(value, locale, { timeZone, calendar }) || null : null}
                placeholder={placeholder ?? t("pickDateTime")}
                clearLabel={t("clear")}
                onOpen={openDialog}
                onClear={clearable ? () => onChange(null) : null}
                aria-label={rest["aria-label"] ?? label}
            />
            <DialogRoot open={open} onOpenChange={setOpen}>
                <DialogContent size="lg" className="gap-3 p-4">
                    <DialogHeader>
                        <DialogTitle className="text-base">{label ?? t("pickDateTime")}</DialogTitle>
                        <p className="text-muted-foreground text-sm" aria-live="polite">
                            {staged ? formatDateTime(staged, locale, { timeZone, calendar }) : t("nothingPicked")}
                            {timeZone === SHOP_TIME_ZONE ? <span className="ms-1.5 text-xs">({t("tehranTime")})</span> : null}
                        </p>
                    </DialogHeader>
                    <PresetChips items={presets} />
                    <div className="grid gap-4 sm:grid-cols-[1fr_13rem]">
                        {focused !== "" ? (
                            <CalendarMonth
                                calendar={calendar}
                                locale={locale}
                                selected={day}
                                focused={focused}
                                onFocusedChange={setFocused}
                                onSelect={pickDay}
                                today={today}
                                bounds={bounds}
                                autoFocus
                                labels={{ previousMonth: t("previousMonth"), nextMonth: t("nextMonth") }}
                            />
                        ) : null}
                        <TimeSelect
                            value={time}
                            onChange={setTime}
                            locale={locale}
                            minuteStep={minuteStep}
                            labels={timeLabels(t)}
                        />
                    </div>
                    <DialogFooter>
                        {clearable && value ? (
                            <Button
                                type="button"
                                variant="ghost"
                                className="me-auto"
                                onClick={() => {
                                    onChange(null);
                                    setOpen(false);
                                }}
                            >
                                {t("clear")}
                            </Button>
                        ) : null}
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            type="button"
                            disabled={staged === null}
                            onClick={() => {
                                onChange(staged);
                                setOpen(false);
                            }}
                        >
                            {t("apply")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </DialogRoot>
        </>
    );
}
DateTimePicker.displayName = "DateTimePicker";

export interface TimePickerProps extends CommonProps {
    /** `HH:MM` (24h), or `null` / `""` when unset. */
    value: string | null;
    onChange: (next: string | null) => void;
    /** Offer and accept `24:00` (end of day). */
    allowEndOfDay?: boolean;
    minuteStep?: number;
}

/**
 * Time-of-day field from the same family: the trigger shows «۱۴:۳۰» (Persian digits under `fa`) and
 * opens a small dialog with the typed field and hour / minute grids. Replaces `<input type="time">`;
 * the value stays ASCII `HH:MM`.
 */
export function TimePicker({
    value,
    onChange,
    allowEndOfDay = false,
    minuteStep = 5,
    label,
    placeholder,
    clearable = true,
    ...rest
}: TimePickerProps) {
    const t = useTranslations("PanelKit.datePicker");
    const locale = useLocale();
    const [open, setOpen] = useState(false);
    const [staged, setStaged] = useState<string | null>(null);
    const current = value && parseTime(value, { allowEndOfDay }) !== null ? value : null;

    return (
        <>
            <PickerTrigger
                {...rest}
                icon={<Clock />}
                text={current ? formatTime(current, locale) : null}
                placeholder={placeholder ?? t("pickTime")}
                clearLabel={t("clear")}
                onOpen={() => {
                    setStaged(current);
                    setOpen(true);
                }}
                onClear={clearable ? () => onChange(null) : null}
                aria-label={rest["aria-label"] ?? label}
            />
            <DialogRoot open={open} onOpenChange={setOpen}>
                <DialogContent size="sm" className="gap-3 p-4">
                    <DialogHeader>
                        <DialogTitle className="text-base">{label ?? t("pickTime")}</DialogTitle>
                    </DialogHeader>
                    <TimeSelect
                        value={staged}
                        onChange={setStaged}
                        locale={locale}
                        allowEndOfDay={allowEndOfDay}
                        minuteStep={minuteStep}
                        labels={timeLabels(t)}
                    />
                    <DialogFooter>
                        {clearable && current ? (
                            <Button
                                type="button"
                                variant="ghost"
                                className="me-auto"
                                onClick={() => {
                                    onChange(null);
                                    setOpen(false);
                                }}
                            >
                                {t("clear")}
                            </Button>
                        ) : null}
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            {t("cancel")}
                        </Button>
                        <Button
                            variant="primary"
                            type="button"
                            disabled={staged === null}
                            onClick={() => {
                                onChange(staged);
                                setOpen(false);
                            }}
                        >
                            {t("apply")}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </DialogRoot>
        </>
    );
}
TimePicker.displayName = "TimePicker";

function timeLabels(t: (key: string) => string) {
    return {
        time: t("time"),
        hour: t("hour"),
        minute: t("minute"),
        placeholder: t("timePlaceholder"),
        invalid: t("invalidTime"),
        endOfDay: t("endOfDay"),
    };
}
