import { test } from "@japa/runner";

import { pickerTokens, typoPatterns } from "#services/catalog/product_picker";

/** Does `pattern` (a SQL LIKE with `%` / `_` and backslash escapes) match `text`? */
function like(pattern: string, text: string): boolean {
    let source = "";
    for (let i = 0; i < pattern.length; i += 1) {
        const char = pattern[i]!;
        if (char === "\\") {
            source += pattern[i + 1]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            i += 1;
        } else if (char === "%") source += ".*";
        else if (char === "_") source += ".";
        else source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    return new RegExp(`^${source}$`, "su").test(text);
}

test.group("Product picker: query words", () => {
    test("folds Persian spelling, digits and ZWNJ into unique words", ({ assert }) => {
        assert.deepEqual(pickerTokens("  پلي استيشن ۵  پلی "), ["پلی", "استیشن", "5"]);
        assert.deepEqual(pickerTokens("پلی‌استیشن"), ["پلیاستیشن"]);
        assert.deepEqual(pickerTokens("Galaxy  S24"), ["galaxy", "s24"]);
        assert.deepEqual(pickerTokens("   "), []);
        assert.lengthOf(pickerTokens("a b c d e f g h"), 6);
    });
});

test.group("Product picker: one-typo patterns", () => {
    test("cover a missing, extra, wrong or swapped letter", ({ assert }) => {
        const patterns = typoPatterns("samsng");
        assert.isTrue(
            patterns.some((pattern) => like(pattern, "galaxy samsung phone")),
            "missing letter",
        );
        assert.isTrue(typoPatterns("samssung").some((pattern) => like(pattern, "samsung")));
        assert.isTrue(typoPatterns("samsunk").some((pattern) => like(pattern, "samsung")));
        assert.isTrue(typoPatterns("smasung").some((pattern) => like(pattern, "samsung")));
        assert.isFalse(typoPatterns("apple").some((pattern) => like(pattern, "samsung")));
    });

    test("leave out short and very long words and the word itself", ({ assert }) => {
        assert.deepEqual(typoPatterns("abc"), []);
        assert.deepEqual(typoPatterns("a".repeat(25)), []);
        assert.notInclude(typoPatterns("phone"), "%phone%");
        assert.isTrue(typoPatterns("phone").every((pattern) => pattern.startsWith("%") && pattern.endsWith("%")));
    });

    test("escape LIKE characters the merchant typed", ({ assert }) => {
        const patterns = typoPatterns("50%_off");
        assert.isTrue(patterns.length > 0);
        assert.isTrue(patterns.some((pattern) => pattern.includes("\\%")));
        assert.isFalse(patterns.some((pattern) => like(pattern, "5000 rial")));
    });
});
