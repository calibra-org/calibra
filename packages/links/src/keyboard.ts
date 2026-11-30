/**
 * The picker's keyboard model, shared by the storefront editor and the admin so both behave the
 * same. Focus stays in the search box (a combobox with `aria-activedescendant`); keys move a virtual
 * highlight over the flat list of visible options:
 *
 * - ↑ / ↓ move (wrapping), Home / End jump, Page Up / Down move by 5;
 * - Enter picks the highlighted option;
 * - Tab / Shift+Tab switch the kind filter (All, Products, Categories, …);
 * - Escape closes;
 * - in the category tree (empty query), the forward arrow (→ in LTR, ← in RTL) opens the highlighted
 *   category's children and the back arrow returns to its parent.
 *
 * Pure: it maps a key + the picker's facts to one action the UI applies.
 */
export interface PickerKeyContext {
    /** Visible options. */
    count: number;
    /** Highlighted option index, `-1` for none. */
    active: number;
    /** Number of kind filters, and the selected one. */
    filters: number;
    filter: number;
    dir: "ltr" | "rtl";
    /** The search box is empty (arrows then belong to the tree, not the caret). */
    queryEmpty: boolean;
    /** The highlighted option has children to open. */
    activeHasChildren: boolean;
    /** The tree is below its root. */
    canGoUp: boolean;
}

export interface PickerKey {
    key: string;
    shiftKey?: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    /** IME composition in progress (never act on it). */
    isComposing?: boolean;
}

export type PickerAction =
    | { type: "none" }
    | { type: "move"; active: number }
    | { type: "pick"; index: number }
    | { type: "filter"; filter: number }
    | { type: "drill"; index: number }
    | { type: "up" }
    | { type: "close" };

const NONE: PickerAction = { type: "none" };

function wrap(index: number, count: number): number {
    return ((index % count) + count) % count;
}

function clamp(index: number, count: number): number {
    return Math.max(0, Math.min(count - 1, index));
}

/** The action for one key press; `none` means "let the browser handle it". */
export function pickerKeyAction(event: PickerKey, context: PickerKeyContext): PickerAction {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return NONE;
    const { count, active } = context;
    switch (event.key) {
        case "ArrowDown":
            return count === 0 ? NONE : { type: "move", active: active < 0 ? 0 : wrap(active + 1, count) };
        case "ArrowUp":
            return count === 0 ? NONE : { type: "move", active: active < 0 ? count - 1 : wrap(active - 1, count) };
        case "Home":
            return count === 0 || !context.queryEmpty ? NONE : { type: "move", active: 0 };
        case "End":
            return count === 0 || !context.queryEmpty ? NONE : { type: "move", active: count - 1 };
        case "PageDown":
            return count === 0 ? NONE : { type: "move", active: clamp(Math.max(active, 0) + 5, count) };
        case "PageUp":
            return count === 0 ? NONE : { type: "move", active: clamp(Math.max(active, 0) - 5, count) };
        case "Enter":
            return active >= 0 && active < count ? { type: "pick", index: active } : NONE;
        case "Escape":
            return { type: "close" };
        case "Tab":
            if (context.filters <= 1) return NONE;
            return { type: "filter", filter: wrap(context.filter + (event.shiftKey ? -1 : 1), context.filters) };
        case "ArrowRight":
        case "ArrowLeft": {
            if (!context.queryEmpty) return NONE;
            const forward = (event.key === "ArrowRight") === (context.dir === "ltr");
            if (forward) return context.activeHasChildren && active >= 0 ? { type: "drill", index: active } : NONE;
            return context.canGoUp ? { type: "up" } : NONE;
        }
        default:
            return NONE;
    }
}
