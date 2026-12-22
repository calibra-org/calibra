import { test } from "@japa/runner";

import { code128Bars, code128Pattern, code128Values } from "#services/orders/documents/barcode";

test.group("Code 128 B", () => {
    test("every symbol is 11 modules wide and the stop 13", ({ assert }) => {
        for (let value = 0; value <= 105; value += 1) {
            const sum = [...code128Pattern(value)].reduce((total, width) => total + Number(width), 0);
            assert.equal(sum, 11, String(value));
        }
        assert.equal(
            [...code128Pattern(106)].reduce((total, width) => total + Number(width), 0),
            13,
        );
    });

    test("adds start B, the weighted mod-103 checksum and the stop", ({ assert }) => {
        assert.deepEqual(code128Values("PJJ123C"), [104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
    });

    test("lays the bars out left to right; a 4-digit order is 2 + 4 + 1 symbols of 11 and a stop", ({ assert }) => {
        const { bars, modules } = code128Bars("1240");
        assert.equal(modules, 11 * 6 + 13);
        assert.deepEqual(bars[0], [0, 2]);
    });

    test("refuses characters outside set B", ({ assert }) => {
        assert.throws(() => code128Values("۱۲۴۰"), RangeError);
    });
});
