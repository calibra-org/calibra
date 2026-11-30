"use client";

import { directionFor, isLocale } from "@calibra/shared/i18n";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Spinner } from "./spinner";
import { FOCUS_RING } from "./styles";

const SIZE = {
    sm: { button: "size-8", glyph: "size-4", value: "w-8 text-body" },
    md: { button: "size-10", glyph: "size-4.5", value: "w-10 text-body" },
    lg: { button: "size-11", glyph: "size-5", value: "w-11 text-title-sm" },
} as const;

/**
 * The quantity stepper (cart lines, the product page once the item is in the cart, return request
 * lines): `+ value −` in a bordered box with accent glyphs (`− value +` in LTR). At `min` the minus
 * becomes a trash button when `onRemove` is given, so the control is never dead. At `max` the plus
 * stops (still focusable) and a "max" caption shows under the number. Presentational: pair it with
 * `useLineQuantity(line)` for the optimistic, debounced cart write. `busy` swaps the number for a
 * spinner while a change syncs. The value is announced politely. Hand-rolled rather than Base UI
 * `NumberField`: that renders a text input, so a tap on the number would raise the keyboard on a
 * phone, and it has no "minus becomes remove" step.
 */
export function QuantityStepper({
    value,
    min = 1,
    max = 99,
    onChange,
    onRemove,
    disabled = false,
    busy = false,
    size = "md",
    label,
    className,
}: {
    value: number;
    min?: number;
    max?: number;
    onChange: (next: number) => void;
    onRemove?: () => void;
    disabled?: boolean;
    busy?: boolean;
    size?: keyof typeof SIZE;
    /** Accessible group name, e.g. "Quantity of {product}". */
    label: string;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    const s = SIZE[size];
    const atMin = value <= min;
    const atMax = value >= max;
    const button = cn(
        "pressable grid place-items-center rounded-pill text-accent-ink hover:bg-accent-soft disabled:cursor-not-allowed disabled:text-border-strong disabled:hover:bg-transparent",
        FOCUS_RING,
        s.button,
    );
    /**
     * "+" at max stays focusable (`aria-disabled`, click ignored): disabling the button the shopper
     * just pressed would drop their focus to the page.
     */
    const plus = (
        <button
            type="button"
            onClick={() => {
                if (!disabled && !atMax) onChange(Math.min(max, value + 1));
            }}
            disabled={disabled}
            aria-disabled={atMax || undefined}
            aria-label={t("increase")}
            className={cn(button, atMax && "cursor-not-allowed text-border-strong hover:bg-transparent")}
        >
            <Plus aria-hidden="true" className={s.glyph} />
        </button>
    );
    const minus =
        atMin && onRemove ? (
            <button
                type="button"
                onClick={onRemove}
                disabled={disabled}
                aria-label={t("remove")}
                className={cn(button, "text-danger-ink hover:bg-danger-soft")}
            >
                <Trash2 aria-hidden="true" className={s.glyph} />
            </button>
        ) : (
            <button
                type="button"
                onClick={() => onChange(Math.max(min, value - 1))}
                disabled={disabled || atMin}
                aria-label={t("decrease")}
                className={button}
            >
                <Minus aria-hidden="true" className={s.glyph} />
            </button>
        );
    /** DOM order follows the visual order (+ first in RTL, − first in LTR) so Tab moves the way the eye does. */
    const rtl = isLocale(locale) && directionFor(locale) === "rtl";
    return (
        <fieldset
            className={cn(
                "inline-flex shrink-0 items-center gap-0.5 rounded-control border border-border bg-surface p-0.5 shadow-xs",
                disabled && "opacity-60",
                className,
            )}
        >
            <legend className="sr-only">{label}</legend>
            {rtl ? plus : minus}
            <span className={cn("flex flex-col items-center justify-center", s.value)}>
                {busy ? (
                    <Spinner className="size-4 text-accent-ink" />
                ) : (
                    <output aria-live="polite" className="font-bold leading-5 text-accent-ink tabular-nums">
                        {formatNumber(value, locale)}
                    </output>
                )}
                {atMax && max > 1 ? <span className="text-[0.625rem] leading-3 text-muted-foreground">{t("max")}</span> : null}
            </span>
            {rtl ? minus : plus}
        </fieldset>
    );
}
