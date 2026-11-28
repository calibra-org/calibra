"use client";

import { dateToJalali, jalaliToDate } from "@calibra/shared/jalali";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { IconButton } from "#/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "#/components/ui/popover";
import { CalendarDays, ChevronEnd, ChevronStart, X } from "#/icons";
import { billingTodayIso, formatCalendarDate } from "#/lib/format";
import { cn } from "#/lib/utils";

/** A calendar month in the active calendar (Jalali under `fa`, Gregorian under `en`); `month` is 1-based. */
interface ViewMonth {
    year: number;
    month: number;
}

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

function toYmd(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function fromYmd(ymd: string): Date {
    return new Date(`${ymd.slice(0, 10)}T00:00:00Z`);
}

/** The view month that contains `ymd`. */
function monthOf(ymd: string, jalali: boolean): ViewMonth {
    const date = fromYmd(ymd);
    if (!jalali) return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
    const { jy, jm } = dateToJalali(date);
    return { year: jy, month: jm };
}

function shiftMonth({ year, month }: ViewMonth, delta: number): ViewMonth {
    const index = year * 12 + (month - 1) + delta;
    return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Every day of the view month as a UTC-midnight `Date`. */
function daysIn({ year, month }: ViewMonth, jalali: boolean): Date[] {
    const days: Date[] = [];
    if (!jalali) {
        const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
        for (let d = 1; d <= count; d++) days.push(new Date(Date.UTC(year, month - 1, d)));
        return days;
    }
    for (let d = 1; d <= 31; d++) {
        try {
            days.push(jalaliToDate(year, month, d));
        } catch {
            break;
        }
    }
    return days;
}

/**
 * A date field that speaks the operator's calendar: Jalali with Persian digits under `fa`, Gregorian
 * under `en` — unlike `<input type="date">`, which always shows the browser's Gregorian `mm/dd/yyyy`.
 * The value stays a `YYYY-MM-DD` string (empty when unset), so it drops in where a native date input
 * was. The month grid starts on Saturday under `fa` and Sunday under `en`.
 */
export function DateInput({
    value,
    onChange,
    id,
    min,
    max,
    placeholder,
    ariaLabel,
    clearable = true,
    className,
}: {
    value: string;
    onChange: (next: string) => void;
    id?: string;
    min?: string;
    max?: string;
    placeholder?: string;
    ariaLabel?: string;
    /** Show a clear (×) control while a date is set. */
    clearable?: boolean;
    className?: string;
}) {
    const locale = useLocale();
    const t = useTranslations("DateInput");
    const jalali = locale === "fa";
    const intlLocale = jalali ? "fa-IR" : "en-US";
    const today = billingTodayIso();
    const [open, setOpen] = useState(false);
    const [view, setView] = useState<ViewMonth>(() => monthOf(value || today, jalali));

    const days = daysIn(view, jalali);
    const weekStart = jalali ? 6 : 0;
    const lead = days.length > 0 ? (days[0].getUTCDay() - weekStart + 7) % 7 : 0;
    const title = new Intl.DateTimeFormat(intlLocale, { month: "long", year: "numeric", timeZone: "UTC" }).format(days[0]);
    const weekdays = Array.from({ length: 7 }, (_, i) =>
        new Intl.DateTimeFormat(intlLocale, { weekday: "narrow", timeZone: "UTC" }).format(
            /** 2026-11-01 is a Sunday; offset from it to the week's first day. */
            new Date(Date.UTC(2026, 10, 1 + ((weekStart + i) % 7))),
        ),
    );
    const dayLabel = (date: Date) => {
        const n = String(jalali ? dateToJalali(date).jd : date.getUTCDate());
        return jalali ? n.replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]) : n;
    };

    function pick(ymd: string) {
        onChange(ymd);
        setOpen(false);
    }

    return (
        <div className={cn("relative flex w-40 items-center", className)}>
            <Popover
                open={open}
                onOpenChange={(next) => {
                    if (next) setView(monthOf(value || today, jalali));
                    setOpen(next);
                }}
            >
                <PopoverTrigger
                    render={(props) => (
                        <button
                            {...props}
                            id={id}
                            type="button"
                            aria-label={ariaLabel}
                            className={cn(
                                "flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-input bg-background ps-3 text-start text-sm shadow-xs outline-none transition-[color,box-shadow,border-color] hover:border-ring/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40 data-[popup-open]:border-ring",
                                clearable && value ? "pe-9" : "pe-3",
                            )}
                        >
                            <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className={cn("truncate", !value && "text-muted-foreground/70")}>
                                {value ? formatCalendarDate(value, locale) : (placeholder ?? t("placeholder"))}
                            </span>
                        </button>
                    )}
                />
                <PopoverContent align="start" className="w-72 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                        <IconButton
                            variant="ghost"
                            size="sm"
                            aria-label={t("previousMonth")}
                            onClick={() => setView((v) => shiftMonth(v, -1))}
                        >
                            <ChevronStart className="size-4" aria-hidden="true" />
                        </IconButton>
                        <span className="font-medium text-sm">{title}</span>
                        <IconButton
                            variant="ghost"
                            size="sm"
                            aria-label={t("nextMonth")}
                            onClick={() => setView((v) => shiftMonth(v, 1))}
                        >
                            <ChevronEnd className="size-4" aria-hidden="true" />
                        </IconButton>
                    </div>
                    <div className="grid grid-cols-7 gap-0.5 text-center" role="grid" aria-label={title}>
                        {weekdays.map((w, i) => (
                            <span key={`${w}-${i}`} className="py-1 text-muted-foreground text-xs" aria-hidden="true">
                                {w}
                            </span>
                        ))}
                        {Array.from({ length: lead }, (_, i) => (
                            <span key={`lead-${i}`} aria-hidden="true" />
                        ))}
                        {days.map((date) => {
                            const ymd = toYmd(date);
                            const selected = ymd === value;
                            const disabled = (min !== undefined && ymd < min) || (max !== undefined && ymd > max);
                            return (
                                <button
                                    key={ymd}
                                    type="button"
                                    disabled={disabled}
                                    aria-pressed={selected}
                                    aria-label={formatCalendarDate(ymd, locale)}
                                    onClick={() => pick(ymd)}
                                    className={cn(
                                        "grid h-8 place-items-center rounded-md text-sm tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-35",
                                        selected
                                            ? "bg-primary font-medium text-primary-foreground"
                                            : "hover:bg-accent hover:text-accent-foreground",
                                        !selected && ymd === today && "ring-1 ring-primary/40",
                                    )}
                                >
                                    {dayLabel(date)}
                                </button>
                            );
                        })}
                    </div>
                    <div className="mt-2 flex justify-end border-border border-t pt-2">
                        <button
                            type="button"
                            disabled={(min !== undefined && today < min) || (max !== undefined && today > max)}
                            onClick={() => pick(today)}
                            className="rounded px-2 py-1 font-medium text-primary text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40"
                        >
                            {t("today")}
                        </button>
                    </div>
                </PopoverContent>
            </Popover>
            {clearable && value ? (
                <IconButton
                    variant="ghost"
                    size="xs"
                    aria-label={t("clear")}
                    onClick={() => onChange("")}
                    className="absolute end-1"
                >
                    <X className="size-3.5" aria-hidden="true" />
                </IconButton>
            ) : null}
        </div>
    );
}
