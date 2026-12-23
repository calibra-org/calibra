import assert from "node:assert/strict";
import { test } from "node:test";

import { textFits, textHeight } from "./text-fit";

test("a description's height counts wrapped lines and the gaps between blocks", () => {
    assert.equal(textHeight(`<p>${"a".repeat(100)}</p>`, 50), 3.5);
    assert.equal(textHeight("<p>one</p>\n<p>two<br>three</p>", 50), 3 * 1.75 + 1.1);
});

test("pictures and tables are never guessed", () => {
    assert.equal(textHeight('<p>x</p><figure><img src="a"></figure>', 50), null);
    assert.deepEqual(textFits("<table><tr><td>x</td></tr></table>", 11), { phone: false, desktop: false, wide: false });
});

test("a text can fit on a desktop and not on a phone", () => {
    assert.deepEqual(textFits(`<p>${"a".repeat(560)}</p>`, 11), { phone: false, desktop: true, wide: true });
    assert.deepEqual(textFits("<p>short</p>", 7), { phone: true, desktop: true, wide: true });
});

test("plain text counts its own line breaks", () => {
    assert.equal(textHeight("one\ntwo", 50), 2 * 1.75);
});
