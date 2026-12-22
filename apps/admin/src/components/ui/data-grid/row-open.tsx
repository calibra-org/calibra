"use client";

import type { MouseEvent, ReactNode } from "react";

import { cn } from "#/lib/utils";

/** Clicks on these do their own thing, never open the row. */
const ROW_CLICK_IGNORE =
    "button, a, input, select, textarea, label, [role='button'], [role='checkbox'], [role='menuitem'], [role='switch'], [data-no-row-open]";

/** A chip list acts as a button for the keyboard only: a click on it still opens its row. */
const CHIP_LIST = "[data-slot='chip-list']";

/** Whether a click inside a table row, or its phone card, means "open this record". */
export function isRowOpenClick(event: MouseEvent<HTMLElement>): boolean {
    const target = event.target as HTMLElement;
    /** React bubbles portal clicks (menus, dialogs opened from a cell) up to the row: only real row DOM opens it. */
    if (!event.currentTarget.contains(target)) return false;
    const control = target.closest(ROW_CLICK_IGNORE);
    if (control !== null && !control.matches(CHIP_LIST)) return false;
    /** A drag-to-select of the row's text is reading, not opening. */
    return (window.getSelection()?.toString() ?? "").length === 0;
}

/**
 * A row's card on phones. With `onOpen` a tap anywhere on it opens the record, exactly like a click on
 * the row does on a wide screen, so a list's `renderCard` only draws: it needs no link or handler of
 * its own, and any control it does hold keeps its own action.
 */
export function DataTableCard({ onOpen, children }: { onOpen?: () => void; children: ReactNode }) {
    if (onOpen === undefined) return <div className="px-4 py-3">{children}</div>;
    return (
        // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the row's twin: a button role would swallow the controls and links a card may hold
        <div
            data-slot="data-table-card"
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable like the table row it stands for; Enter opens it
            tabIndex={0}
            onClick={(event) => {
                if (isRowOpenClick(event)) onOpen();
            }}
            onKeyDown={(event) => {
                if (event.key !== "Enter" || event.target !== event.currentTarget) return;
                event.preventDefault();
                onOpen();
            }}
            className={cn(
                "cursor-pointer px-4 py-3 outline-none transition-colors hover:bg-accent active:bg-accent",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            )}
        >
            {children}
        </div>
    );
}
