import type { PostDocument } from "@raayti/composer/post";
import { afterEach, describe, expect, it } from "vitest";

import { postDocument } from "../presets/post";

import { calloutToneOf } from "./input-rules";
import { destroyTestEditors, paragraph, testEditor, typeText } from "./test-editor";

afterEach(destroyTestEditors);

const doc = (...content: unknown[]) => ({ type: "doc", content }) as PostDocument;
const list = (text: string) => ({ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text || undefined)] }] });

describe("calloutToneOf", () => {
    it.each([
        [undefined, "info"],
        ["", "info"],
        ["tip", "tip"],
        ["WARNING", "warning"],
        ["هشدار", "warning"],
        ["خطر", "danger"],
        ["پیشنهاد", "tip"],
        ["foo", null],
    ])("%s → %s", (word, tone) => {
        expect(calloutToneOf(word)).toBe(tone);
    });
});

describe("post input rules", () => {
    it("`:::` + space wraps the paragraph in an info callout", () => {
        const editor = testEditor(doc(paragraph()));
        editor.commands.setTextSelection(1);
        typeText(editor, "::: نکته");
        expect(postDocument(editor).content[0]).toEqual({
            type: "callout",
            attrs: { tone: "info" },
            content: [paragraph("نکته")],
        });
    });

    it("`:::warning` and `:::هشدار` pick the tone", () => {
        const editor = testEditor(doc(paragraph(), paragraph()));
        editor.commands.setTextSelection(1);
        typeText(editor, ":::warning ");
        expect(postDocument(editor).content[0]).toMatchObject({ type: "callout", attrs: { tone: "warning" } });
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        typeText(editor, ":::خطر ");
        expect(postDocument(editor).content[1]).toMatchObject({ type: "callout", attrs: { tone: "danger" } });
    });

    it("leaves `:::` with an unknown word, or inside a list, as typed", () => {
        const editor = testEditor(doc(paragraph(), list("")));
        editor.commands.setTextSelection(1);
        typeText(editor, ":::foo ");
        expect(postDocument(editor).content[0]).toEqual(paragraph(":::foo "));
        editor.commands.setTextSelection(12);
        typeText(editor, "::: ");
        expect(postDocument(editor).content[1]).toEqual(list("::: "));
    });

    it("`[toc]` + space becomes the table of contents with a line after it for the caret", () => {
        const editor = testEditor(doc(paragraph()));
        editor.commands.setTextSelection(1);
        typeText(editor, "[toc] ادامه");
        expect(postDocument(editor).content).toEqual([{ type: "tocMarker" }, paragraph("ادامه")]);
    });

    it("refuses a second table of contents, one inside a list and `[toc]` after other text", () => {
        const editor = testEditor(doc({ type: "tocMarker" }, paragraph()));
        editor.commands.setTextSelection(2);
        typeText(editor, "[toc] ");
        expect(postDocument(editor).content).toEqual([{ type: "tocMarker" }, paragraph("[toc] ")]);

        const other = testEditor(doc(list(""), paragraph("متن ")));
        other.commands.setTextSelection(3);
        typeText(other, "[toc] ");
        expect(postDocument(other).content[0]).toEqual(list("[toc] "));
        other.commands.setTextSelection(other.state.doc.content.size - 1);
        typeText(other, "[toc] ");
        expect(postDocument(other).content[1]).toEqual(paragraph("متن [toc] "));
    });

    it("keeps StarterKit's shortcuts: ``` makes a code block, --- a rule, ## a heading", () => {
        const editor = testEditor(doc(paragraph()));
        editor.commands.setTextSelection(1);
        typeText(editor, "## تیتر");
        expect(postDocument(editor).content[0]).toMatchObject({ type: "heading", attrs: { level: 2 } });

        const code = testEditor(doc(paragraph()));
        code.commands.setTextSelection(1);
        typeText(code, "```css ");
        expect(postDocument(code).content[0]).toMatchObject({ type: "codeBlock", attrs: { language: "css" } });

        const rule = testEditor(doc(paragraph()));
        rule.commands.setTextSelection(1);
        typeText(rule, "---");
        expect(postDocument(rule).content[0]).toEqual({ type: "horizontalRule" });
    });
});
