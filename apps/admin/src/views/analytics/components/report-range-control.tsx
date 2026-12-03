"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ComponentProps, useState } from "react";

import { type DateFilterValue, DatePickerDialog, getDateLib, valueStringToDate } from "#/components/ui/date-picker";
import { dateToValueString, toGregorianISO } from "#/components/ui/date-picker/date-lib";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import { MenuTriggerChevron } from "#/components/ui/menu-item";
import { CalendarDays } from "#/icons";
import { cn } from "#/lib/utils";

import { formatRangeLabel, isRangePreset, parseDay, RANGE_PRESETS } from "../lib/report-range";
import { useAnalyticsParams } from "../lib/use-analytics-params";

/**
 * The report window picker: one button naming the window («۳۰ روز اخیر · ۵ آبان – ۴ آذر ۱۴۰۵»)
 * that opens the presets and «بازهٔ دلخواه…», which picks a custom pair of days in the Jalali
 * calendar. A report window is always a bounded range, so there are no open-ended operators
 * («قبل از» / «بعد از») and nothing to clear: the default is «۳۰ روز اخیر».
 */
export function ReportRangeControl() {
    const t = useTranslations("Analytics.range");
    const locale = useLocale() as Locale;
    const { rangeKey, range, calendar, setPreset, setCustomRange } = useAnalyticsParams();
    const [customOpen, setCustomOpen] = useState(false);

    const label = formatRangeLabel(range, locale);
    const lib = getDateLib(calendar);
    const start = parseDay(range.from);
    const end = parseDay(range.to);
    const pickerValue: DateFilterValue | null =
        start === null || end === null
            ? null
            : {
                  operator: "within",
                  granularity: "day",
                  calendar,
                  start: dateToValueString(start, "day", lib),
                  end: dateToValueString(end, "day", lib),
              };

    const onCustom = (next: DateFilterValue | null) => {
        if (next === null || next.operator !== "within") return;
        const from = valueStringToDate(next.start, "day", lib);
        const to = valueStringToDate(next.end, "day", lib);
        if (from === null || to === null) return;
        const [a, b] = from <= to ? [from, to] : [to, from];
        setCustomRange({ from: toGregorianISO(a), to: toGregorianISO(b) });
    };

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={(props) => (
                        <button
                            type="button"
                            {...(props as ComponentProps<"button">)}
                            aria-label={`${t("label")}: ${t(`presets.${rangeKey}`)}, ${label}`}
                            className={cn(
                                "inline-flex h-7 max-w-full items-center gap-2 rounded-md border border-input bg-field px-2.5 text-ui outline-none transition-colors",
                                "hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:border-ring",
                            )}
                        >
                            <CalendarDays className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="shrink-0 font-medium">{t(`presets.${rangeKey}`)}</span>
                            <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
                            <span className="truncate text-muted-foreground tabular-nums">{label}</span>
                            <MenuTriggerChevron className="text-muted-foreground" />
                        </button>
                    )}
                />
                <DropdownMenuContent align="start">
                    <DropdownMenuRadioGroup
                        value={rangeKey}
                        onValueChange={(value: string) => {
                            if (isRangePreset(value)) setPreset(value);
                        }}
                    >
                        {RANGE_PRESETS.map((preset) => (
                            <DropdownMenuRadioItem key={preset} value={preset} closeOnClick>
                                {t(`presets.${preset}`)}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setCustomOpen(true)}>{t("customEllipsis")}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <DatePickerDialog
                open={customOpen}
                onOpenChange={setCustomOpen}
                value={pickerValue}
                onChange={onCustom}
                locale={locale}
                calendar={calendar}
                allowedGranularities={["day"]}
                allowedOperators={["within"]}
                defaultOperator="within"
                defaultGranularity="day"
                fieldLabel={t("label")}
            />
        </>
    );
}
