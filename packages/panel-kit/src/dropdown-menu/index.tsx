"use client";

import { Menu } from "@base-ui/react/menu";
import type { ComponentProps, ReactNode } from "react";

import { Check, ChevronEnd } from "../icons";
import { Kbd } from "../kbd";
import { cn } from "../lib/cn";
import { FLOATING_LAYER_CLASS } from "../lib/floating";
import {
    MENU_CHECK_ICON_CLASS,
    MENU_CHECK_SLOT_CLASS,
    MENU_CHECKBOX_CLASS,
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_POPUP_CLASS,
    MENU_SEPARATOR_CLASS,
} from "../menu-item";

/** Shared row geometry + highlight for every item kind (plain, checkbox, radio, submenu trigger). */
const ITEM_CLASS = MENU_ITEM_CLASS;

/**
 * Menu root. Non-modal by default, for the same reason as `Select`: a modal menu locks scrolling on
 * `<html>`, which does nothing in a viewport-pinned shell except flicker scrollbars and shift content
 * on open. Outside clicks still close the menu. Pass `modal` to opt back in.
 */
export function DropdownMenu(props: ComponentProps<typeof Menu.Root>) {
    return <Menu.Root modal={false} {...props} />;
}
DropdownMenu.displayName = "DropdownMenu";

export function DropdownMenuTrigger(props: ComponentProps<typeof Menu.Trigger>) {
    return <Menu.Trigger {...props} />;
}
DropdownMenuTrigger.displayName = "DropdownMenuTrigger";

export function DropdownMenuPortal(props: ComponentProps<typeof Menu.Portal>) {
    return <Menu.Portal {...props} />;
}
DropdownMenuPortal.displayName = "DropdownMenuPortal";

export interface DropdownMenuContentProps extends ComponentProps<typeof Menu.Popup> {
    sideOffset?: number;
    align?: "start" | "end" | "center";
    side?: ComponentProps<typeof Menu.Positioner>["side"];
    /**
     * What the menu sits against when it is not its trigger: a menu opened from the keyboard, or
     * one whose trigger must not open it on press (a drag handle that also opens a menu on click).
     */
    anchor?: ComponentProps<typeof Menu.Positioner>["anchor"];
}

export function DropdownMenuContent({
    className,
    sideOffset = 6,
    align = "end",
    side,
    anchor,
    children,
    ...props
}: DropdownMenuContentProps) {
    return (
        <Menu.Portal>
            <Menu.Positioner sideOffset={sideOffset} align={align} side={side} anchor={anchor} className={FLOATING_LAYER_CLASS}>
                <Menu.Popup data-slot="dropdown-menu-content" className={cn(MENU_POPUP_CLASS, className)} {...props}>
                    {children}
                </Menu.Popup>
            </Menu.Positioner>
        </Menu.Portal>
    );
}
DropdownMenuContent.displayName = "DropdownMenuContent";

export interface DropdownMenuItemProps extends ComponentProps<typeof Menu.Item> {
    /** `danger` paints the row in the danger tone — for destructive actions (delete, revoke). */
    variant?: "default" | "danger";
    /** Why the row cannot be chosen: disables it and writes the reason under its label (a row has no tooltip). */
    disabledReason?: ReactNode;
}

export function DropdownMenuItem({
    className,
    variant = "default",
    disabledReason,
    disabled,
    children,
    ...props
}: DropdownMenuItemProps) {
    const blocked = disabledReason !== undefined && disabledReason !== null && disabledReason !== "";
    return (
        <Menu.Item
            data-slot="dropdown-menu-item"
            data-variant={variant}
            className={cn(
                ITEM_CLASS,
                variant === "danger" &&
                    "text-danger data-[highlighted]:bg-danger-subtle data-[highlighted]:text-danger [&_svg]:text-danger",
                blocked && "h-auto max-w-72 flex-wrap gap-y-0.5 py-1.5 pointer-coarse:h-auto",
                className,
            )}
            disabled={blocked || disabled}
            {...props}
        >
            {children}
            {blocked && (
                <span
                    data-slot="dropdown-menu-item-reason"
                    className="w-full whitespace-normal text-meta text-muted-foreground [svg~&]:ps-6"
                >
                    {disabledReason}
                </span>
            )}
        </Menu.Item>
    );
}
DropdownMenuItem.displayName = "DropdownMenuItem";

/**
 * Section heading inside the dropdown. Rendered as a plain `<div>` because `Menu.GroupLabel`
 * requires a `<Menu.Group>` parent (Base UI throws `MenuGroupRootContext is missing` otherwise).
 * Wrap with {@link DropdownMenuGroup} + use `<Menu.GroupLabel>` directly when you need an
 * a11y-grouped label.
 */
export function DropdownMenuLabel({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="dropdown-menu-label" className={cn(MENU_LABEL_CLASS, className)} {...props} />;
}
DropdownMenuLabel.displayName = "DropdownMenuLabel";

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof Menu.Separator>) {
    return <Menu.Separator data-slot="dropdown-menu-separator" className={cn(MENU_SEPARATOR_CLASS, className)} {...props} />;
}
DropdownMenuSeparator.displayName = "DropdownMenuSeparator";

export function DropdownMenuGroup(props: ComponentProps<typeof Menu.Group>) {
    return <Menu.Group {...props} />;
}
DropdownMenuGroup.displayName = "DropdownMenuGroup";

/** Accessible group label — must sit inside a {@link DropdownMenuGroup}. */
export function DropdownMenuGroupLabel({ className, ...props }: ComponentProps<typeof Menu.GroupLabel>) {
    return <Menu.GroupLabel data-slot="dropdown-menu-group-label" className={cn(MENU_LABEL_CLASS, className)} {...props} />;
}
DropdownMenuGroupLabel.displayName = "DropdownMenuGroupLabel";

