import { afterEach, describe, expect, it } from "vitest";

import { postDocument } from "../presets/post";

import { destroyTestEditors, paragraph, testEditor } from "./test-editor";
import { fixPostTypography } from "./typography-fix";

afterEach(destroyTestEditors);

describe("fixPostTypography", () => {
    it("fixes every prose block in one undo step and keeps the marks", () => {
        const editor = testEditor({
            type: "doc",
            content: [
                {
                    type: "paragraph",
                    content: [
                        { type: "text", text: "او می رود " },
                        { type: "text", text: "كتاب ها", marks: [{ type: "bold" }] },
                    ],
                },
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "چرا ?" }] },
                { type: "codeBlock", content: [{ type: "text", text: "a ?  b" }] },
            ],
        } as never);

        const count = fixPostTypography(editor);

        expect(count).toBe(5);
        expect(postDocument(editor).content.slice(0, 3)).toEqual([
            {
                type: "paragraph",
                content: [
                    { type: "text", text: "او می‌رود " },
                    { type: "text", text: "کتاب‌ها", marks: [{ type: "bold" }] },
                ],
            },
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "چرا؟" }] },
            { type: "codeBlock", content: [{ type: "text", text: "a ?  b" }] },
        ]);

        editor.commands.undo();
        expect(editor.state.doc.textContent).toBe("او می رود كتاب هاچرا ?a ?  b");
    });

    it("changes nothing when the text is already right", () => {
        const editor = testEditor({ type: "doc", content: [paragraph("متن درست")] } as never);
        const before = editor.state.doc;

        expect(fixPostTypography(editor)).toBe(0);
        expect(editor.state.doc).toBe(before);
    });
});
