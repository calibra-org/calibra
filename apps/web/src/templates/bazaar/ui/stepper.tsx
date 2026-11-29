"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Spinner } from "./spinner";
import { FOCUS_RING } from "./styles";

/**
 * The quantity stepper (cart lines, the PDP buy box once the product is in the cart): `+ value −`
 * in a bordered pill, accent glyphs. At 1 the minus becomes a trash button when `onRemove` is given,
 * so the control is never dead. At `max` the plus disables and a "max" caption shows under the
 * number. `busy` swaps the number for a spinner while a change syncs (the number itself stays
 * optimistic in the caller). The value is announced politely.
 */
export function QuantityStepper({
    value,
    max,
    onChange,
    onRemove,
    disabled = false,
    busy = false,
    size = "md",
    label,
    className,
}: {
    value: number;
    max: number;
    onChange: (next: number) => void;
    onRemove?: () => void;
    disabled?: boolean;
    busy?: boolean;
    size?: "sm" | "md";
    /** Accessible group name, e.g. "Quantity of {product}". */
    label: string;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    const atMin = value <= 1;
    const atMax = value >= max;
    const button = cn(
        "grid place-items-center rounded-pill text-accent-ink transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:text-border-strong disabled:hover:bg-transparent",
        FOCUS_RING,
        size === "sm" ? "size-8" : "size-10",
    );
    const glyph = size === "sm" ? "size-4" : "size-4.5";
    return (
        <fieldset
            className={cn(
                "inline-flex items-center gap-0.5 rounded-control border border-border bg-surface p-0.5 shadow-xs ltr:flex-row-reverse",
                disabled && "opacity-60",
                className,
            )}
        >
            <legend className="sr-only">{label}</legend>
            <button
                type="button"
                onClick={() => onChange(value + 1)}
                disabled={disabled || atMax}
                aria-label={t("increase")}
                className={button}
            >
                <Plus aria-hidden="true" className={glyph} />
            </button>
            <span className={cn("flex flex-col items-center justify-center", size === "sm" ? "w-8" : "w-10")}>
                {busy ? (
                    <Spinner className="size-4 text-accent-ink" />
                ) : (
                    <output aria-live="polite" className="text-body font-bold leading-5 text-accent-ink tabular-nums">
                        {formatNumber(value, locale)}
                    </output>
                )}
                {atMax && max > 1 ? <span className="text-[0.625rem] leading-3 text-muted-foreground">{t("max")}</span> : null}
            </span>
            {atMin && onRemove ? (
                <button
                    type="button"
                    onClick={onRemove}
                    disabled={disabled}
                    aria-label={t("remove")}
                    className={cn(button, "text-danger-ink hover:bg-danger-soft")}
                >
                    <Trash2 aria-hidden="true" className={glyph} />
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => onChange(value - 1)}
                    disabled={disabled || atMin}
                    aria-label={t("decrease")}
                    className={button}
                >
                    <Minus aria-hidden="true" className={glyph} />
                </button>
            )}
        </fieldset>
    );
}
