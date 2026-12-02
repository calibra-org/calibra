"use client";

import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import type { ComponentProps } from "react";

import { Check, Minus } from "../icons";
import { cn } from "../lib/cn";

export interface CheckboxProps extends ComponentProps<typeof BaseCheckbox.Root> {}

/**
 * Tier-2 checkbox. Wraps Base UI's `Checkbox.Root` + `Indicator` with the admin's input
 * language. Supports `data-[indeterminate]` natively via Base UI — pair with the `indeterminate`
 * prop on the Base UI root for tri-state behaviour; the indeterminate state renders a dash, not a check.
 */
export function Checkbox({ className, ...props }: CheckboxProps) {
    return (
        <BaseCheckbox.Root
            data-slot="checkbox"
            className={cn(
                /** Lock width + height with explicit min/max so a flex parent can't squash the box to a sliver. */
                "peer inline-grid size-4 min-h-4 min-w-4 shrink-0 basis-4 place-items-center rounded-sm border border-[hsl(var(--control,var(--input)))] bg-[hsl(var(--control-fill,var(--field)))] outline-none transition-[color,box-shadow,background-color,border-color]",
                "hover:border-input-hover",
                "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
                "disabled:cursor-not-allowed disabled:opacity-60",
                "data-[checked]:border-primary data-[checked]:bg-primary data-[checked]:text-primary-foreground",
                "data-[indeterminate]:border-primary data-[indeterminate]:bg-primary data-[indeterminate]:text-primary-foreground",
                className,
            )}
            {...props}
        >
            {/** Base UI keeps the indicator mounted for both checked and indeterminate; swap the glyph off its data attribute. */}
            <BaseCheckbox.Indicator className="group/indicator grid place-items-center text-current">
                <Check className="size-3.5 group-data-[indeterminate]/indicator:hidden" aria-hidden="true" />
                <Minus className="hidden size-3.5 group-data-[indeterminate]/indicator:block" aria-hidden="true" />
            </BaseCheckbox.Indicator>
        </BaseCheckbox.Root>
    );
}
Checkbox.displayName = "Checkbox";
