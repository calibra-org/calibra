"use client";

import type { ComponentProps, ReactNode } from "react";

import { IconButton } from "#/components/ui/button";
import { ariaKeyShortcuts, Kbd, useApplePlatform } from "#/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/ui/tooltip";
import { cn } from "#/lib/utils";

export interface ToolButtonProps extends Omit<ComponentProps<typeof IconButton>, "children" | "aria-label"> {
    children: ReactNode;
    /** Accessible name; also the tooltip. */
    label: string;
    /** Shortcut in the `Kbd` grammar (`"Mod+B"`), drawn in the tooltip and exposed as `aria-keyshortcuts`. */
    keys?: string;
    /** Toggle state (mark / node active at the cursor), exposed as `aria-pressed`. Omit for plain actions. */
    active?: boolean;
}

/**
 * One editor control: a ghost `sm` icon button (the toolbar size, §4.3) with a tooltip naming it and
 * its platform-aware shortcut. Pressed toggles use the selection tint (`bg-selected`), never a ring.
 * `data-toolbar-item` is what the toolbar's roving focus walks. Also used as the `render` target of
 * popover / menu triggers, so it forwards every prop (and the ref) to the button.
 */
export function ToolButton({ children, label, keys, active, className, ...props }: ToolButtonProps) {
    const apple = useApplePlatform();
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <IconButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        tooltip={false}
                        data-toolbar-item=""
                        aria-label={label}
                        aria-pressed={active}
                        aria-keyshortcuts={keys === undefined ? undefined : ariaKeyShortcuts(keys, apple)}
                        className={cn(
                            "shrink-0 [&_svg]:size-4",
                            active === true && "bg-selected text-foreground hover:bg-selected-hover",
                            className,
                        )}
                        {...props}
                    />
                }
            >
                {children}
            </TooltipTrigger>
            <TooltipContent className="flex items-center gap-2">
                <span>{label}</span>
                {keys !== undefined && <Kbd keys={keys} size="sm" />}
            </TooltipContent>
        </Tooltip>
    );
}
