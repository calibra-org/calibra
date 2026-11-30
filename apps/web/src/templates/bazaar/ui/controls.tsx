"use client";

import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { Slider as BaseSlider } from "@base-ui/react/slider";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "./styles";

/**
 * A toggle switch on Base UI Switch (`role="switch"`). With `label`, the whole row is the hit target
 * (52px filter rows: "only available items", "only discounted").
 */
export function Switch({
    checked,
    onCheckedChange,
    label,
    description,
    disabled,
    className,
}: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    label?: ReactNode;
    description?: ReactNode;
    disabled?: boolean;
    className?: string;
}) {
    const control = (
        <BaseSwitch.Root
            checked={checked}
            onCheckedChange={(next) => onCheckedChange(next)}
            disabled={disabled}
            className={cn(
                "relative inline-flex h-6 w-10 shrink-0 items-center rounded-pill bg-surface p-0.5 ring-[1.5px] ring-control-border transition-colors ring-inset data-checked:bg-accent data-checked:ring-accent data-disabled:opacity-50",
                FOCUS_RING,
            )}
        >
            <BaseSwitch.Thumb className="m-0.5 size-4 rounded-full bg-control-border transition-[translate,background-color] duration-150 data-checked:translate-x-4 data-checked:bg-accent-foreground rtl:data-checked:-translate-x-4" />
        </BaseSwitch.Root>
    );
    if (!label) return control;
    return (
        <label className={cn("flex min-h-13 cursor-pointer items-center gap-3 py-2", className)}>
            <span className="min-w-0 flex-1">
                <span className="block text-body font-medium text-foreground">{label}</span>
                {description ? <span className="block text-body-sm text-muted-foreground">{description}</span> : null}
            </span>
            {control}
        </label>
    );
}

/** A checkbox on Base UI Checkbox, with an optional inline label. */
export function Checkbox({
    checked,
    onCheckedChange,
    label,
    disabled,
    className,
}: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    label?: ReactNode;
    disabled?: boolean;
    className?: string;
}) {
    return (
        <label className={cn("inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-body text-foreground", className)}>
            <BaseCheckbox.Root
                checked={checked}
                onCheckedChange={(next) => onCheckedChange(next)}
                disabled={disabled}
                className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-[0.3rem] border-2 border-control-border bg-field transition-colors data-checked:border-accent data-checked:bg-accent data-disabled:opacity-50",
                    FOCUS_RING,
                )}
            >
                <BaseCheckbox.Indicator>
                    <Check aria-hidden="true" strokeWidth={3} className="size-3.5 text-accent-foreground" />
                </BaseCheckbox.Indicator>
            </BaseCheckbox.Root>
            {label}
        </label>
    );
}

export interface RadioOption {
    value: string;
    label: ReactNode;
    description?: ReactNode;
    /** Content at the row end (a price, a swatch, a count). */
    end?: ReactNode;
    disabled?: boolean;
}

/**
 * A radio list on Base UI RadioGroup (arrow keys move the selection). `rows` lays options out as
 * 52px list rows with dividers (sort sheet, brand filter, shipping methods); `cards` as bordered
 * selectable cards (payment methods, addresses).
 */
export function RadioGroup({
    value,
    onValueChange,
    options,
    variant = "rows",
    label,
    name,
    className,
}: {
    value: string | null;
    onValueChange: (value: string) => void;
    options: RadioOption[];
    variant?: "rows" | "cards";
    /** Accessible group label. */
    label?: string;
    name?: string;
    className?: string;
}) {
    return (
        <BaseRadioGroup
            value={value}
            onValueChange={(next) => onValueChange(String(next))}
            aria-label={label}
            name={name}
            className={cn(variant === "rows" ? "divide-y divide-divider" : "grid gap-2", className)}
        >
            {options.map((option) => (
                <label
                    key={option.value}
                    className={cn(
                        "flex cursor-pointer items-center gap-3",
                        variant === "rows"
                            ? "min-h-13 py-2"
                            : "rounded-tile border border-border p-3 transition-colors has-data-checked:border-accent-ink has-data-checked:bg-accent-soft/50",
                        option.disabled && "cursor-not-allowed opacity-50",
                    )}
                >
                    <Radio.Root
                        value={option.value}
                        disabled={option.disabled}
                        className={cn(
                            "grid size-5 shrink-0 place-items-center rounded-full border-2 border-control-border bg-field transition-colors data-checked:border-accent",
                            FOCUS_RING,
                        )}
                    >
                        <Radio.Indicator className="size-2.5 rounded-full bg-accent" />
                    </Radio.Root>
                    <span className="min-w-0 flex-1">
                        <span className="block text-body text-foreground">{option.label}</span>
                        {option.description ? (
                            <span className="block text-body-sm text-muted-foreground">{option.description}</span>
                        ) : null}
                    </span>
                    {option.end}
                </label>
            ))}
        </BaseRadioGroup>
    );
}

/**
 * A range slider on Base UI Slider (two thumbs for a `[min, max]` value, arrow keys step). RTL-aware
 * through the layout's `DirectionProvider`. `thumbLabels` names each thumb for screen readers.
 */
export function RangeSlider({
    value,
    onValueChange,
    onValueCommitted,
    min,
    max,
    step = 1,
    thumbLabels,
    className,
}: {
    value: [number, number];
    onValueChange: (value: [number, number]) => void;
    onValueCommitted?: (value: [number, number]) => void;
    min: number;
    max: number;
    step?: number;
    thumbLabels: [string, string];
    className?: string;
}) {
    return (
        <BaseSlider.Root
            value={value}
            min={min}
            max={max}
            step={step}
            onValueChange={(next) => onValueChange(next as [number, number])}
            onValueCommitted={(next) => onValueCommitted?.(next as [number, number])}
            className={cn("w-full", className)}
        >
            <BaseSlider.Control className="flex h-8 w-full touch-none items-center select-none">
                <BaseSlider.Track className="h-1 w-full rounded-pill bg-border">
                    <BaseSlider.Indicator className="rounded-pill bg-accent" />
                    {thumbLabels.map((label, index) => (
                        <BaseSlider.Thumb
                            key={label}
                            index={index}
                            aria-label={label}
                            className="size-5 rounded-full border-2 border-accent bg-surface shadow-xs outline-none has-focus-visible:ring-4 has-focus-visible:ring-ring"
                        />
                    ))}
                </BaseSlider.Track>
            </BaseSlider.Control>
        </BaseSlider.Root>
    );
}
