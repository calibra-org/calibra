/** Hebrew, Arabic, Syriac, Thaana and the Arabic presentation forms: the right-to-left scripts. */
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR = /[A-Za-z\u00C0-\u024F]/;

/**
 * The direction of a text's first strong character (`ltr` when it has none, like `2024-11`): a
 * slug or a product name shown in its own run reads, aligns and truncates from its own start.
 */
export function textDirection(text: string): "rtl" | "ltr" {
    for (const char of text) {
        if (RTL_CHAR.test(char)) return "rtl";
        if (LTR_CHAR.test(char)) return "ltr";
    }
    return "ltr";
}
