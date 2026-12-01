import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cleanPastedHtml, cleanPastedText } from "./paste";

describe("paste cleanup", () => {
    it("drops scripts, styles, media and embeds with their content", () => {
        const html = cleanPastedHtml(
            '<style>p{color:red}</style><p>a</p><script>alert(1)</script><img src="x" onerror="alert(1)"><iframe src="https://evil"></iframe><svg><script>x</script></svg><video><source src=v></video><p>b</p>',
        );
        assert.equal(html, "<p>a</p><p>b</p>");
    });

    it("drops event handlers and script URLs, keeps ordinary links", () => {
        const html = cleanPastedHtml(
            '<p onclick="steal()">x <a href="javascript:alert(1)">bad</a> <a href=\'https://shop.example/a\' onmouseover=go>good</a></p>',
        );
        assert.ok(!/onclick|onmouseover|javascript:/i.test(html));
        assert.ok(html.includes("href='https://shop.example/a'"));
    });

    it("drops an unclosed script to the end of the clipboard", () => {
        assert.equal(cleanPastedHtml("<p>ok</p><script>while(1){}"), "<p>ok</p>");
    });

    it("removes Word's comments, conditionals and namespaced tags but keeps their text", () => {
        const word = [
            "<!--[if gte mso 9]><xml><w:WordDocument></w:WordDocument></xml><![endif]-->",
            "<p class=MsoNormal><span lang=FA dir=RTL>متن<o:p>&nbsp;</o:p></span></p>",
            "<v:shape><v:imagedata src='a.png'/></v:shape>",
        ].join("");
        assert.equal(cleanPastedHtml(word), "<p class=MsoNormal><span lang=FA dir=RTL>متن</span></p>");
    });

    it("turns Word's typed bullets into real lists (bulleted and numbered)", () => {
        const item = (bullet: string, text: string) =>
            `<p class=MsoListParagraphCxSpMiddle style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${bullet}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>${text}<o:p></o:p></p>`;
        const html = cleanPastedHtml(
            `<p>intro</p>\n${item("·", "one")}\n${item("·", "two")}<p>between</p>${item("1.", "first")}${item("2.", "second")}`,
        );
        assert.equal(
            html.replace(/<span[^>]*>|<\/span>/g, ""),
            "<p>intro</p>\n<ul><li><p>one</p></li><li><p>two</p></li></ul><p>between</p><ol><li><p>first</p></li><li><p>second</p></li></ol>",
        );
    });

    it("makes line breaks spaces (a paragraph is one line)", () => {
        assert.equal(cleanPastedHtml("<p>a<br>b<br/>c</p>"), "<p>a b c</p>");
    });

    it("keeps Persian text, the ZWNJ and direction marks; strips overrides and controls", () => {
        const persian = "می\u200Cخواهم\u200F کتاب\u200Cها";
        assert.equal(cleanPastedHtml(`<p>${persian}</p>`), `<p>${persian}</p>`);
        assert.equal(cleanPastedText(`a\u202Eb\u2066c\u0007d\u200Ce`), "ab" + "cd\u200Ce");
        assert.equal(cleanPastedText("a\u2028b"), "a\nb");
    });
});
