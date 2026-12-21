"use client";

import type { InvoiceDiscount } from "@raayti/invoicing";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { formatNumber } from "#/lib/format";
import { cn } from "#/lib/utils";

const PERCENT_FORMAT = { maximumFractionDigits: 2 } as const;

/** A discount: «٪ | مبلغ» and its value. An empty or zero value is no discount. */
export function DiscountInput({
    id,
    value,
    onChange,
    invalid,
    className,
}: {
    id: string;
    value: InvoiceDiscount;
    onChange: (next: InvoiceDiscount) => void;
    invalid?: boolean;
    className?: string;
}) {
    const t = useTranslations("SalesInvoices.discount");
    const locale = useLocale() as Locale;
    /** The unit is kept while the value is empty, so switching first and typing after works. */
    const [picked, setPicked] = useState<"percent" | "fixed">(value.kind === "fixed" ? "fixed" : "percent");
    const unit = value.kind === "none" ? picked : value.kind;
    const set = (kind: "percent" | "fixed", amount: number) =>
        onChange(amount > 0 ? { kind, value: amount } : { kind: "none", value: 0 });
    return (
        <div className={cn("flex min-w-0 items-center gap-1.5", className)}>
            <SegmentedControl
                size="md"
                className="shrink-0"
                aria-label={t("unit")}
                value={unit}
                onValueChange={(next) => {
                    setPicked(next);
                    if (value.kind !== "none") onChange({ kind: "none", value: 0 });
                }}
            >
                <SegmentedControlItem value="percent" aria-label={t("percent")}>
                    ٪
                </SegmentedControlItem>
                <SegmentedControlItem value="fixed">{t("amount")}</SegmentedControlItem>
            </SegmentedControl>
            {unit === "percent" ? (
                <NumberField
                    id={id}
                    nullable
                    hideSteppers
                    min={0}
                    max={100}
                    format={PERCENT_FORMAT}
                    value={value.kind === "percent" ? value.value / 100 : null}
                    onValueChange={(next) => set("percent", Math.round((next ?? 0) * 100))}
                    placeholder={formatNumber(0, locale)}
                    className="min-w-0 flex-1"
                    aria-invalid={invalid}
                />
            ) : (
                <MoneyInput
                    id={id}
                    nullable
                    className="min-w-0 flex-1"
                    valueMinor={value.kind === "fixed" ? value.value : null}
                    onChangeMinor={(next) => set("fixed", next ?? 0)}
                    aria-invalid={invalid}
                />
            )}
        </div>
    );
}
