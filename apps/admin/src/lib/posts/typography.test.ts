import { describe, expect, it } from "vitest";

import { fixTypography, fixTypographyRuns } from "./typography";

const ZWNJ = "‌";

describe("fixTypography: paste level (low risk)", () => {
    it.each([
        ["Arabic yeh and kaf", "كتاب علي", "کتاب علی", 2],
        ["alef maksura", "موسى", "موسی", 1],
        ["Arabic-Indic digits, one run", "قیمت ١٢٣", "قیمت ۱۲۳", 1],
        ["ASCII digits after Persian", "قیمت 120 هزار", "قیمت ۱۲۰ هزار", 1],
        ["ASCII digits before Persian at the start", "20 درصد", "۲۰ درصد", 1],
    ])("%s", (_name, input, output, count) => {
        expect(fixTypography(input, "paste")).toEqual({ text: output, count });
    });

    it.each([
        ["after a Latin word", "گوشی iPhone 17 را"],
        ["touching Latin letters", "فایل MP3 و H2O"],
        ["with no letter at all", "2024"],
        ["in English text", "Order 12 shipped"],
    ])("keeps ASCII digits %s", (_name, input) => {
        expect(fixTypography(input, "paste")).toEqual({ text: input, count: 0 });
    });

    it("leaves the on-demand rules alone", () => {
        const input = 'می روم ,  "سلام" ?';
        expect(fixTypography(input, "paste").text).toBe(input);
    });
});

describe("fixTypography: full level", () => {
    it.each([
        ["می + verb", "او می رود", `او می${ZWNJ}رود`],
        ["نمی + verb", "نمی دانم", `نمی${ZWNJ}دانم`],
        ["no ZWNJ inside a word ending in می", "حامی ما", "حامی ما"],
        ["plural suffix", "کتاب ها و خانه های ما", `کتاب${ZWNJ}ها و خانه${ZWNJ}های ما`],
        ["comparative suffixes", "بزرگ تر و بزرگ ترین", `بزرگ${ZWNJ}تر و بزرگ${ZWNJ}ترین`],
        ["suffix only as a whole word", "کتاب هاشم", "کتاب هاشم"],
        ["comma between Persian words", "سیب,موز", "سیب،موز"],
        ["comma in a number stays", "۱,۰۰۰ تومان", "۱,۰۰۰ تومان"],
        ["semicolon and question mark", "بله; چرا?", "بله؛ چرا؟"],
        ["space before punctuation", "سلام ، خوبی ؟", "سلام، خوبی؟"],
        ["straight quotes around Persian", 'گفت "سلام" و رفت', "گفت «سلام» و رفت"],
        ["curly quotes around Persian", "گفت “سلام”", "گفت «سلام»"],
        ["quotes around English stay", 'گفت "hello" و رفت', 'گفت "hello" و رفت'],
        ["repeated spaces", "یک   دو  سه", "یک دو سه"],
        ["English punctuation stays", "Hello , world ?", "Hello , world ?"],
    ])("%s", (_name, input, output) => {
        expect(fixTypography(input, "full").text).toBe(output);
    });

    it("counts every fix once, a quote pair as one", () => {
        expect(fixTypography('علي "می رود"', "full").count).toBe(3);
    });
});

describe("fixTypographyRuns", () => {
    it("never rewrites a locked run but reads it as context", () => {
        const result = fixTypographyRuns([{ text: "قیمت " }, { text: "علي 12", locked: true }, { text: " 30 هزار" }], "paste");
        expect(result).toEqual({ texts: ["قیمت ", "علي 12", " ۳۰ هزار"], count: 1 });
    });

    it("pairs quotes across runs and keeps each run's own text", () => {
        const result = fixTypographyRuns([{ text: 'گفت "' }, { text: "سلام" }, { text: '" رفت' }], "full");
        expect(result.texts).toEqual(["گفت «", "سلام", "» رفت"]);
    });

    it("skips a fix that would touch a locked run", () => {
        const result = fixTypographyRuns([{ text: "گفت " }, { text: '"سلام"', locked: true }], "full");
        expect(result.count).toBe(0);
    });

    it("can empty a run (collapsed spaces across a bold boundary)", () => {
        const result = fixTypographyRuns([{ text: "یک " }, { text: " " }, { text: "دو" }], "full");
        expect(result.texts.join("")).toBe("یک دو");
        expect(result.texts[1]).toBe("");
    });
});
