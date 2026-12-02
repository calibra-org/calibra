"use client";

import { type ComponentProps, type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "#/components/ui/dropdown-menu";
import { MoreHorizontal } from "#/icons";

interface DataTableRowActionsProps {
    children: ReactNode;
    label: string;
    align?: "start" | "end" | "center";
}

const TRIGGER_CLASS = "size-7 text-muted-foreground hover:bg-accent hover:text-foreground";

/**
 * How the stand-in button handed over to the real menu: `focus` arms it as keyboard focus arrives
 * (the real trigger then handles the key itself), `click` mounts it already open. Hover does not
 * arm it: a hover render landing just before or during a press swapped the button out under the
 * pointer, or handed the press to a trigger whose effects had not run yet, and the menu stayed shut.
 */
type Arming = "focus" | "click";

function TriggerButton(props: ComponentProps<typeof Button> & { label: string }) {
    const { label, ...rest } = props;
    return (
        <Button {...rest} variant="ghost" size="icon" className={TRIGGER_CLASS} aria-label={label}>
            <MoreHorizontal className="size-4" aria-hidden="true" />
        </Button>
    );
}

/**
 * Sticky-end ⋯ menu trigger used as the row-actions cell. Children are {@link DropdownMenuItem}s.
 *
 * Every windowed row renders one, but the operator opens one at a time, so the menu root (its
 * floating tree, focus manager and listeners) mounts only once the button is clicked or reached
 * by keyboard focus. Until then a plain button of the same look stands in, which keeps scrolling a long page
 * from mounting a menu per row.
 */
export function DataTableRowActions({ children, label, align = "end" }: DataTableRowActionsProps) {
    const [arming, setArming] = useState<Arming | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);

    /** Focus arrived on the stand-in, which just unmounted — hand it to the real trigger. */
    useLayoutEffect(() => {
        if (arming === "focus") triggerRef.current?.focus();
    }, [arming]);

    if (arming === null) {
        return (
            <TriggerButton
                label={label}
                aria-haspopup="menu"
                aria-expanded={false}
                onFocus={(event) => {
                    if (event.currentTarget.matches(":focus-visible")) setArming("focus");
                }}
                onClick={() => setArming("click")}
            />
        );
    }

    return (
        <DropdownMenu defaultOpen={arming === "click"}>
            <DropdownMenuTrigger ref={triggerRef} render={(props) => <TriggerButton {...props} label={label} />} />
            <DropdownMenuContent align={align} className="min-w-44">
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
