"use client";

import { Menu } from "@base-ui/react/menu";
import type { ComponentProps } from "react";

import { Check, ChevronEnd } from "../icons";
import { Kbd } from "../kbd";
import { cn } from "../lib/cn";
import { FLOATING_LAYER_CLASS, FLOATING_MOTION_CLASS } from "../lib/floating";

/** Shared row geometry + highlight for every item kind (plain, checkbox, radio, submenu trigger). */
const ITEM_CLASS = cn(
    "flex h-7 cursor-pointer select-none items-center gap-2 rounded-md px-2 text-ui outline-none pointer-coarse:h-9",
    "[&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground [&_svg]:shrink-0",
    "data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
    "data-[disabled]:pointer-events-none data-[disabled]:opacity-60",
);

/** Shared popup surface for the root menu and submenus. */
const POPUP_CLASS = cn(
    "min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground text-ui shadow-popover outline-none",
    FLOATING_MOTION_CLASS,
);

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
}

export function DropdownMenuContent({ className, sideOffset = 6, align = "end", children, ...props }: DropdownMenuContentProps) {
    return (
        <Menu.Portal>
            <Menu.Positioner sideOffset={sideOffset} align={align} className={FLOATING_LAYER_CLASS}>
                <Menu.Popup data-slot="dropdown-menu-content" className={cn(POPUP_CLASS, className)} {...props}>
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
}

export function DropdownMenuItem({ className, variant = "default", ...props }: DropdownMenuItemProps) {
    return (
        <Menu.Item
            data-slot="dropdown-menu-item"
            data-variant={variant}
            className={cn(
                ITEM_CLASS,
                variant === "danger" &&
                    "text-danger data-[highlighted]:bg-danger-subtle data-[highlighted]:text-danger [&_svg]:text-danger",
                className,
            )}
            {...props}
        />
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
    return (
        <div
            data-slot="dropdown-menu-label"
            className={cn("flex h-6 items-center px-2 font-medium text-meta text-muted-foreground", className)}
            {...props}
        />
    );
}
DropdownMenuLabel.displayName = "DropdownMenuLabel";

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof Menu.Separator>) {
    return (
        <Menu.Separator data-slot="dropdown-menu-separator" className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />
    );
}
DropdownMenuSeparator.displayName = "DropdownMenuSeparator";

export function DropdownMenuGroup(props: ComponentProps<typeof Menu.Group>) {
    return <Menu.Group {...props} />;
}
DropdownMenuGroup.displayName = "DropdownMenuGroup";

/** Accessible group label — must sit inside a {@link DropdownMenuGroup}. */
export function DropdownMenuGroupLabel({ className, ...props }: ComponentProps<typeof Menu.GroupLabel>) {
    return (
        <Menu.GroupLabel
            data-slot="dropdown-menu-group-label"
            className={cn("flex h-6 items-center px-2 font-medium text-meta text-muted-foreground", className)}
            {...props}
        />
    );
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

/** Toggle row. The check sits in a fixed leading slot so checked / unchecked rows stay aligned. */
export function DropdownMenuCheckboxItem({ className, children, ...props }: ComponentProps<typeof Menu.CheckboxItem>) {
    return (
        <Menu.CheckboxItem data-slot="dropdown-menu-checkbox-item" className={cn(ITEM_CLASS, "ps-2", className)} {...props}>
            <span className="flex size-4 shrink-0 items-center justify-center">
                <Menu.CheckboxItemIndicator>
                    <Check className="size-3.5" aria-hidden="true" />
                </Menu.CheckboxItemIndicator>
            </span>
            {children}
        </Menu.CheckboxItem>
    );
}
DropdownMenuCheckboxItem.displayName = "DropdownMenuCheckboxItem";

export function DropdownMenuRadioGroup(props: ComponentProps<typeof Menu.RadioGroup>) {
    return <Menu.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}
DropdownMenuRadioGroup.displayName = "DropdownMenuRadioGroup";

/** Single-choice row inside a {@link DropdownMenuRadioGroup}; a dot marks the selected value. */
export function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof Menu.RadioItem>) {
    return (
        <Menu.RadioItem data-slot="dropdown-menu-radio-item" className={cn(ITEM_CLASS, "ps-2", className)} {...props}>
            <span className="flex size-4 shrink-0 items-center justify-center">
                <Menu.RadioItemIndicator className="size-1.5 rounded-full bg-current" />
            </span>
            {children}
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
                <Menu.Popup data-slot="dropdown-menu-sub-content" className={cn(POPUP_CLASS, className)} {...props} />
            </Menu.Positioner>
        </Menu.Portal>
    );
}
DropdownMenuSubContent.displayName = "DropdownMenuSubContent";
