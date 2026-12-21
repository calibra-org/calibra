import { type EditorState, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Extension } from "@tiptap/react";

/** The menu's state: open while a `/` the menu owns sits before the caret, in the same textblock. */
export interface SlashState {
    active: boolean;
    /** Where the `/` is. */
    from: number;
    /** What follows the `/` up to the caret. */
    query: string;
}

export const slashMenuKey = new PluginKey<SlashState>("raaytiSlash");

const CLOSED: SlashState = { active: false, from: 0, query: "" };

/** Longest query the menu follows; past it the `/` reads as ordinary text. */
export const SLASH_QUERY_MAX = 24;

/** The keys the menu takes while it is open (everything else types). */
export type SlashKey = "ArrowDown" | "ArrowUp" | "Enter" | "Tab";
const MENU_KEYS = new Set<string>(["ArrowDown", "ArrowUp", "Enter", "Tab"]);

/** What the plugin asks the menu's view (read through a ref, so the editor is built once). */
export interface SlashHandlers {
    /** Whether any item matches `query` (a query with a space closes the menu once nothing does). */
    hasMatch: (query: string) => boolean;
    /** A menu key while the menu is open; `true` when the view used it. */
    onKey: (key: SlashKey) => boolean;
}

/** Handlers for an editor without a menu view (tests, the server): every query matches, no key is taken. */
export const NO_SLASH_VIEW: { current: SlashHandlers } = { current: { hasMatch: () => true, onKey: () => false } };

/**
 * Whether typing `/` over `from..to` opens the menu: in a textblock that is not code, outside a
 * link, at the start of an empty line or after whitespace.
 */
export function canOpenSlash(state: EditorState, from: number, to: number = from): boolean {
    const $from = state.doc.resolve(from);
    const parent = $from.parent;
    if (!parent.isTextblock || parent.type.spec.code === true) return false;
    if (!$from.sameParent(state.doc.resolve(to))) return false;
    if ($from.marks().some((mark) => mark.type.name === "link")) return false;
    if ($from.parentOffset === 0) return parent.content.size === to - from;
    return /\s/.test(state.doc.textBetween(from - 1, from, "\n", "\n"));
}

/** The menu's state for a `/` at `from` in `state`, or closed when the caret has left it. */
export function readSlash(state: EditorState, from: number, hasMatch: (query: string) => boolean): SlashState {
    const { selection, doc } = state;
    if (!selection.empty || from < 0 || from + 1 > doc.content.size) return CLOSED;
    const $head = selection.$head;
    if ($head.pos <= from || !doc.resolve(from).sameParent($head)) return CLOSED;
    if (doc.textBetween(from, from + 1) !== "/") return CLOSED;
    const query = doc.textBetween(from + 1, $head.pos, "\n", "\n");
    if (query.length > SLASH_QUERY_MAX || /^\s/.test(query) || (/\s/.test(query) && !hasMatch(query))) return CLOSED;
    return { active: true, from, query };
}

type SlashMeta = { open: number } | { close: true };

function slashPlugin(handlers: { current: SlashHandlers }): Plugin<SlashState> {
    return new Plugin<SlashState>({
        key: slashMenuKey,
        state: {
            init: () => CLOSED,
            apply(tr, value, _old, state) {
                const meta = tr.getMeta(slashMenuKey) as SlashMeta | undefined;
                if (meta !== undefined && "close" in meta) return CLOSED;
                if (meta !== undefined) return readSlash(state, meta.open, handlers.current.hasMatch);
                if (!value.active || (!tr.docChanged && !tr.selectionSet)) return value;
                return readSlash(state, tr.mapping.map(value.from, 1), handlers.current.hasMatch);
            },
        },
        props: {
            handleTextInput(view, from, to, text) {
                if (text !== "/" || slashMenuKey.getState(view.state)?.active || !canOpenSlash(view.state, from, to)) {
                    return false;
                }
                const tr = view.state.tr.insertText("/", from, to);
                view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 1)).setMeta(slashMenuKey, { open: from }));
                return true;
            },
            handleKeyDown(view, event) {
                if (!slashMenuKey.getState(view.state)?.active || event.isComposing) return false;
                if (event.key === "Escape") {
                    closeSlashMenu(view);
                    return true;
                }
                if (!MENU_KEYS.has(event.key) || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
                return handlers.current.onKey(event.key as SlashKey);
            },
            handleDOMEvents: {
                blur(view) {
                    if (slashMenuKey.getState(view.state)?.active) closeSlashMenu(view);
                    return false;
                },
            },
        },
    });
}

/** Closes the menu and keeps what was typed (`Esc`, a blur). */
export function closeSlashMenu(view: EditorView): void {
    view.dispatch(view.state.tr.setMeta(slashMenuKey, { close: true }));
}

/**
 * A slash menu's ProseMirror side (`PluginKey("raaytiSlash")`), shared by the post and support
 * presets (each draws its own menu): it opens when `/` is typed at the
 * start of an empty line or after a space (never in code or a link), follows the query up to the
 * caret and closes on `Esc` (the `/` stays), a blur, a space-led query or one with a space that
 * finds nothing, or the caret leaving it. While open, ↑ ↓ Enter Tab go to the view
 * (the post's `slash-menu-view.tsx`, the support editor's `support-slash-menu.tsx`); the focus never leaves the text. Runs before the other key maps.
 */
export function slashMenu(handlers: { current: SlashHandlers }) {
    return Extension.create({
        name: "raaytiSlashMenu",
        priority: 1000,
        addProseMirrorPlugins() {
            return [slashPlugin(handlers)];
        },
    });
}
