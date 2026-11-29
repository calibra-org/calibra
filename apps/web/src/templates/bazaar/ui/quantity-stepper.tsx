"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

import { Spinner } from "./spinner";
import { FOCUS_RING } from "./styles";

const SIZE = {
    md: { box: "h-11", button: "w-10", icon: "size-4.5", value: "min-w-8 text-body" },
    lg: { box: "h-12", button: "w-11", icon: "size-5", value: "min-w-10 text-title-sm" },
} as const;

/**
 * `− 2 +` in an accent outline (the cart line and the product page after "add"). At 1 the minus
 * becomes a trash button when `onRemove` is given; `+` stops at `max`. Presentational: pair it with
 * `useLineQuantity(line)` for the optimistic, debounced cart write. `busy` swaps the number for a
 * spinner while a change is in flight.
 */
export function QuantityStepper({
    value,
    max = 99,
    onChange,
    onRemove,
    busy = false,
    size = "md",
    label,
    className,
}: {
    value: number;
    max?: number;
    onChange: (next: number) => void;
    onRemove?: () => void;
    busy?: boolean;
    size?: "md" | "lg";
    /** Accessible name of the group (e.g. the product name). */
    label?: string;
    className?: string;
}) {
    const t = useTranslations("product");
    const locale = useLocale();
    const s = SIZE[size];
    const button = cn(
        "grid h-full place-items-center rounded-control text-accent-ink transition-colors hover:bg-accent-soft disabled:pointer-events-none disabled:opacity-40",
        FOCUS_RING,
        s.button,
    );
    const atMin = value <= 1;
    return (
        <fieldset
            aria-label={label ?? t("quantity")}
            className={cn(
                "inline-flex shrink-0 items-center rounded-control border border-border-strong bg-surface shadow-xs",
                s.box,
                className,
            )}
        >
            <button
                type="button"
                className={button}
                aria-label={t("increase")}
                disabled={value >= max}
                onClick={() => onChange(Math.min(max, value + 1))}
            >
                <Plus aria-hidden="true" className={s.icon} />
            </button>
            <span aria-live="polite" className={cn("grid place-items-center font-bold text-accent-ink tabular-nums", s.value)}>
                {busy ? <Spinner className="size-4" /> : formatNumber(value, locale)}
            </span>
            {atMin && onRemove ? (
                <button type="button" className={button} aria-label={t("remove")} onClick={onRemove}>
                    <Trash2 aria-hidden="true" className={s.icon} />
                </button>
            ) : (
                <button
                    type="button"
                    className={button}
                    aria-label={t("decrease")}
                    disabled={atMin}
                    onClick={() => onChange(Math.max(1, value - 1))}
                >
                    <Minus aria-hidden="true" className={s.icon} />
                </button>
            )}
        </fieldset>
    );
}
