import { test } from "@japa/runner";

import { csvCell, toCsvLines, UTF8_BOM } from "#services/order_export/orders_csv";

test.group("orders CSV helpers", () => {
    test("leaves plain cells untouched and emits numbers as numbers", ({ assert }) => {
        assert.equal(csvCell("تهران"), "تهران");
        assert.equal(csvCell(1_500_000), "1500000");
        assert.equal(csvCell(-5), "-5");
        assert.equal(csvCell(null), "");
        assert.equal(csvCell("+989121234567"), "+989121234567");
    });

    test("quotes cells with commas, quotes or line breaks", ({ assert }) => {
        assert.equal(csvCell("a,b"), '"a,b"');
        assert.equal(csvCell('say "hi"'), '"say ""hi"""');
        assert.equal(csvCell("line1\nline2"), '"line1\nline2"');
    });

    test("neutralises formula-looking text (CSV injection)", ({ assert }) => {
        assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
        assert.equal(csvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
        assert.equal(csvCell("-1+1"), "'-1+1");
        assert.equal(csvCell("@cmd"), "'@cmd");
    });

    test("serialises header + rows with CRLF endings", ({ assert }) => {
        const out = toCsvLines(["a", "b"], [{ a: 1, b: "x,y" }]);
        assert.equal(out, 'a,b\r\n1,"x,y"\r\n');
        assert.equal(UTF8_BOM.charCodeAt(0), 0xfeff);
    });
});
