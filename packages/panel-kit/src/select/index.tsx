"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import type { ComponentProps } from "react";

import { Check } from "../icons";
import { cn } from "../lib/cn";
import { FLOATING_LAYER_CLASS, MENU_MOTION_CLASS } from "../lib/floating";
import {
    MENU_CHECK_ICON_CLASS,
    MENU_CHECK_SLOT_CLASS,
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_SEPARATOR_CLASS,
    MenuTriggerChevron,
} from "../menu-item";
import { Spinner } from "../spinner";

/**
 * Select root. Non-modal by default: a modal select locks scrolling on `<html>`, which in these
 * panels is pointless (the shell is pinned to the viewport and `<main>` is the scroll container) and
 * toggling it on every open made scrollbars flicker and content shift. Pass `modal` to opt back in.
 */
export function Select(props: ComponentProps<typeof BaseSelect.Root>) {
    return <BaseSelect.Root modal={false} {...props} />;
}
Select.displayName = "Select";

/** Single-line trigger label — a long value ellipsis-truncates inside the fixed-height trigger instead of wrapping out of it. */
export function SelectValue({ className, ...props }: ComponentProps<typeof BaseSelect.Value>) {
    return (
        <BaseSelect.Value
            data-slot="select-value"
            className={typeof className === "function" ? className : cn("min-w-0 flex-1 truncate text-start", className)}
            {...props}
        />
    );
}
SelectValue.displayName = "SelectValue";

export interface SelectTriggerProps extends ComponentProps<typeof BaseSelect.Trigger> {
    /** Render an inline `<Spinner />` instead of the chevron — set while the parent is fetching options. */
    loading?: boolean;
}

export function SelectTrigger({ className, children, loading, ...props }: SelectTriggerProps) {
    return (
        <BaseSelect.Trigger
            data-slot="select-trigger"
            className={cn(
                "flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-field px-2.5 py-1 text-ui outline-none transition-[color,box-shadow,border-color] pointer-coarse:h-9",
                "hover:border-input-hover",
                "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20",
                "data-[popup-open]:border-ring data-[popup-open]:ring-2 data-[popup-open]:ring-ring/20",
                "disabled:cursor-not-allowed disabled:opacity-60",
                className,
            )}
            {...props}
        >
            {children}
            <BaseSelect.Icon>
                {loading === true ? (
                    <Spinner className="text-muted-foreground" />
                ) : (
                    <MenuTriggerChevron className="text-muted-foreground" />
                )}
            </BaseSelect.Icon>
        </BaseSelect.Trigger>
    );
}
SelectTrigger.displayName = "SelectTrigger";

export function SelectContent({ className, children, ...props }: ComponentProps<typeof BaseSelect.Popup>) {
    return (
        <BaseSelect.Portal>
            <BaseSelect.Positioner sideOffset={6} alignItemWithTrigger={false} align="start" className={FLOATING_LAYER_CLASS}>
                {/**
                 * The popup is never narrower than its trigger (`--anchor-width`, measured by Base UI)
                 * nor than 9rem, and grows with its longest option up to 24rem so a compact `w-fit`
                 * trigger does not truncate its labels. A trigger wider than that cap keeps the
                 * popup at its own width (`min-width` beats `max-width`), so both edges line up.
                 */}
                <BaseSelect.Popup
                    data-slot="select-content"
                    className={cn(
                        "max-h-80 w-max min-w-[max(var(--anchor-width),9rem)] max-w-[min(24rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-popover outline-none",
                        MENU_MOTION_CLASS,
                        className,
                    )}
                    {...props}
                >
                    {children}
                </BaseSelect.Popup>
            </BaseSelect.Positioner>
        </BaseSelect.Portal>
    );
}
SelectContent.displayName = "SelectContent";

/**
 * One option. The chosen option shows a check at the inline END and a `font-medium` label (the
 * panel-wide single-choice language, see `menu-item`); the end slot is always rendered so labels
 * never shift.
 */
export function SelectItem({ className, children, ...props }: ComponentProps<typeof BaseSelect.Item>) {
    return (
        <BaseSelect.Item
            data-slot="select-item"
            className={cn(MENU_ITEM_CLASS, "data-[selected]:font-medium data-[selected]:text-foreground", className)}
            {...props}
        >
            {/** Single-line item text — long values ellipsis-truncate instead of pushing the popup wider than the trigger anchor. */}
            <BaseSelect.ItemText className="min-w-0 flex-1 truncate">{children}</BaseSelect.ItemText>
            <span data-slot="select-item-check" aria-hidden="true" className={MENU_CHECK_SLOT_CLASS}>
                <BaseSelect.ItemIndicator className="flex items-center justify-center">
                    <Check className={MENU_CHECK_ICON_CLASS} aria-hidden="true" />
                </BaseSelect.ItemIndicator>
            </span>
        </BaseSelect.Item>
    );
}
SelectItem.displayName = "SelectItem";

/** Groups related options; pair with {@link SelectGroupLabel} for an accessible heading. */
export function SelectGroup(props: ComponentProps<typeof BaseSelect.Group>) {
    return <BaseSelect.Group data-slot="select-group" {...props} />;
}
SelectGroup.displayName = "SelectGroup";

/** Heading for a {@link SelectGroup}. */
export function SelectGroupLabel({ className, ...props }: ComponentProps<typeof BaseSelect.GroupLabel>) {
    return <BaseSelect.GroupLabel data-slot="select-group-label" className={cn(MENU_LABEL_CLASS, className)} {...props} />;
}
SelectGroupLabel.displayName = "SelectGroupLabel";

/** Hairline between option groups. */
export function SelectSeparator({ className, ...props }: ComponentProps<typeof BaseSelect.Separator>) {
    return <BaseSelect.Separator data-slot="select-separator" className={cn(MENU_SEPARATOR_CLASS, className)} {...props} />;
}
SelectSeparator.displayName = "SelectSeparator";
