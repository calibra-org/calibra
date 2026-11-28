"use client";

import { useLocale, useTranslations } from "next-intl";

import { NumberField } from "#/components/ui/number-field";
import { formatMoneyExact, formatMoneyZero, rialToToman, tomanToRial } from "#/lib/format";

interface MoneyInputProps {
    /** Stored value in Rial minor units. */
    value: number;
    /** Receives Rial minor units (toman × 10). */
    onValueChange: (rial: number) => void;
    /** Pair with a `<Label htmlFor>` — the id lands on the input. */
    id?: string;
    disabled?: boolean;
    invalid?: boolean;
}

/**
 * Money entry for billing surfaces. The operator types **toman**; the field emits **Rial minor
 * units** (× 10) so storage never sees a display unit. Rejects negatives, stays LTR (via
 * `NumberField`), and echoes the exact grouped amount underneath so a missing zero is obvious (a
 * zero reads `صفر تومان`, never a lone dot-like `۰`).
 */
export function MoneyInput({ value, onValueChange, id, disabled, invalid }: MoneyInputProps) {
    const locale = useLocale();
    const t = useTranslations("Money");
    return (
        <div className="flex flex-col gap-1">
            <NumberField
                id={id}
                aria-invalid={invalid}
                disabled={disabled}
                value={rialToToman(value)}
                min={0}
                step={1000}
                format={{ maximumFractionDigits: 0 }}
                onValueChange={(next) => onValueChange(tomanToRial(Math.max(0, Number(next ?? 0))))}
                suffix={t("tomanShort")}
            />
            <span className="text-muted-foreground text-xs tabular-nums">
                {value === 0 ? formatMoneyZero(locale) : formatMoneyExact(value, locale)}
            </span>
        </div>
    );
}
