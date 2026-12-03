"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { DatePickerDialog, formatValueOnly } from "#/components/ui/date-picker";
import type { DateFilterValue } from "#/components/ui/date-picker/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { Calendar, CalendarRange, Check, ChevronDown } from "#/icons";
import { cn } from "#/lib/utils";

import { DATE_PRESETS, type DatePreset, presetOf, presetValue, recentMonths, recentYears } from "./library-model";

/** How many months the quick list offers after «این ماه» and «ماه گذشته». */
const RECENT_MONTHS = 6;
const RECENT_YEARS = 2;

interface MediaDateFilterProps {
    value: DateFilterValue | null;
    onChange: (next: DateFilterValue | null) => void;
    className?: string;
}

/**
 * «تاریخ بارگذاری»: one menu for every way to scope the library by date, in the locale's calendar
 * (Jalali in Persian). Quick picks (today, the last 7 / 30 days, this and last month), the recent
 * months by name («مهر ۱۴۰۵»…), whole years, and «بازهٔ دلخواه…», which opens the admin's shared
 * date picker on a day range. The trigger names the choice («۷ روز اخیر», «آبان ۱۴۰۵»).
 */
export function MediaDateFilter({ value, onChange, className }: MediaDateFilterProps) {
    const t = useTranslations("Media.library.date");
    const locale = useLocale() as "fa" | "en";
    const [customOpen, setCustomOpen] = useState(false);
    /** Computed once per mount: the menu's months are relative to today. */
    const { months, years } = useMemo(
        () => ({ months: recentMonths(locale, RECENT_MONTHS), years: recentYears(locale, RECENT_YEARS) }),
        [locale],
    );
    const active = value === null ? null : JSON.stringify(value);
    const preset = value === null ? null : presetOf(value, locale);
    const label = triggerLabel(value, preset, locale, t);

    const item = (next: DateFilterValue | null, text: string) => {
        const selected = (next === null ? null : JSON.stringify(next)) === active;
        return (
            <DropdownMenuItem key={text} onClick={() => onChange(next)} aria-checked={selected} role="menuitemradio">
                <Check className={cn("size-4", selected ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                {text}
            </DropdownMenuItem>
        );
    };

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    className={cn(
                        "inline-flex h-7 min-w-0 items-center gap-2 rounded-md border border-input bg-field px-2.5 text-start text-ui outline-none transition-colors",
                        "hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
                        value !== null && "bg-selected",
                        className,
                    )}
                    aria-label={t("label")}
                >
                    <Calendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-[min(28rem,70vh)] w-56 overflow-y-auto">
                    {item(null, t("all"))}
                    <DropdownMenuSeparator />
                    {DATE_PRESETS.map((key) => item(presetValue(key, locale), t(`preset.${key}`)))}
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>{t("months")}</DropdownMenuLabel>
                    {months.map((month) => item(month, formatValueOnly(month, { locale })))}
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>{t("years")}</DropdownMenuLabel>
                    {years.map((year) => item(year, formatValueOnly(year, { locale })))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setCustomOpen(true)}>
                        <CalendarRange className="size-4" aria-hidden="true" />
                        {t("custom")}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <DatePickerDialog
                open={customOpen}
                onOpenChange={setCustomOpen}
                locale={locale}
                value={value}
                fieldLabel={t("label")}
                defaultGranularity="day"
                defaultOperator="within"
                onChange={(next) => onChange(next)}
            />
        </>
    );
}

/** The trigger's text: the preset's name, the period («آبان ۱۴۰۵», «۱۴۰۴», «۳ مهر – ۹ آبان»), or «همهٔ تاریخ‌ها». */
function triggerLabel(
    value: DateFilterValue | null,
    preset: DatePreset | null,
    locale: "fa" | "en",
    t: ReturnType<typeof useTranslations<"Media.library.date">>,
): string {
    if (value === null) return t("all");
    if (preset !== null) return t(`preset.${preset}`);
    return formatValueOnly(value, { locale });
}
