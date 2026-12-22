import type { ComponentProps } from "react";

import { Check, ChevronDown } from "../icons";
import { cn } from "../lib/cn";
import { MENU_MOTION_CLASS } from "../lib/floating";

export { MENU_MOTION_CLASS };

/**
 * The one option-list language shared by every menu, select and combobox in the operator panels.
 *
 * - **One choice** (menu radio item, select item, single combobox / filter option): no leading
 *   indicator; the chosen row carries a check at the inline END and a `font-medium` label.
 * - **Many choices** (menu checkbox item, multi combobox, multi filter option, column visibility):
 *   a checkbox box at the inline START, so an unchecked row still reads as "can be ticked".
 * - Never a dot or a circle. Rows are 32px (`h-8`, 40px on touch), `px-2`, `rounded-md`, and the
 *   highlighted row (pointer or keyboard) is `bg-accent`.
 *
 * Base UI parts (`DropdownMenuRadioItem`, `SelectItem`, …) apply these classes themselves; the
 * exports below are for hand-rolled lists (Base UI `Combobox` rows, filter panes) so they match.
 */

/** Popup surface for a menu or option list. Never narrower than its trigger (`--anchor-width`, set by Base UI). */
export const MENU_POPUP_CLASS = cn(
    "min-w-[max(var(--anchor-width,0px),var(--menu-min-width,11rem))] max-w-[calc(100vw-1rem)]",
    "rounded-lg border border-border bg-popover p-1 text-popover-foreground text-ui shadow-popover outline-none",
    MENU_MOTION_CLASS,
);

/** Row geometry and highlight for every option kind (plain, radio, checkbox, select item, submenu trigger). */
export const MENU_ITEM_CLASS = cn(
    "relative flex h-8 w-full min-w-0 cursor-pointer select-none items-center gap-2 whitespace-nowrap rounded-md px-2 text-start text-ui outline-none pointer-coarse:h-10",
    /** A danger row's glyph takes the row's ink (set by the row), so the muted default skips it. */
    "[&_svg:not([class*='size-'])]:size-4 [&:not([data-variant=danger])_svg:not([class*='text-'])]:text-muted-foreground [&_svg]:shrink-0",
    "data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
    "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
);

/** The chosen row's label weight. Hand-rolled rows add it when selected; Base UI rows key it off their data attribute. */
export const MENU_ITEM_SELECTED_CLASS = "font-medium text-foreground";

/** Section heading inside a menu or select. */
export const MENU_LABEL_CLASS = "flex h-7 items-center gap-2 px-2 font-medium text-meta text-muted-foreground";

/** Hairline between menu sections; bleeds to the popup's edges. */
export const MENU_SEPARATOR_CLASS = "-mx-1 my-1 h-px bg-border";

/** The fixed end slot that holds the single-choice check. Always rendered, so labels never shift. */
export const MENU_CHECK_SLOT_CLASS = "ms-auto flex size-4 shrink-0 items-center justify-center";

/** The check glyph itself. Neutral ink: the label weight and the glyph mark the choice, not colour. */
export const MENU_CHECK_ICON_CLASS = "size-4 text-foreground";

/** The multi-choice box at the row start. Pair with `data-checked` (or {@link MenuCheckbox}'s `checked`). */
export const MENU_CHECKBOX_CLASS = cn(
    "grid size-4 shrink-0 place-items-center rounded-sm border border-[hsl(var(--control,var(--input)))] bg-[hsl(var(--control-fill,var(--field)))] text-primary-foreground",
    "transition-[background-color,border-color] duration-(--duration-fast) motion-reduce:transition-none",
);

/** The box's checked look. */
export const MENU_CHECKBOX_CHECKED_CLASS = "border-primary bg-primary";

export interface MenuItemCheckProps {
    /** Whether this row is the chosen one. The slot keeps its width either way. */
    selected: boolean;
    className?: string;
}

/** End-aligned check for a hand-rolled single-choice row. Decorative: the row carries `aria-selected` / `aria-checked`. */
export function MenuItemCheck({ selected, className }: MenuItemCheckProps) {
    return (
        <span data-slot="menu-item-check" aria-hidden="true" className={cn(MENU_CHECK_SLOT_CLASS, className)}>
            {selected ? <Check className={MENU_CHECK_ICON_CLASS} aria-hidden="true" /> : null}
        </span>
    );
}
MenuItemCheck.displayName = "MenuItemCheck";

export interface MenuCheckboxProps {
    checked: boolean;
    className?: string;
}

/** Start-aligned checkbox box for a hand-rolled multi-choice row. Decorative: the row carries the semantics. */
export function MenuCheckbox({ checked, className }: MenuCheckboxProps) {
    return (
        <span
            data-slot="menu-checkbox"
            data-checked={checked ? "" : undefined}
            aria-hidden="true"
            className={cn(MENU_CHECKBOX_CLASS, checked && MENU_CHECKBOX_CHECKED_CLASS, className)}
        >
            {checked ? <Check className="size-3.5 text-primary-foreground" aria-hidden="true" /> : null}
        </span>
    );
}
MenuCheckbox.displayName = "MenuCheckbox";

/**
 * The chevron at the end of a menu / select / combobox trigger. It turns over while the popup is
 * open (Base UI sets `data-popup-open` on the trigger) and holds still under reduced motion.
 */
export function MenuTriggerChevron({ className, ...props }: ComponentProps<"svg">) {
    return (
        <ChevronDown
            data-slot="menu-trigger-chevron"
            aria-hidden="true"
            className={cn(
                "size-3.5 shrink-0 text-faint transition-transform duration-(--duration-quick) ease-out motion-reduce:transition-none",
                "in-data-[popup-open]:rotate-180",
                className,
            )}
            {...props}
        />
    );
}
MenuTriggerChevron.displayName = "MenuTriggerChevron";
