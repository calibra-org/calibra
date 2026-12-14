import { describe, expect, it } from "vitest";

import { cleanPastedHtml, clipboardHtmlHasText, plainTextToHtml } from "./paste";

describe("cleanPastedHtml", () => {
    it("passes the editor's own copy through untouched", () => {
        const own = '<figure data-size="small" data-align="end" data-pm-slice="0 0 []"><img src="/a.webp" alt="x"></figure>';
        expect(cleanPastedHtml(own)).toBe(own);
    });

    it("cleans a Google Docs paste: the bold-normal wrapper goes, styled spans become marks", () => {
        const html =
            '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="rtl" style="line-height:1.38;text-align:right;margin-top:0pt"><span style="font-size:11pt;font-family:Vazir;color:#000000;font-weight:700">پررنگ</span><span style="font-size:11pt;font-style:italic"> مورب</span><span style="text-decoration:underline"> زیرخط</span></p><br><h1 dir="rtl"><span style="font-size:20pt">عنوان</span></h1></b>';
        expect(cleanPastedHtml(html)).toBe("<p><strong>پررنگ</strong><em> مورب</em><u> زیرخط</u></p><h2>عنوان</h2>");
    });

    it("turns Word's fake list paragraphs into real lists and drops its spacers", () => {
        const html = [
            "<!--[if gte mso 9]><xml><o:OfficeDocumentSettings/></xml><![endif]-->",
            "<style>p.MsoNormal{margin:0}</style>",
            '<p class="MsoNormal">مقدمه<o:p></o:p></p>',
            '<p class="MsoNormal"><o:p>&nbsp;</o:p></p>',
            '<p class="MsoListParagraphCxSpFirst" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;&nbsp;</span></span>یک</p>',
            '<p class="MsoListParagraphCxSpLast" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">·<span>&nbsp;</span></span>دو</p>',
            '<p class="MsoListParagraph" style="mso-list:l1 level1 lfo2"><span style="mso-list:Ignore">1.<span>&nbsp;</span></span>اول</p>',
        ].join("");
        expect(cleanPastedHtml(html)).toBe("<p>مقدمه</p><ul><li>یک</li><li>دو</li></ul><ol><li>اول</li></ol>");
    });

    it("drops images (data: and remote), keeps tables and spans, and only safe links", () => {
        const html =
            '<p>a<img src="data:image/png;base64,AAAA"><img src="https://other.test/x.jpg"></p><table class="t" style="width:100%"><colgroup><col width="20"></colgroup><tr><td colspan="2" style="color:red">c</td></tr></table><p><a href="javascript:x()">bad</a> <a href="https://ok.test/p" class="l" target="_blank">ok</a></p>';
        expect(cleanPastedHtml(html)).toBe(
            '<p>a</p><table><tbody><tr><td colspan="2">c</td></tr></tbody></table><p>bad <a href="https://ok.test/p">ok</a></p>',
        );
    });

    it("keeps a centred paragraph centred and drops left / right / justify", () => {
        expect(
            cleanPastedHtml(
                '<p style="text-align:center">c</p><p style="text-align:justify">j</p><div style="text-align:right">r</div>',
            ),
        ).toBe('<p style="text-align: center">c</p><p>j</p><p>r</p>');
    });

    it("demotes deep headings to the editor's levels and unwraps unknown tags", () => {
        expect(cleanPastedHtml("<h5>a</h5><h6>b</h6><section><font color=red>c</font></section>")).toBe("<h4>a</h4><h4>b</h4>c");
    });
});

describe("plainTextToHtml", () => {
    it("makes one escaped paragraph per line", () => {
        expect(plainTextToHtml("یک <b>\r\n\r\nدو & سه\n")).toBe("<p>یک &lt;b&gt;</p><p>دو &amp; سه</p>");
    });
});

describe("clipboardHtmlHasText", () => {
    it.each([
        [
            "Word's text (its picture of it rides along as a file)",
            '<html><body><!--StartFragment--><p class="MsoNormal">متن</p></body></html>',
            true,
        ],
        ["a copied image alone", '<meta charset="utf-8"><img src="https://a.test/1.png">', false],
        ["only spacing and a style block", "<style>p{color:red}</style><p>&nbsp;</p>", false],
        ["no HTML at all", "", false],
    ])("%s", (_name, html, expected) => {
        expect(clipboardHtmlHasText(html)).toBe(expected);
    });
});
