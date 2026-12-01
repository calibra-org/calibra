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
    | "move-left"
    | "move-right"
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
    /** The event comes from the "add a section" gallery, whose rows are not the selected section. */
    inGallery?: boolean;
}

/** The keys that act on the selected section (never from inside the gallery: Delete there is not "delete the selection"). */
const SECTION_COMMANDS = new Set<ShortcutCommand>([
    "move-up",
    "move-down",
    "move-left",
    "move-right",
    "remove",
    "duplicate",
    "settings",
]);

export function shortcutFor(input: KeyInput): ShortcutCommand | null {
    const command = keyCommand(input);
    return command && input.inGallery && SECTION_COMMANDS.has(command) ? null : command;
}

function keyCommand(input: KeyInput): ShortcutCommand | null {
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
    /** Sideways moves: only where the section has a neighbour that way in its row (the handler decides). */
    if (input.altKey && key === "ArrowLeft") return "move-left";
    if (input.altKey && key === "ArrowRight") return "move-right";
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

/** Whether a keydown target is inside the "add a section" gallery. */
export function isGalleryTarget(target: EventTarget | null): boolean {
    if (!target || typeof (target as Element).closest !== "function") return false;
    return (target as Element).closest('[data-testid="composer-gallery"]') !== null;
}
