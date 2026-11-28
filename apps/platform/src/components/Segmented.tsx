"use client";

import { cn } from "#/lib/utils";

/**
 * Small segmented control (single choice) for short option sets — billing cycle, payment method.
 * Renders a `radiogroup` of buttons; arrow keys are left to the browser's tab order (≤ 4 options).
 */
export function Segmented<T extends string>({
    value,
    onValueChange,
    options,
    ariaLabel,
    className,
}: {
    value: T;
    onValueChange: (value: T) => void;
    options: { value: T; label: string }[];
    ariaLabel: string;
    className?: string;
}) {
    return (
        <div
            role="radiogroup"
            aria-label={ariaLabel}
            className={cn("inline-flex rounded-md border border-border bg-muted/40 p-0.5", className)}
        >
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a styled button segment; a native radio input cannot carry the pill styling and click target
                    role="radio"
                    aria-checked={value === option.value}
                    onClick={() => onValueChange(option.value)}
                    className={cn(
                        "rounded px-3 py-1 text-sm transition-colors",
                        value === option.value
                            ? "bg-background font-medium text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                    )}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}
