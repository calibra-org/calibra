"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { DatePickerDialog } from "#/components/ui/date-picker/date-picker-dialog";
import { formatValueOnly } from "#/components/ui/date-picker/format";
import type { DateFilterValue } from "#/components/ui/date-picker/types";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { CalendarRange } from "#/icons";
import { dateFilterValueToTableViewFilter } from "#/lib/table-view/date-adapter";

import { DATE_PRESETS, presetOf, presetValue, recentMonths, recentYears } from "./date-model";
import type { MediaDateSelection } from "./library-model";
import { dateTriggerClass, DateTriggerFace } from "./media-date-filter";

/** How many months the quick list offers after «این ماه» and «ماه گذشته». */
const RECENT_MONTHS = 6;
const RECENT_YEARS = 2;

export interface MediaDateMenuProps {
    value: MediaDateSelection | null;
    onChange: (next: MediaDateSelection | null) => void;
    className?: string;
}

/**
 * The date menu itself (loaded lazily by {@link MediaDateFilter}, with the calendar code): quick
 * picks (today, the last 7 / 30 days, this and last month), the recent months by name («مهر ۱۴۰۵»…),
 * whole years, and «بازهٔ دلخواه…», which opens the admin's shared date picker. Every choice becomes
 * a {@link MediaDateSelection}: the TableView filter the list sends and the label shown for it.
 */
export function MediaDateMenu({ value, onChange, className }: MediaDateMenuProps) {
    const t = useTranslations("Media.library.date");
    const locale = useLocale() as "fa" | "en";
    const [customOpen, setCustomOpen] = useState(false);
    /** Computed once per mount: the menu's months are relative to today. */
    const { months, years } = useMemo(
        () => ({ months: recentMonths(locale, RECENT_MONTHS), years: recentYears(locale, RECENT_YEARS) }),
        [locale],
    );

    const select = (next: DateFilterValue | null) => {
        if (next === null) return onChange(null);
        const filter = dateFilterValueToTableViewFilter("created_at", next);
        if (filter === null) return onChange(null);
        const preset = presetOf(next, locale);
        onChange({
            filter,
            key: JSON.stringify(next),
            label: preset === null ? formatValueOnly(next, { locale }) : t(`preset.${preset}`),
        });
    };

    /** Each choice's radio value is its filter's JSON (the selection `key`); «همه» is the empty string. */
    const item = (next: DateFilterValue | null, text: string) => (
        <DropdownMenuRadioItem key={text} value={next === null ? "" : JSON.stringify(next)} onClick={() => select(next)}>
            {text}
        </DropdownMenuRadioItem>
    );

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger className={dateTriggerClass(value !== null, className)} aria-label={t("label")}>
                    <DateTriggerFace label={value?.label ?? t("all")} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-[min(28rem,70vh)] w-56 overflow-y-auto">
                    <DropdownMenuRadioGroup value={value?.key ?? ""}>
                        {item(null, t("all"))}
                        <DropdownMenuSeparator />
                        {DATE_PRESETS.map((key) => item(presetValue(key, locale), t(`preset.${key}`)))}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>{t("months")}</DropdownMenuLabel>
                        {months.map((month) => item(month, formatValueOnly(month, { locale })))}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>{t("years")}</DropdownMenuLabel>
                        {years.map((year) => item(year, formatValueOnly(year, { locale })))}
                    </DropdownMenuRadioGroup>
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
                value={value === null ? null : (JSON.parse(value.key) as DateFilterValue)}
                fieldLabel={t("label")}
                defaultGranularity="day"
                defaultOperator="within"
                onChange={select}
            />
        </>
    );
}
