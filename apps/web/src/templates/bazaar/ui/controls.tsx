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
 * A toggle switch on Base UI Switch (`role="switch"`). Off: a hairline-outlined pill with a small
 * grey knob at the start; on: an accent pill with a larger white knob at the end — the knob slides
 * and grows in one eased motion (reduced motion: instant). With `label`, the whole row is the hit
 * target (filter rows: "only available items", "only discounted").
 *
 * The knob is laid out, not positioned: one fixed 18px circle centred by flexbox inside a 3px-padded
 * track, sliding with `translate` and drawn smaller when off with `scale` (around its own centre).
 * An absolutely positioned knob that changed size would round differently from the track on 1x
 * screens and sit a pixel off-centre.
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
                "group/switch relative inline-flex h-6 w-11 shrink-0 items-center rounded-pill bg-surface p-[3px] ring-[1.5px] ring-control-border/55 transition-[background-color,box-shadow] duration-200 ring-inset",
                "hover:ring-control-border data-checked:bg-accent data-checked:ring-accent data-disabled:opacity-50",
                FOCUS_RING,
            )}
        >
            <BaseSwitch.Thumb
                className={cn(
                    "block size-4.5 scale-[0.78] rounded-full bg-control-border/75 transition-[translate,scale,background-color] duration-200 ease-(--ease-out-expo)",
                    "group-hover/switch:bg-control-border",
                    "data-checked:translate-x-5 data-checked:scale-100 data-checked:bg-accent-foreground data-checked:shadow-xs rtl:data-checked:-translate-x-5",
                )}
            />
        </BaseSwitch.Root>
    );
    if (!label) return control;
    return (
        <label className={cn("flex min-h-12 cursor-pointer items-center gap-3 py-2", className)}>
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

const RADIO_GROUP_LAYOUT = { rows: "divide-y divide-divider", list: "flex flex-col", cards: "grid gap-2" } as const;

const RADIO_ROW = {
    rows: "pressable-row min-h-13 py-2",
    list: "pressable-row -mx-2 min-h-10 rounded-control px-2 py-1.5 hover:bg-muted has-data-checked:font-medium",
    cards: "pressable rounded-tile border border-border p-3 [--press-scale:0.985] has-data-checked:border-accent-ink has-data-checked:bg-accent-soft/50",
} as const;

export interface RadioOption {
    value: string;
    label: ReactNode;
    description?: ReactNode;
    /** Content at the row end (a price, a swatch, a count). */
    end?: ReactNode;
    /** Content between the radio and the label (a carrier logo, an icon tile). */
    leading?: ReactNode;
    disabled?: boolean;
}

/**
 * A radio list on Base UI RadioGroup (arrow keys move the selection). `rows` lays options out as
 * 52px list rows with dividers (sort sheet, shipping methods, the phone filter screens); `list` as
 * compact 40px rows without dividers that tint on hover (the desktop filter sidebar's facets; they
 * bleed 0.5rem into the container's padding so the tint has room); `cards` as bordered selectable
 * cards (payment methods, addresses, shipping options). `align="start"` top-aligns the radio and
 * the slots for multi-line cards.
 */
export function RadioGroup({
    value,
    onValueChange,
    options,
    variant = "rows",
    label,
    name,
    align = "center",
    className,
}: {
    value: string | null;
    onValueChange: (value: string) => void;
    options: RadioOption[];
    variant?: "rows" | "list" | "cards";
    align?: "center" | "start";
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
            className={cn(RADIO_GROUP_LAYOUT[variant], className)}
        >
            {options.map((option) => (
                <label
                    key={option.value}
                    data-value={option.value}
                    className={cn(
                        "flex cursor-pointer gap-3",
                        align === "start" ? "items-start" : "items-center",
                        RADIO_ROW[variant],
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
                    {option.leading}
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
 *
 * The thumbs are edge-aligned (`thumbAlignment="edge"`): at `min`/`max` a thumb sits inside the
 * control instead of hanging half past its end, and the root's inline padding leaves room for the
 * focus ring — so no overflow-clipping parent (an accordion panel, a sheet) can cut them off. The
 * 44px track is `data-base-ui-swipe-ignore`: dragging a thumb inside a bottom sheet never moves the sheet.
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
            thumbAlignment="edge"
            className={cn("w-full px-1", className)}
        >
            <BaseSlider.Control
                data-base-ui-swipe-ignore=""
                className="flex h-11 w-full cursor-pointer touch-none items-center select-none"
            >
                <BaseSlider.Track className="h-1 w-full rounded-pill bg-border">
                    <BaseSlider.Indicator className="rounded-pill bg-accent" />
                    {thumbLabels.map((label, index) => (
                        <BaseSlider.Thumb
                            key={label}
                            index={index}
                            aria-label={label}
                            className="size-5 cursor-grab rounded-full border-2 border-accent bg-surface shadow-xs transition-[scale,box-shadow] duration-150 outline-none hover:scale-110 active:cursor-grabbing data-dragging:scale-110 has-focus-visible:ring-[3px] has-focus-visible:ring-ring"
                        />
                    ))}
                </BaseSlider.Track>
            </BaseSlider.Control>
        </BaseSlider.Root>
    );
}
