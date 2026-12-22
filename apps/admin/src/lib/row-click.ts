/**
 * Clicks on these never open the row: they are controls of their own. A list cell's hover-card
 * trigger (`data-slot="chip-list"`) is a keyboard button, but a mouse click on it still opens the row.
 */
const ROW_CONTROL =
    'a, button, input, select, textarea, label, [role="switch"], [role="checkbox"], [role="button"]:not([data-slot="chip-list"]), [role="menuitem"], [data-sortable-handle], [data-no-row-open]';

/** A click that landed on a control inside the row, which must do its own thing instead of opening the row. */
export function isRowControlClick(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(ROW_CONTROL) !== null;
}
