import type { PostDocument } from "@raayti/composer/post";
import type { Editor } from "@tiptap/react";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import fa from "../../../../../messages/fa.json";
import { postDocument } from "../presets/post";

import { BlockGutter, type GutterHandlers } from "./block-gutter";
import { setHoveredBlock } from "./block-handle";
import { slashMenuKey } from "./slash-menu";
import { destroyTestEditors, paragraph, pressKey, testEditor } from "./test-editor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    Element.prototype.scrollIntoView ??= () => undefined;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    destroyTestEditors();
});

/** A post editor with the gutter mounted beside it; `Mod+/` reaches the gutter the way the body editor wires it. */
function setup(content: PostDocument): Editor {
    const keys: { current: GutterHandlers } = { current: { openMenu: () => false } };
    const editor = testEditor(content, { postKeys: { blockMenu: () => keys.current.openMenu() } });
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                <BlockGutter editor={editor} container={container} dir="rtl" handlersRef={keys} />
            </NextIntlClientProvider>,
        ),
    );
    return editor;
}

const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));
const menuItem = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.startsWith(label));

describe("BlockGutter", () => {
    it("shows «+» and the handle beside the hovered block only", () => {
        const editor = setup({ type: "doc", content: [paragraph("الف"), paragraph("ب")] } as PostDocument);
        expect(container.querySelector("[data-block-gutter]")).toBeNull();
        act(() => setHoveredBlock(editor.view, 5));
        const buttons = container.querySelectorAll("[data-block-gutter] button");
        expect([...buttons].map((button) => button.getAttribute("aria-label"))).toEqual([
            fa.RichTextEditor.gutter.add,
            fa.RichTextEditor.gutter.handle,
        ]);
    });

    it("«+» opens the slash menu in a new line after the hovered block", () => {
        const editor = setup({ type: "doc", content: [paragraph("الف"), paragraph("ب")] } as PostDocument);
        act(() => setHoveredBlock(editor.view, 0));
        act(() => container.querySelector<HTMLButtonElement>("[data-block-gutter] button")?.click());
        expect(postDocument(editor).content).toEqual([paragraph("الف"), paragraph("/"), paragraph("ب")]);
        expect(slashMenuKey.getState(editor.state)).toEqual({ active: true, from: 6, query: "" });
    });

    it("Mod+/ opens the block menu on the caret's block, whose items act on that block", async () => {
        const editor = setup({ type: "doc", content: [paragraph("الف"), paragraph("ب")] } as PostDocument);
        act(() => setHoveredBlock(editor.view, 5));
        editor.commands.setTextSelection(2);
        act(() => {
            pressKey(editor, "/", { ctrlKey: true });
        });
        await settle();
        expect(menuItem(fa.RichTextEditor.gutter.moveUp)?.getAttribute("aria-disabled")).toBe("true");
        act(() => menuItem(fa.RichTextEditor.gutter.duplicate)?.click());
        await settle();
        expect(postDocument(editor).content).toEqual([paragraph("الف"), paragraph("الف"), paragraph("ب")]);
    });
});
