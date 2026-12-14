import type { PostDocument } from "@raayti/composer/post";
import type { Editor } from "@tiptap/react";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import fa from "../../../../../messages/fa.json";
import { postDocument } from "../presets/post";

import { forgetSlashItems, NO_SLASH_VIEW, type SlashHandlers } from "./slash-menu";
import { SlashMenuView } from "./slash-menu-view";
import { destroyTestEditors, paragraph, pressKey, testEditor, typeText } from "./test-editor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    /** jsdom has no layout: the list scrolls its highlighted option into view. */
    Element.prototype.scrollIntoView ??= () => undefined;
    forgetSlashItems();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    destroyTestEditors();
});

function setup(): { editor: Editor; picked: string[] } {
    const handlers: { current: SlashHandlers } = { current: NO_SLASH_VIEW.current };
    const editor = testEditor({ type: "doc", content: [paragraph()] } as PostDocument, { slash: handlers });
    const picked: string[] = [];
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                <SlashMenuView
                    editor={editor}
                    container={container}
                    handlersRef={handlers}
                    actions={{ pickImage: () => picked.push("image") }}
                />
            </NextIntlClientProvider>,
        ),
    );
    editor.commands.setTextSelection(1);
    editor.view.focus();
    return { editor, picked };
}

const listbox = () => container.querySelector<HTMLElement>("[role=listbox]");
const options = () => [...container.querySelectorAll<HTMLElement>("[role=option]")];

describe("SlashMenuView", () => {
    it("shows the grouped list under the `/` and points the text box at the highlighted option", () => {
        const { editor } = setup();
        expect(listbox()).toBeNull();
        act(() => typeText(editor, "/"));
        expect(listbox()?.getAttribute("aria-label")).toBe("بلوک‌ها");
        const groups = [...container.querySelectorAll("[role=group]")].map(
            (group) => document.getElementById(group.getAttribute("aria-labelledby") ?? "")?.textContent,
        );
        expect(groups).toEqual(["متن", "رسانه", "فروشگاه", "ساختار"]);
        expect(editor.view.dom.getAttribute("aria-controls")).toBe(listbox()?.id);
        expect(editor.view.dom.getAttribute("aria-activedescendant")).toBe(options()[0]?.id);
        act(() => {
            pressKey(editor, "ArrowDown");
        });
        expect(editor.view.dom.getAttribute("aria-activedescendant")).toBe(options()[1]?.id);
        expect(options()[1]?.getAttribute("aria-selected")).toBe("true");
        expect(document.activeElement).toBe(editor.view.dom);
    });

    it("filters as the query grows and applies the pick on Enter, keeping the focus in the text", () => {
        const { editor } = setup();
        act(() => typeText(editor, "/تیتر ۳"));
        expect(options()[0]?.textContent).toContain("تیتر ۳");
        act(() => {
            pressKey(editor, "Enter");
        });
        expect(listbox()).toBeNull();
        expect(postDocument(editor).content[0]).toEqual({ type: "heading", attrs: { level: 3 } });
        expect(editor.view.dom.hasAttribute("aria-activedescendant")).toBe(false);
        expect(document.activeElement).toBe(editor.view.dom);
    });

    it("never takes the focus on a press, and a click applies the option", () => {
        const { editor, picked } = setup();
        act(() => typeText(editor, "/تصویر"));
        const option = options()[0]!;
        const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
        option.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        act(() => option.click());
        expect(picked).toEqual(["image"]);
        expect(document.activeElement).toBe(editor.view.dom);
        expect(postDocument(editor).content[0]).toEqual({ type: "paragraph" });
    });

    it("says when nothing matches", () => {
        const { editor } = setup();
        act(() => typeText(editor, "/zzz"));
        expect(listbox()?.textContent).toBe(fa.RichTextEditor.slash.empty);
        expect(editor.view.dom.hasAttribute("aria-activedescendant")).toBe(false);
    });
});
