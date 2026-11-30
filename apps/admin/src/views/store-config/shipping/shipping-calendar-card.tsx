"use client";

import { formatDeliveryWeekday } from "@calibra/shared/delivery-estimate";
import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Button, IconButton } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { toast } from "#/components/ui/toast";
import { X } from "#/icons";
import { proxyErrorMessage } from "#/lib/queries/api-client";
import { useSaveShippingCalendar, useShippingCalendar } from "#/lib/queries/shipping";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";
import { IsoDateField } from "#/views/coupons/shared/iso-date-field";

import { WEEKDAYS_SATURDAY_FIRST } from "./delivery-slots-form";

const NO_DAYS: number[] = [];

function sameDays(a: number[], b: number[]): boolean {
    return a.length === b.length && [...a].sort().every((day, index) => day === [...b].sort()[index]);
}

/**
 * The shop's dispatch calendar — working weekdays and holidays — that every carrier and pickup
 * estimate is computed from. Weekday chips are conversational toggles, so they persist through
 * settle-then-persist (a quick off→on writes nothing; the API also no-ops same-value saves); adding
 * or removing a holiday is a discrete commit and saves at once.
 */
export function ShippingCalendarCard() {
    const t = useTranslations("Shipping.calendar");
    const dayT = useTranslations("Shipping.deliverySlots.weekdays");
    const locale = useLocale() as Locale;
    const calendar = useShippingCalendar();
    const save = useSaveShippingCalendar();
    const [holidayInput, setHolidayInput] = useState("");
    const holidays = calendar.data?.holidays ?? [];

    const days = useSettleMutation({
        committedValue: calendar.data?.working_days ?? NO_DAYS,
        equals: sameDays,
        mutate: (next: number[]) => save.mutateAsync({ working_days: next, holidays }),
    });

    const onError = (error: unknown) =>
        toast.add({ title: proxyErrorMessage(error) ?? t("saveError"), timeout: 4000, data: { tone: "error" } });

    const toggleDay = (day: number) => {
        const next = days.pending.includes(day) ? days.pending.filter((d) => d !== day) : [...days.pending, day];
        if (next.length === 0) {
            toast.add({ title: t("atLeastOne"), timeout: 3000, data: { tone: "warning" } });
            return;
        }
        days.setPending(next);
    };

    const saveHolidays = (next: string[]) =>
        save.mutate({ working_days: days.pending, holidays: [...new Set(next)].sort() }, { onError });

    return (
        <Card title={t("title")} description={t("subtitle")} data-testid="shipping-calendar">
            {calendar.isPending ? (
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-2/3" />
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-2 font-medium text-sm">{t("workingDays")}</legend>
                        <div className="flex flex-wrap gap-1.5">
                            {WEEKDAYS_SATURDAY_FIRST.map((day) => {
                                const on = days.pending.includes(day);
                                return (
                                    <Button
                                        key={day}
                                        type="button"
                                        size="sm"
                                        variant={on ? "default" : "outline"}
                                        aria-pressed={on}
                                        onClick={() => toggleDay(day)}
                                    >
                                        {dayT(String(day))}
                                    </Button>
                                );
                            })}
                        </div>
                        <span className="text-muted-foreground text-xs" aria-live="polite">
                            {days.isSaving || days.isDebouncing ? t("saving") : t("workingDaysHelp")}
                        </span>
                    </fieldset>
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-2 font-medium text-sm">{t("holidays")}</legend>
                        <div className="max-w-xs">
                            <IsoDateField
                                label={t("addHoliday")}
                                value={holidayInput}
                                onChange={(iso) => {
                                    setHolidayInput("");
                                    if (iso && !holidays.includes(iso)) saveHolidays([...holidays, iso]);
                                }}
                            />
                        </div>
                        {holidays.length === 0 ? (
                            <p className="text-muted-foreground text-xs">{t("noHolidays")}</p>
                        ) : (
                            <ul className="flex flex-wrap gap-1.5" aria-label={t("holidays")}>
                                {holidays.map((date) => {
                                    const label = formatDeliveryWeekday(date, locale);
                                    return (
                                        <li
                                            key={date}
                                            className="flex items-center gap-1 rounded-full border bg-muted/40 py-0.5 ps-3 pe-1 text-xs"
                                        >
                                            <span>{label}</span>
                                            <IconButton
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="size-6"
                                                aria-label={t("removeHoliday", { date: label })}
                                                onClick={() => saveHolidays(holidays.filter((d) => d !== date))}
                                            >
                                                <X aria-hidden="true" />
                                            </IconButton>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </fieldset>
                </div>
            )}
        </Card>
    );
}
