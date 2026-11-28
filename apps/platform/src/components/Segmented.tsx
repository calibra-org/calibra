"use client";

import { SegmentedControl, SegmentedControlItem } from "@calibra/panel-kit";

/**
 * Options-array convenience over the panel-kit `SegmentedControl` (single choice among a handful of
 * options — metrics range, billing cycle, payment method). Same control as the admin's analytics
 * range: sliding pill, one tab stop, arrow keys mirrored under RTL. `md` matches `h-9` inputs.
 */
export function Segmented<T extends string>({
    value,
    onValueChange,
    options,
    ariaLabel,
    size = "md",
    className,
}: {
    value: T;
    onValueChange: (value: T) => void;
    options: { value: T; label: string }[];
    ariaLabel: string;
    size?: "sm" | "md";
    className?: string;
}) {
    return (
        <SegmentedControl aria-label={ariaLabel} value={value} onValueChange={onValueChange} size={size} className={className}>
            {options.map((option) => (
                <SegmentedControlItem key={option.value} value={option.value}>
                    {option.label}
                </SegmentedControlItem>
            ))}
        </SegmentedControl>
    );
}
