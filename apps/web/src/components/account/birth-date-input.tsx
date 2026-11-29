"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Select } from "#/components/ui/field";
import {
    gregorianMonthLength,
    JALALI_MONTHS_FA,
    jalaliMonthLength,
    parseIsoDate,
    toGregorian,
    toIsoDate,
    toJalali,
} from "#/lib/jalali";

interface Parts {
    year: number | null;
    month: number | null;
    day: number | null;
}

/**
 * Birthday picker: day / month / year selects in the Jalali calendar for Persian shoppers and the
 * Gregorian calendar in English. The value in and out is always a Gregorian `YYYY-MM-DD` (what the
 * API stores), or `null` until all three parts are chosen. Native selects keep it accessible and
 * phone-friendly without a calendar widget.
 */
export function BirthDateInput({
    id,
    value,
    onChange,
}: {
    id: string;
    value: string | null;
    onChange: (iso: string | null) => void;
}) {
    const t = useTranslations("personal");
    const locale = useLocale();
    const jalali = locale === "fa";
    const digits = useMemo(() => new Intl.NumberFormat(jalali ? "fa-IR" : "en-US", { useGrouping: false }), [jalali]);

    const [parts, setParts] = useState<Parts>(() => {
        const g = parseIsoDate(value);
        if (!g) return { year: null, month: null, day: null };
        const d = jalali ? toJalali(g) : g;
        return { year: d.year, month: d.month, day: d.day };
    });

    const [today] = useState(() => new Date());
    const nowG = { year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() };
    const maxYear = jalali ? toJalali(nowG).year : nowG.year;
    const minYear = jalali ? 1300 : 1921;
    const years = Array.from({ length: maxYear - minYear + 1 }, (_, i) => maxYear - i);
    const monthNames = jalali
        ? JALALI_MONTHS_FA
        : Array.from({ length: 12 }, (_, i) =>
              new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, i, 1))),
          );
    const monthLength =
        parts.year && parts.month
            ? jalali
                ? jalaliMonthLength(parts.year, parts.month)
                : gregorianMonthLength(parts.year, parts.month)
            : 31;

    const update = (next: Parts) => {
        const length =
            next.year && next.month
                ? jalali
                    ? jalaliMonthLength(next.year, next.month)
                    : gregorianMonthLength(next.year, next.month)
                : 31;
        const clamped = { ...next, day: next.day && next.day > length ? length : next.day };
        setParts(clamped);
        if (clamped.year && clamped.month && clamped.day) {
            const date = { year: clamped.year, month: clamped.month, day: clamped.day };
            onChange(toIsoDate(jalali ? toGregorian(date) : date));
        } else {
            onChange(null);
        }
    };

    return (
        <fieldset id={id} className="grid grid-cols-[1fr_1.4fr_1.2fr] gap-2">
            <legend className="sr-only">{t("birthDate")}</legend>
            <Select
                aria-label={t("day")}
                value={parts.day ?? ""}
                onChange={(e) => update({ ...parts, day: e.target.value ? Number(e.target.value) : null })}
            >
                <option value="">{t("day")}</option>
                {Array.from({ length: monthLength }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                        {digits.format(d)}
                    </option>
                ))}
            </Select>
            <Select
                aria-label={t("month")}
                value={parts.month ?? ""}
                onChange={(e) => update({ ...parts, month: e.target.value ? Number(e.target.value) : null })}
            >
                <option value="">{t("month")}</option>
                {monthNames.map((name, i) => (
                    <option key={name} value={i + 1}>
                        {name}
                    </option>
                ))}
            </Select>
            <Select
                aria-label={t("year")}
                value={parts.year ?? ""}
                onChange={(e) => update({ ...parts, year: e.target.value ? Number(e.target.value) : null })}
            >
                <option value="">{t("year")}</option>
                {years.map((y) => (
                    <option key={y} value={y}>
                        {digits.format(y)}
                    </option>
                ))}
            </Select>
        </fieldset>
    );
}
