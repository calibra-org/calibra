/**
 * The editor's global keyboard map (pure): which command a keydown means. Typing in a field or in
 * inline text keeps its own keys, except the few that are safe everywhere (save, Escape).
 */
export type ShortcutCommand =
    | "undo"
    | "redo"
    | "save"
    | "escape"
    | "help"
    | "move-up"
    | "move-down"
    | "remove"
    | "duplicate"
    | "settings";

export interface KeyInput {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    /** The event target is a text field, a select or editable text. */
    typing: boolean;
}

export function shortcutFor(input: KeyInput): ShortcutCommand | null {
    const mod = input.ctrlKey || input.metaKey;
    const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;
    if (mod && !input.altKey && key === "s") return "save";
    if (key === "Escape") return "escape";
    if (input.typing) return null;
    if (mod && !input.altKey && key === "z") return input.shiftKey ? "redo" : "undo";
    if (input.ctrlKey && !input.metaKey && !input.altKey && key === "y") return "redo";
    if (mod && !input.altKey && key === "d") return "duplicate";
    if (mod) return null;
    if (input.altKey && key === "ArrowUp") return "move-up";
    if (input.altKey && key === "ArrowDown") return "move-down";
    if (input.altKey) return null;
    if (key === "?") return "help";
    if (key === "Delete" || key === "Backspace") return "remove";
    if (key === "s" && !input.shiftKey) return "settings";
    return null;
}

/** Whether a keydown target is somewhere the merchant types. */
export function isTypingTarget(target: EventTarget | null): boolean {
    if (!target || typeof (target as Element).closest !== "function") return false;
    const element = target as Element;
    return element.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])") !== null;
}
