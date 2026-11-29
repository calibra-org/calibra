"use client";

import { cn } from "@calibra/shared";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";

/**
 * − value + stepper with hard limits. At `max` the plus button disables (the caller explains why
 * next to it); at 1 the minus becomes a remove button when `onRemove` is given, so the shopper never
 * hits a dead control. The value is announced politely as it changes.
 */
export function QuantityStepper({
    value,
    max,
    onChange,
    onRemove,
    disabled = false,
    size = "md",
    label,
}: {
    value: number;
    max: number;
    onChange: (next: number) => void;
    onRemove?: () => void;
    disabled?: boolean;
    size?: "sm" | "md";
    label?: string;
}) {
    const t = useTranslations("product");
    const locale = useLocale();
    const atMin = value <= 1;
    const atMax = value >= max;
    const button = cn(
        "grid place-items-center text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground/60 disabled:hover:bg-transparent",
        size === "sm" ? "size-9" : "size-11",
    );
    return (
        <fieldset
            className={cn(
                "inline-flex items-center overflow-hidden rounded-lg border border-border-strong bg-field shadow-xs",
                disabled && "opacity-60",
            )}
        >
            <legend className="sr-only">{label ?? t("quantity")}</legend>
            {atMin && onRemove ? (
                <button
                    type="button"
                    onClick={onRemove}
                    disabled={disabled}
                    aria-label={t("remove")}
                    className={cn(button, "hover:text-danger-ink")}
                >
                    <Trash2 aria-hidden="true" className="size-4" />
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => onChange(value - 1)}
                    disabled={disabled || atMin}
                    aria-label={t("decrease")}
                    className={button}
                >
                    <Minus aria-hidden="true" className="size-4" />
                </button>
            )}
            <output
                aria-live="polite"
                className={cn(
                    "text-center font-bold text-foreground tabular-nums",
                    size === "sm" ? "w-8 text-sm" : "w-10 text-base",
                )}
            >
                {formatNumber(value, locale)}
            </output>
            <button
                type="button"
                onClick={() => onChange(value + 1)}
                disabled={disabled || atMax}
                aria-label={t("increase")}
                className={button}
            >
                <Plus aria-hidden="true" className="size-4" />
            </button>
        </fieldset>
    );
}