/**
 * Trailing keyboard-shortcut hint inside an item, pushed to the inline end. Pass `keys` in the `Kbd`
 * grammar (`"Mod+P"`) for platform-aware key caps; plain children still render as quiet text.
 */
export function DropdownMenuShortcut({ className, keys, ...props }: ComponentProps<"kbd"> & { keys?: string }) {
    if (keys !== undefined) {
        return <Kbd keys={keys} size="sm" data-slot="dropdown-menu-shortcut" className={cn("ms-auto ps-4", className)} />;
    }
    return (
        <kbd
            data-slot="dropdown-menu-shortcut"
            className={cn("ms-auto ps-4 font-sans text-faint text-micro tabular-nums", className)}
            {...props}
        />
    );
}
DropdownMenuShortcut.displayName = "DropdownMenuShortcut";

/**
 * Toggle row for a multi-choice menu (column visibility, filters). A checkbox box sits at the inline
 * start so unchecked rows still read as tickable; single-choice menus use {@link DropdownMenuRadioItem}.
 * Stays open on click so several boxes can be ticked in one visit.
 */
export function DropdownMenuCheckboxItem({ className, children, ...props }: ComponentProps<typeof Menu.CheckboxItem>) {
    return (
        <Menu.CheckboxItem
            data-slot="dropdown-menu-checkbox-item"
            className={cn(ITEM_CLASS, "group/menu-item data-[checked]:font-medium", className)}
            {...props}
        >
            <span
                aria-hidden="true"
                className={cn(
                    MENU_CHECKBOX_CLASS,
                    "group-data-[checked]/menu-item:border-primary group-data-[checked]/menu-item:bg-primary",
                )}
            >
                <Menu.CheckboxItemIndicator>
                    <Check className="size-3.5 text-primary-foreground" aria-hidden="true" />
                </Menu.CheckboxItemIndicator>
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
        </Menu.CheckboxItem>
    );
}
DropdownMenuCheckboxItem.displayName = "DropdownMenuCheckboxItem";

export function DropdownMenuRadioGroup(props: ComponentProps<typeof Menu.RadioGroup>) {
    return <Menu.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}
DropdownMenuRadioGroup.displayName = "DropdownMenuRadioGroup";

/**
 * Single-choice row inside a {@link DropdownMenuRadioGroup}. The chosen row shows a check at the
 * inline END and a `font-medium` label; there is no leading dot. The end slot is always rendered so
 * labels never shift as the choice moves. Closes the menu on pick (`closeOnClick={false}` to keep it open).
 */
export function DropdownMenuRadioItem({
    className,
    children,
    closeOnClick = true,
    ...props
}: ComponentProps<typeof Menu.RadioItem>) {
    return (
        <Menu.RadioItem
            data-slot="dropdown-menu-radio-item"
            closeOnClick={closeOnClick}
            className={cn(ITEM_CLASS, "data-[checked]:font-medium data-[checked]:text-foreground", className)}
            {...props}
        >
            <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
            <span data-slot="dropdown-menu-radio-check" aria-hidden="true" className={MENU_CHECK_SLOT_CLASS}>
                <Menu.RadioItemIndicator className="flex items-center justify-center">
                    <Check className={MENU_CHECK_ICON_CLASS} aria-hidden="true" />
                </Menu.RadioItemIndicator>
            </span>
        </Menu.RadioItem>
    );
}
DropdownMenuRadioItem.displayName = "DropdownMenuRadioItem";

/** Root of a nested submenu: wrap a {@link DropdownMenuSubTrigger} + {@link DropdownMenuSubContent}. */
export function DropdownMenuSub(props: ComponentProps<typeof Menu.SubmenuRoot>) {
    return <Menu.SubmenuRoot {...props} />;
}
DropdownMenuSub.displayName = "DropdownMenuSub";

/** Row that opens a submenu toward the inline end (the chevron flips under RTL). */
export function DropdownMenuSubTrigger({ className, children, ...props }: ComponentProps<typeof Menu.SubmenuTrigger>) {
    return (
        <Menu.SubmenuTrigger
            data-slot="dropdown-menu-sub-trigger"
            className={cn(ITEM_CLASS, "data-[popup-open]:bg-accent data-[popup-open]:text-accent-foreground", className)}
            {...props}
        >
            {children}
            <ChevronEnd className="ms-auto size-4 text-muted-foreground" aria-hidden="true" />
        </Menu.SubmenuTrigger>
    );
}
DropdownMenuSubTrigger.displayName = "DropdownMenuSubTrigger";

export interface DropdownMenuSubContentProps extends ComponentProps<typeof Menu.Popup> {
    sideOffset?: number;
    alignOffset?: number;
}

/** Submenu surface. Shares the root popup's look, motion and z-layer. */
export function DropdownMenuSubContent({ className, sideOffset = 2, alignOffset = -4, ...props }: DropdownMenuSubContentProps) {
    return (
        <Menu.Portal>
            <Menu.Positioner sideOffset={sideOffset} alignOffset={alignOffset} className={FLOATING_LAYER_CLASS}>
                <Menu.Popup
                    data-slot="dropdown-menu-sub-content"
                    className={cn(MENU_POPUP_CLASS, "min-w-44", className)}
                    {...props}
                />
            </Menu.Positioner>
        </Menu.Portal>
    );
}
DropdownMenuSubContent.displayName = "DropdownMenuSubContent";
