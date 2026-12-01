"use client";

import { Switch as BaseSwitch } from "@base-ui/react/switch";
import type { ComponentProps } from "react";

import { cn } from "../lib/cn";

export interface SwitchProps extends ComponentProps<typeof BaseSwitch.Root> {}

/**
 * Tier-2 on/off switch. Wraps Base UI's `Switch.Root` + `Thumb`. The thumb translates 4 units
 * to the inline-end edge on `data-[checked]`; the rtl-aware override swaps the direction so
 * the thumb still ends up on the inline-end side under right-to-left text. The off track is a
 * mid-tone (`muted-foreground`) rather than `input`, so "off" reads clearly on both light and dark
 * cards and stays distinct from the faded disabled state. In dark mode the checked thumb takes
 * full `foreground` so the "on" switch carries the brightest thumb, and the unchecked thumb is
 * toned down so "off" never reads as more active than "on".
 */
export function Switch({ className, ...props }: SwitchProps) {
    return (
        <BaseSwitch.Root
            data-slot="switch"
            className={cn(
                "peer inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent outline-none transition-colors duration-150",
                "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring focus-visible:outline-offset-2",
                "disabled:cursor-not-allowed disabled:opacity-60",
                "data-[checked]:bg-primary data-[unchecked]:bg-muted-foreground/40 dark:data-[unchecked]:bg-muted-foreground/35",
                className,
            )}
            {...props}
        >
            <BaseSwitch.Thumb
                data-slot="switch-thumb"
                className={cn(
                    "pointer-events-none block size-3 rounded-full bg-white shadow-sm ring-0 transition-transform dark:data-[unchecked]:bg-foreground/70",
                    "data-[checked]:translate-x-3 data-[unchecked]:translate-x-0 rtl:data-[checked]:-translate-x-3",
                )}
            />
        </BaseSwitch.Root>
    );
}
Switch.displayName = "Switch";
