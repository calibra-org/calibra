"use client";

import { Switch as BaseSwitch } from "@base-ui/react/switch";
import type { ComponentProps } from "react";

import { cn } from "../lib/cn";

export interface SwitchProps extends ComponentProps<typeof BaseSwitch.Root> {}

/**
 * Tier-2 on/off switch. Wraps Base UI's `Switch.Root` + `Thumb`. The thumb translates 4 units
 * to the inline-end edge on `data-[checked]`; the rtl-aware override swaps the direction so
 * the thumb still ends up on the inline-end side under right-to-left text. The off track is the
 * control-border step (`bg-input`, 3:1 against the card in both themes), so "off" reads clearly and
 * stays distinct from the faded disabled state; "on" is the primary fill. The thumb is white in both.
 */
export function Switch({ className, ...props }: SwitchProps) {
    return (
        <BaseSwitch.Root
            data-slot="switch"
            className={cn(
                "peer inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent outline-none transition-colors duration-150",
                "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
                "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
                "data-[checked]:bg-primary data-[unchecked]:bg-[hsl(var(--control,var(--input)))]",
                className,
            )}
            {...props}
        >
            <BaseSwitch.Thumb
                data-slot="switch-thumb"
                className={cn(
                    "pointer-events-none block size-3 rounded-full bg-control-thumb shadow-xs ring-0 transition-transform",
                    "data-[checked]:translate-x-3 data-[unchecked]:translate-x-0 rtl:data-[checked]:-translate-x-3",
                )}
            />
        </BaseSwitch.Root>
    );
}
Switch.displayName = "Switch";
