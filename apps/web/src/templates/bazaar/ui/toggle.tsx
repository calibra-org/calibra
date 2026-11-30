"use client";

import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import { ToggleGroup as BaseToggleGroup } from "@base-ui/react/toggle-group";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "./styles";

/**
 * A set of pressable buttons, at most one pressed (Base UI ToggleGroup: `role="group"`, arrow-key
 * roving focus, `aria-pressed` on each item). `value` is the pressed item or `null`; pressing the
 * pressed item again releases it (`onValueChange(null)`). `label` names the group for assistive tech.
 */
export function ToggleGroup<Value extends string>({
    value,
    onValueChange,
    label,
    disabled = false,
    children,
    className,
}: {
    value: Value | null;
    onValueChange: (next: Value | null) => void;
    label: string;
    disabled?: boolean;
    children: ReactNode;
    className?: string;
}) {
    return (
        <BaseToggleGroup<Value>
            value={value === null ? [] : [value]}
            onValueChange={(next) => onValueChange(next[0] ?? null)}
            disabled={disabled}
            aria-label={label}
            className={cn("inline-flex items-center gap-1", className)}
        >
            {children}
        </BaseToggleGroup>
    );
}

/** Toggle looks: `ghost` is a borderless text button that fills with the accent while pressed. */
const TOGGLE_VARIANT = {
    ghost: "text-muted-foreground hover:bg-muted hover:text-foreground data-[pressed]:bg-accent-soft data-[pressed]:text-accent-ink",
} as const;

/**
 * One pressable button (Base UI Toggle) — standalone, or an item of a {@link ToggleGroup} (then
 * `value` identifies it). Disabled toggles keep their look at half opacity.
 */
export function Toggle({
    value,
    label,
    variant = "ghost",
    children,
    className,
}: {
    value: string;
    /** Accessible name (the visible content may be just a number and an icon). */
    label: string;
    variant?: keyof typeof TOGGLE_VARIANT;
    children: ReactNode;
    className?: string;
}) {
    return (
        <BaseToggle
            value={value}
            aria-label={label}
            className={cn(
                "inline-flex h-7 min-w-11 items-center justify-center gap-1 rounded-control px-2 text-caption font-medium tabular-nums transition-colors select-none",
                "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[disabled]:hover:bg-transparent",
                TOGGLE_VARIANT[variant],
                FOCUS_RING,
                className,
            )}
        >
            {children}
        </BaseToggle>
    );
}
