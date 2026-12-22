/**
 * Persian words written the way people spell them in Latin letters. Persian leaves out most short
 * vowels, so letters alone turn «جنس» into "jns"; this covers the words shops name attributes with.
 * Loanwords keep their English spelling. Keys are written with plain letters (see {@link plainLetters}).
 */
const WORDS: Readonly<Record<string, string>> = {
    ابعاد: "abaad",
    ارتفاع: "ertefa",
    استایل: "style",
    اندازه: "andaze",
    باتری: "battery",
    برند: "brand",
    بسته: "baste",
    بندی: "bandi",
    پارچه: "parche",
    پردازنده: "pardazande",
    پک: "pack",
    پوست: "pust",
    تعداد: "tedad",
    توان: "tavan",
    جنس: "jens",
    جنسیت: "jensiat",
    حافظه: "hafeze",
    حجم: "hajm",
    داخلی: "dakheli",
    دسته: "daste",
    دور: "dor",
    رایحه: "rayehe",
    رم: "ram",
    رنگ: "rang",
    زمان: "zaman",
    سایز: "size",
    سری: "seri",
    سن: "sen",
    شکل: "shekl",
    صفحه: "safhe",
    ضخامت: "zekhamat",
    ضمانت: "zemanat",
    طرح: "tarh",
    طعم: "tam",
    طول: "tool",
    ظرفیت: "zarfiat",
    عرض: "arz",
    عطر: "atr",
    عمق: "omq",
    فرم: "form",
    فصل: "fasl",
    قد: "qad",
    قدرت: "qodrat",
    قطر: "qotr",
    کاربرد: "karbord",
    کشور: "keshvar",
    کفش: "kafsh",
    کیفیت: "keyfiat",
    گارانتی: "warranty",
    گروه: "goruh",
    لباس: "lebas",
    ماده: "made",
    مدت: "modat",
    مدل: "model",
    مصرف: "masraf",
    مو: "moo",
    مواد: "mavad",
    نوع: "noe",
    واحد: "vahed",
    ورق: "varaq",
    وزن: "vazn",
    ویژگی: "vizhegi",
    یقه: "yaghe",
};

/** Letters that sound the same wherever they stand. */
const CONSONANTS: Readonly<Record<string, string>> = {
    ب: "b",
    پ: "p",
    ت: "t",
    ث: "s",
    ج: "j",
    چ: "ch",
    ح: "h",
    خ: "kh",
    د: "d",
    ذ: "z",
    ر: "r",
    ز: "z",
    ژ: "zh",
    س: "s",
    ش: "sh",
    ص: "s",
    ض: "z",
    ط: "t",
    ظ: "z",
    غ: "gh",
    ف: "f",
    ق: "q",
    ک: "k",
    گ: "g",
    ل: "l",
    م: "m",
    ن: "n",
    ه: "h",
};

/** The three letters that write a vowel when they stand inside a word. */
const VOWEL_LETTERS = new Set(["ا", "و", "ی"]);

const PERSIAN_WORD = /[ء-ي٠-٩ٱ-ۓ۰-۹]+/gu;

/** One spelling per letter: Arabic ye and kaf, hamza seats and maddah fold to plain letters; short vowel marks go. */
function plainLetters(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[\u064B-\u065F\u0670\u0640\u0621]/g, "")
        .replace(/[يىۀ]/g, (letter) => (letter === "ۀ" ? "ه" : "ی"))
        .replace(/ك/g, "ک")
        .replace(/[ةەہ]/g, "ه")
        .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

function spellLetter(letters: readonly string[], index: number): string {
    const letter = letters[index] as string;
    const previous = letters[index - 1];
    const next = letters[index + 1];
    const afterVowel = previous !== undefined && VOWEL_LETTERS.has(previous);
    const beforeVowel = next !== undefined && VOWEL_LETTERS.has(next);

    /** Two consonants never open a Persian word: the unwritten vowel between them is most often "a" («وزن» → vazn). */
    const opens = index === 0 && next !== undefined && next in CONSONANTS && !(next === "ه" && letters.length === 2);

    if (letter === "ا") return index === 0 && (next === "ی" || next === "و") ? "" : "a";
    if (letter === "ع") return afterVowel || beforeVowel ? "" : "a";
    if (letter === "و") {
        if (index === 1 && previous === "ا") return "u";
        if (opens) return "va";
        return index === 0 || afterVowel || beforeVowel ? "v" : "u";
    }
    if (letter === "ی") {
        if (index === 1 && previous === "ا") return "i";
        if (opens) return "ya";
        return index === 0 || afterVowel ? "y" : "i";
    }
    if (letter === "ه" && index > 0 && next === undefined && !afterVowel) return "e";

    const consonant = CONSONANTS[letter] ?? "";
    return opens ? `${consonant}a` : consonant;
}

function spellWord(word: string): string {
    const known = Object.hasOwn(WORDS, word) ? WORDS[word] : undefined;
    if (known !== undefined) return known;
    const letters = [...word];
    return letters.map((letter, index) => (/[0-9]/.test(letter) ? letter : spellLetter(letters, index))).join("");
}

/**
 * Rewrites the Persian words of a text in Latin letters («جنس پارچه» → "jens parche") and leaves
 * everything else as it is. Good enough to read and recognise, not a pronunciation: it exists for
 * identifiers that only take Latin letters, which the operator can always edit.
 */
export function persianToLatin(value: string): string {
    const plain = plainLetters(value).replace(/\u200C/g, " ");
    return plain.replace(PERSIAN_WORD, (word) => spellWord(word));
}
