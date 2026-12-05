"use client";

import { Slider as SliderPrimitive } from "@base-ui/react/slider";

import { cn } from "../lib/cn";

type RootProps = SliderPrimitive.Root.Props<readonly number[]>;

export interface SliderProps extends Omit<
    RootProps,
    "value" | "defaultValue" | "onValueChange" | "onValueCommitted" | "className"
> {
    /** Controlled values, one per thumb: `[v]` for a single slider, `[low, high]` for a range. */
    value?: number[];
    /** Uncontrolled initial values, one per thumb. */
    defaultValue?: number[];
    /** Fired while dragging / on keys with every thumb's value. */
    onValueChange?: (value: number[]) => void;
    /** Fired once a change is committed (pointer up, key press). */
    onValueCommitted?: (value: number[]) => void;
    className?: string;
}

const toArray = (value: number | readonly number[]) => (Array.isArray(value) ? [...value] : [value as number]);

/**
 * Tier-2 slider primitive on Base UI Slider. Thumb count is inferred from the value array length —
 * pass `value={[low, high]}` or `defaultValue={[low, high]}` for a range slider. Callbacks always
 * receive an array. `aria-label` names every thumb (the focusable input), not the root.
 */
export function Slider({
    className,
    defaultValue,
    value,
    min = 0,
    max = 100,
    onValueChange,
    onValueCommitted,
    "aria-label": ariaLabel,
    ...props
}: SliderProps) {
    const values = value ?? defaultValue ?? [min, max];

    return (
        <SliderPrimitive.Root
            data-slot="slider"
            defaultValue={defaultValue}
            value={value}
            min={min}
            max={max}
            onValueChange={onValueChange ? (next) => onValueChange(toArray(next)) : undefined}
            onValueCommitted={onValueCommitted ? (next) => onValueCommitted(toArray(next)) : undefined}
            className={cn(
                "relative flex w-full touch-none select-none items-center",
                "data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col",
                "data-[disabled]:opacity-50",
                className,
            )}
            {...props}
        >
            <SliderPrimitive.Control
                data-slot="slider-control"
                className={cn(
                    "relative flex grow touch-none items-center select-none",
                    "data-[orientation=horizontal]:h-4 data-[orientation=horizontal]:w-full",
                    "data-[orientation=vertical]:h-full data-[orientation=vertical]:w-4 data-[orientation=vertical]:flex-col",
                )}
            >
                <SliderPrimitive.Track
                    data-slot="slider-track"
                    className={cn(
                        "relative grow overflow-hidden rounded-full bg-muted",
                        "data-[orientation=horizontal]:h-1.5 data-[orientation=horizontal]:w-full",
                        "data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5",
                    )}
                >
                    <SliderPrimitive.Indicator data-slot="slider-range" className="bg-primary" />
                </SliderPrimitive.Track>
                {/**
                 * Keyed by position only. A key that carried the value remounted the thumb on every change,
                 * which dropped the pointer mid-drag: the thumb moved one step and then stopped following.
                 */}
                {values.map((_, index) => (
                    <SliderPrimitive.Thumb
                        data-slot="slider-thumb"
                        // oxlint-disable-next-line react/no-array-index-key -- a thumb is its position; keying by value remounts it mid-drag
                        key={index}
                        index={values.length > 1 ? index : undefined}
                        aria-label={ariaLabel}
                        className={cn(
                            "block size-4 shrink-0 rounded-full border border-primary bg-card shadow-xs transition-[color,box-shadow]",
                            "hover:ring-4 has-[:focus-visible]:outline-hidden has-[:focus-visible]:ring-4",
                            "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
                        )}
                    />
                ))}
            </SliderPrimitive.Control>
        </SliderPrimitive.Root>
    );
}
Slider.displayName = "Slider";
