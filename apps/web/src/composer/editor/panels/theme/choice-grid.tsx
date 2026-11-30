"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { ReactNode } from "react";

import { cn } from "../../ui";

export interface Choice {
    value: string;
    /** Accessible name (the visible content may be a swatch or a sample only). */
    label: string;
    content: ReactNode;
}

const FOCUS =
    "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

const LOOK = {
    /** Bordered cards (presets, corners, font pairings): the checked one takes the accent border. */
    card: "flex min-w-0 flex-col items-stretch gap-2 rounded-tile border border-border bg-surface p-2 text-start transition-[border-color,background-color] hover:border-border-strong data-[checked]:border-accent-ink data-[checked]:bg-accent-soft/40",
    /** Round colour swatches: the checked one gets a ring around it. */
    swatch: "grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-surface transition-shadow data-[checked]:ring-2 data-[checked]:ring-foreground",
} as const;

/**
 * A single-choice grid on Base UI RadioGroup (arrow keys move the selection, `role="radio"` on each
 * option): the theme panel's presets, swatches, corner styles and font pairings. `value` may match
 * no option (a custom colour, no preset), then nothing is checked and Tab lands on the first option.
 */
export function ChoiceGrid({
    label,
    value,
    choices,
    onChange,
    look,
    disabled,
    className,
    testId,
}: {
    label: string;
    value: string | null;
    choices: Choice[];
    onChange: (value: string) => void;
    look: keyof typeof LOOK;
    disabled: boolean;
    className?: string;
    testId?: string;
}) {
    return (
        <RadioGroup
            aria-label={label}
            value={value ?? ""}
            onValueChange={(next) => {
                if (typeof next === "string" && next !== value) onChange(next);
            }}
            disabled={disabled}
            className={className}
            data-testid={testId}
        >
            {choices.map((choice) => (
                <Radio.Root
                    key={choice.value}
                    value={choice.value}
                    aria-label={choice.label}
                    data-value={choice.value}
                    className={cn(
                        "cursor-pointer data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60",
                        LOOK[look],
                        FOCUS,
                    )}
                >
                    {choice.content}
                </Radio.Root>
            ))}
        </RadioGroup>
    );
}
