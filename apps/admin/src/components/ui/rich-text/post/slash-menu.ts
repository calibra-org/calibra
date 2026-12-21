import { foldSearchText, searchTokens } from "@raayti/links";
import { type EditorState, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";

import { type SlashState, slashMenuKey } from "../core/slash";

import { topBlockAt } from "./block-move";
import { insertButton } from "./button";
import { insertCallout } from "./callout";
import { insertProductCard } from "./product-card";
import { insertProductGrid } from "./product-grid";
import { hasTocMarker, insertTocMarker } from "./toc-marker";

export {
    canOpenSlash,
    closeSlashMenu,
    NO_SLASH_VIEW,
    readSlash,
    SLASH_QUERY_MAX,
    type SlashHandlers,
    type SlashKey,
    slashMenu,
    slashMenuKey,
    type SlashState,
} from "../core/slash";

/** The menu's sections, in order («متن», «رسانه», «فروشگاه», «ساختار»). */
export const SLASH_GROUPS = ["text", "media", "shop", "structure"] as const;
export type SlashGroup = (typeof SLASH_GROUPS)[number];

export const SLASH_ITEM_IDS = [
    "paragraph",
    "h2",
    "h3",
    "h4",
    "bulletList",
    "orderedList",
    "quote",
    "codeBlock",
    "image",
    "gallery",
    "embed",
    "productCard",
    "productGrid",
    "button",
    "callout",
    "warning",
    "divider",
    "table",
    "toc",
] as const;
export type SlashItemId = (typeof SLASH_ITEM_IDS)[number];

/** One choice of the block menu. Its label is the interface's (`RichTextEditor.slash.items.<id>`). */
export interface SlashItem {
    id: SlashItemId;
    group: SlashGroup;
    /** Words that find it whatever the interface language (`/h2`, `/list`, `/تیتر`). */
    aliases: readonly string[];
    /** Only the document itself holds it (not a list, a callout or a table cell). */
    topLevel: boolean;
    /** Its Markdown shortcut, shown beside the label. */
    shortcut?: string;
}

/** The block menu's catalog, in display order; a choice never ships before the block it inserts. */
export const SLASH_ITEMS: readonly SlashItem[] = [
    { id: "paragraph", group: "text", aliases: ["p", "text", "paragraph", "متن", "پاراگراف"], topLevel: false },
    { id: "h2", group: "text", aliases: ["h2", "heading", "title", "تیتر", "عنوان", "تیتر2"], topLevel: true, shortcut: "##" },
    { id: "h3", group: "text", aliases: ["h3", "subheading", "تیتر", "عنوان", "تیتر3"], topLevel: true, shortcut: "###" },
    { id: "h4", group: "text", aliases: ["h4", "تیتر", "عنوان", "تیتر4"], topLevel: true, shortcut: "####" },
    { id: "bulletList", group: "text", aliases: ["ul", "list", "bullet", "فهرست", "لیست"], topLevel: false, shortcut: "-" },
    {
        id: "orderedList",
        group: "text",
        aliases: ["ol", "numbered", "number", "فهرست", "لیست", "شماره"],
        topLevel: false,
        shortcut: "1.",
    },
    { id: "quote", group: "text", aliases: ["quote", "blockquote", "نقل", "قول"], topLevel: true, shortcut: ">" },
    { id: "codeBlock", group: "text", aliases: ["code", "pre", "کد"], topLevel: true, shortcut: "```" },
    { id: "image", group: "media", aliases: ["image", "img", "photo", "picture", "تصویر", "عکس"], topLevel: true },
    {
        id: "gallery",
        group: "media",
        aliases: ["gallery", "images", "photos", "album", "carousel", "گالری", "آلبوم", "تصاویر", "عکس‌ها"],
        topLevel: true,
    },
    {
        id: "embed",
        group: "media",
        aliases: ["video", "embed", "youtube", "aparat", "ویدیو", "ویدئو", "فیلم", "آپارات", "یوتیوب"],
        topLevel: true,
    },
    { id: "productCard", group: "shop", aliases: ["product", "card", "محصول", "کالا", "کارت"], topLevel: true },
    {
        id: "productGrid",
        group: "shop",
        aliases: ["products", "product grid", "collection", "محصولات", "کالاها", "شبکه", "مجموعه"],
        topLevel: true,
    },
    { id: "button", group: "shop", aliases: ["button", "cta", "link", "دکمه", "پیوند"], topLevel: true },
    {
        id: "callout",
        group: "structure",
        aliases: ["callout", "note", "info", "tip", "نکته", "کادر"],
        topLevel: true,
        shortcut: ":::",
    },
    { id: "warning", group: "structure", aliases: ["warning", "alert", "callout", "هشدار", "کادر"], topLevel: true },
    {
        id: "divider",
        group: "structure",
        aliases: ["hr", "divider", "line", "rule", "جداکننده", "خط"],
        topLevel: true,
        shortcut: "---",
    },
    { id: "table", group: "structure", aliases: ["table", "grid", "جدول"], topLevel: true },
    {
        id: "toc",
        group: "structure",
        aliases: ["toc", "contents", "outline", "فهرست", "مطالب"],
        topLevel: true,
        shortcut: "[toc]",
    },
];

/** How well one folded token matches one item: 3 prefix of a name, 2 prefix of a word in it, 1 anywhere, 0 not at all. */
function tokenScore(token: string, names: readonly string[]): number {
    let best = 0;
    for (const name of names) {
        if (name.startsWith(token)) return 3;
        if (name.split(" ").some((word) => word.startsWith(token))) best = Math.max(best, 2);
        else if (name.includes(token)) best = Math.max(best, 1);
    }
    return best;
}

/**
 * The items a slash query finds, best first. The query and every name (the label and the aliases)
 * are folded the way the shop's search folds them (`ی`/`ي`, `ک`/`ك`, ZWNJ, Persian digits); each
 * word of the query must match a name, and a prefix of a name ranks above a prefix of a word inside
 * it, which ranks above a match anywhere (ties keep the catalog order). An empty query lists every
 * item with the recently used ones first.
 */
export function filterSlashItems(
    query: string,
    items: readonly SlashItem[],
    label: (id: SlashItemId) => string,
    recent: readonly SlashItemId[] = [],
): SlashItem[] {
    const tokens = searchTokens(query);
    if (tokens.length === 0) {
        const used = recent.flatMap((id) => items.filter((item) => item.id === id));
        return [...used, ...items.filter((item) => !recent.includes(item.id))];
    }
    const scored: { item: SlashItem; score: number; order: number }[] = [];
    items.forEach((item, order) => {
        const names = [foldSearchText(label(item.id)), ...item.aliases.map(foldSearchText)];
        let score = 0;
        for (const token of tokens) {
            const own = tokenScore(token, names);
            if (own === 0) return;
            score += own;
        }
        scored.push({ item, score, order });
    });
    return scored.sort((a, b) => b.score - a.score || a.order - b.order).map(({ item }) => item);
}

/** The menu's own memory of what was used this session (most recent first), for the empty query. */
const recentlyUsed: SlashItemId[] = [];
const RECENT_MAX = 4;

export function recentSlashItems(): readonly SlashItemId[] {
    return [...recentlyUsed];
}

export function rememberSlashItem(id: SlashItemId): void {
    const at = recentlyUsed.indexOf(id);
    if (at !== -1) recentlyUsed.splice(at, 1);
    recentlyUsed.unshift(id);
    recentlyUsed.length = Math.min(recentlyUsed.length, RECENT_MAX);
}

/** Empties the session memory (tests). */
export function forgetSlashItems(): void {
    recentlyUsed.length = 0;
}

/** Whether `item` can go where the caret is: top-level blocks only from the document's own paragraphs, one table of contents. */
export function slashItemAvailable(item: SlashItem, state: EditorState): boolean {
    if (item.topLevel && state.selection.$from.depth !== 1) return false;
    if (item.id === "toc" && hasTocMarker(state.doc)) return false;
    return true;
}

/**
 * Opens the menu from the gutter's «+»: in the caret's empty paragraph, or in a new empty
 * paragraph after the top-level block at `after`. The focus goes (or stays) in the text.
 */
export function openSlashMenu(view: EditorView, after?: number): boolean {
    const { state } = view;
    const paragraph = state.schema.nodes.paragraph;
    if (paragraph === undefined) return false;
    const { $from, empty } = state.selection;
    let tr = state.tr;
    let at: number;
    const block = after === undefined ? null : topBlockAt(state.doc, after);
    if (block !== null && block.node.type === paragraph && block.node.content.size === 0) {
        at = block.pos + 1;
    } else if (block === null && empty && $from.parent.type === paragraph && $from.parent.content.size === 0) {
        at = $from.pos;
    } else {
        const target = block ?? topBlockAt(state.doc, $from.pos);
        if (target === null) return false;
        const end = target.pos + target.node.nodeSize;
        tr = tr.insert(end, paragraph.create());
        at = end + 1;
    }
    tr.insertText("/", at);
    view.dispatch(
        tr
            .setSelection(TextSelection.create(tr.doc, at + 1))
            .setMeta(slashMenuKey, { open: at })
            .scrollIntoView(),
    );
    view.focus();
    return true;
}

/** What a choice needs from the editor box (the media picker lives in the frame, the video dialog in the post editor). */
export interface SlashActions {
    pickImage: () => void;
    /** Opens the video address dialog; the embed is inserted at the selection when it is confirmed. */
    pickEmbed?: () => void;
    /** Opens the media picker for several pictures; the gallery is inserted at the selection. */
    pickGallery?: () => void;
}

const RUN: Record<SlashItemId, (editor: Editor, actions: SlashActions) => void> = {
    paragraph: (editor) => editor.chain().focus().setParagraph().run(),
    h2: (editor) => editor.chain().focus().setNode("heading", { level: 2 }).run(),
    h3: (editor) => editor.chain().focus().setNode("heading", { level: 3 }).run(),
    h4: (editor) => editor.chain().focus().setNode("heading", { level: 4 }).run(),
    bulletList: (editor) => {
        if (!editor.isActive("bulletList")) editor.chain().focus().toggleBulletList().run();
    },
    orderedList: (editor) => {
        if (!editor.isActive("orderedList")) editor.chain().focus().toggleOrderedList().run();
    },
    quote: (editor) => editor.chain().focus().wrapIn("blockquote").run(),
    codeBlock: (editor) => editor.chain().focus().setCodeBlock().run(),
    image: (_editor, actions) => actions.pickImage(),
    gallery: (_editor, actions) => actions.pickGallery?.(),
    embed: (_editor, actions) => actions.pickEmbed?.(),
    productCard: (editor) => insertProductCard(editor),
    productGrid: (editor) => insertProductGrid(editor),
    button: (editor) => insertButton(editor),
    callout: (editor) => insertCallout(editor, "info"),
    warning: (editor) => insertCallout(editor, "warning"),
    divider: (editor) => editor.chain().focus().setHorizontalRule().run(),
    table: (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    toc: (editor) => insertTocMarker(editor),
};

/** Applies a choice: removes the `/query`, then turns the line into the block or inserts it there. */
export function runSlashItem(editor: Editor, id: SlashItemId, slash: SlashState, actions: SlashActions): void {
    editor
        .chain()
        .focus()
        .deleteRange({ from: slash.from, to: slash.from + 1 + slash.query.length })
        .setMeta(slashMenuKey, { close: true })
        .run();
    rememberSlashItem(id);
    RUN[id](editor, actions);
}
