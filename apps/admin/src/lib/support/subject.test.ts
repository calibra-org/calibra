import { describe, expect, it } from "vitest";

import { deriveSubject } from "./subject";

/** The subject preview mirrors the API's `deriveSubject` (`docs/support.md` §2 step 13). */
describe("deriveSubject", () => {
    it("takes the first sentence, Persian or Latin", () => {
        expect(deriveSubject("پرداخت خطا می‌دهد؟ از صبح امروز.")).toBe("پرداخت خطا می‌دهد");
        expect(deriveSubject("Checkout fails. Since this morning.")).toBe("Checkout fails");
        expect(deriveSubject("first line\nsecond line")).toBe("first line");
    });

    it("drops bold and code marks", () => {
        expect(deriveSubject("**Refund** for `#12` fails")).toBe("Refund for #12 fails");
    });

    it("drops quote, list and fence markers like the API", () => {
        expect(deriveSubject("> پرداخت ناموفق است")).toBe("پرداخت ناموفق است");
        expect(deriveSubject("- درگاه قطع است\n- دوم")).toBe("درگاه قطع است");
        expect(deriveSubject("۱. ثبت سفارش خطا دارد")).toBe("ثبت سفارش خطا دارد");
    });

    it("cuts a long sentence at a word boundary with an ellipsis", () => {
        const subject = deriveSubject(`${"word ".repeat(40)}end`, 40);
        expect([...subject].length).toBeLessThanOrEqual(40);
        expect(subject.endsWith("word…")).toBe(true);
    });

    it("is empty for an empty description", () => {
        expect(deriveSubject("   ")).toBe("");
    });
});
