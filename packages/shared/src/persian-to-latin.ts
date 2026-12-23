/**
 * Persian words written the way people spell them in Latin letters. Persian leaves out most short
 * vowels, so letters alone turn «جنس» into "jns"; this covers the words shops name attributes with
 * and the words shops are named with (trades, goods, common first names and shop-name favourites).
 * Loanwords keep their English spelling. Keys are written with plain letters (see {@link plainLetters}).
 */
const WORDS: Readonly<Record<string, string>> = {
    ابریشم: "abrisham",
    ابزار: "abzar",
    ابعاد: "abaad",
    ابی: "abi",
    اجیل: "ajil",
    احمد: "ahmad",
    ادویه: "advie",
    ارایشی: "arayeshi",
    ارتفاع: "ertefa",
    ارزو: "arezoo",
    اسباب: "asbab",
    استایل: "style",
    استور: "store",
    اسمان: "aseman",
    اشپزخانه: "ashpazkhane",
    اصفهان: "esfahan",
    افتاب: "aftab",
    الماس: "almas",
    امید: "omid",
    انار: "anar",
    اندازه: "andaze",
    انلاین: "online",
    ایرانی: "irani",
    بابا: "baba",
    باتری: "battery",
    باران: "baran",
    بازار: "bazar",
    بازارچه: "bazarche",
    بازی: "bazi",
    باغ: "bagh",
    باغچه: "baghche",
    بافت: "baft",
    بافتنی: "baftani",
    بچگانه: "bachegane",
    برادران: "baradaran",
    برتر: "bartar",
    برنج: "berenj",
    برند: "brand",
    بسته: "baste",
    بندی: "bandi",
    بوتیک: "boutique",
    بهار: "bahar",
    بهاران: "baharan",
    بهاره: "bahare",
    بهداشتی: "behdashti",
    پارچه: "parche",
    پاییز: "paeez",
    پدر: "pedar",
    پرتقال: "porteghal",
    پردازنده: "pardazande",
    پرده: "parde",
    پروانه: "parvane",
    پسته: "peste",
    پک: "pack",
    پلاس: "plus",
    پوست: "pust",
    پوشاک: "poushak",
    تبریز: "tabriz",
    ترمه: "terme",
    ترنج: "toranj",
    تعداد: "tedad",
    تک: "tak",
    توان: "tavan",
    تهران: "tehran",
    جان: "jan",
    جدید: "jadid",
    جنس: "jens",
    جنسیت: "jensiat",
    جواهر: "javaher",
    جواهری: "javaheri",
    چای: "chay",
    چرم: "charm",
    چرمی: "charmi",
    چوب: "choob",
    چوبی: "choobi",
    حافظه: "hafeze",
    حجم: "hajm",
    حریر: "harir",
    حسن: "hassan",
    حسین: "hossein",
    خانه: "khane",
    خرما: "khorma",
    خشکبار: "khoshkbar",
    خوب: "khoob",
    خورشید: "khorshid",
    خوش: "khosh",
    داخلی: "dakheli",
    دختر: "dokhtar",
    دخترونه: "dokhtaroone",
    دریا: "darya",
    دست: "dast",
    دستباف: "dastbaf",
    دسته: "daste",
    دستی: "dasti",
    دفتر: "daftar",
    دکور: "decor",
    دل: "del",
    دور: "dor",
    دیجیتال: "digital",
    رایحه: "rayehe",
    رز: "rose",
    رضا: "reza",
    رم: "ram",
    رنگ: "rang",
    رود: "rood",
    روسری: "roosari",
    رویا: "roya",
    زرد: "zard",
    زعفران: "saffron",
    زمان: "zaman",
    زمستان: "zemestan",
    زنانه: "zanane",
    زهرا: "zahra",
    زیبا: "ziba",
    زیبایی: "zibayi",
    زیتون: "zeytoon",
    زیورالات: "zivaralat",
    سارا: "sara",
    ساعت: "saat",
    سایز: "size",
    سبز: "sabz",
    سپید: "sepid",
    سپیده: "sepide",
    ستاره: "setare",
    سرا: "sara",
    سرامیک: "ceramic",
    سرخ: "sorkh",
    سری: "seri",
    سعید: "saeed",
    سفال: "sofal",
    سفالی: "sofali",
    سفر: "safar",
    سفید: "sefid",
    سن: "sen",
    سیاه: "siah",
    سیب: "sib",
    شاپ: "shop",
    شال: "shal",
    شقایق: "shaghayegh",
    شکل: "shekl",
    شکلات: "chocolate",
    شما: "shoma",
    شمع: "sham",
    شیراز: "shiraz",
    شیرینی: "shirini",
    شیک: "shik",
    صابون: "saboon",
    صفحه: "safhe",
    صورتی: "soorati",
    ضخامت: "zekhamat",
    ضمانت: "zemanat",
    طبیعت: "tabiat",
    طرح: "tarh",
    طرحی: "tarhi",
    طعم: "tam",
    طلا: "tala",
    طلای: "talaye",
    طول: "tool",
    ظرفیت: "zarfiat",
    ظروف: "zorouf",
    عرض: "arz",
    عروسک: "aroosak",
    عسل: "asal",
    عشق: "eshgh",
    عطر: "atr",
    علی: "ali",
    عمق: "omq",
    عینک: "eynak",
    فاطمه: "fateme",
    فرش: "farsh",
    فرم: "form",
    فروش: "foroush",
    فروشگاه: "foroushgah",
    فروشی: "foroushi",
    فصل: "fasl",
    فیروزه: "firouze",
    قد: "qad",
    قدرت: "qodrat",
    قدیمی: "ghadimi",
    قرمز: "ghermez",
    قطر: "qotr",
    قلم: "ghalam",
    قهوه: "ghahve",
    کادو: "kado",
    کاربرد: "karbord",
    کافه: "cafe",
    کالا: "kala",
    کامپیوتر: "computer",
    کتاب: "ketab",
    کتابفروشی: "ketabforoushi",
    کشور: "keshvar",
    کفش: "kafsh",
    کودک: "koodak",
    کوه: "kooh",
    کیف: "kif",
    کیفیت: "keyfiat",
    کیک: "cake",
    گارانتی: "warranty",
    گالری: "gallery",
    گردو: "gerdoo",
    گروه: "goruh",
    گل: "gol",
    گلدان: "goldan",
    گلستان: "golestan",
    گلی: "goli",
    گلیم: "gelim",
    گوشی: "gushi",
    گیاه: "giah",
    لاله: "laleh",
    لباس: "lebas",
    لپتاپ: "laptop",
    لند: "land",
    لوازم: "lavazem",
    لیمو: "limoo",
    ما: "ma",
    مادر: "madar",
    ماده: "made",
    مارکت: "market",
    مامان: "maman",
    مانتو: "manto",
    ماه: "mah",
    مبل: "mobl",
    محسن: "mohsen",
    محمد: "mohammad",
    مخمل: "makhmal",
    مد: "mod",
    مدت: "modat",
    مدرن: "modern",
    مدل: "model",
    مردانه: "mardane",
    مروارید: "morvarid",
    مریم: "maryam",
    مزون: "mezon",
    مس: "mes",
    مسی: "mesi",
    مشکی: "meshki",
    مشهد: "mashhad",
    مصرف: "masraf",
    مغازه: "maghaze",
    من: "man",
    مو: "moo",
    مواد: "mavad",
    موبایل: "mobile",
    مهتاب: "mahtab",
    مهدی: "mehdi",
    مهر: "mehr",
    میوه: "mive",
    نارنج: "narenj",
    نان: "nan",
    نرگس: "narges",
    نسترن: "nastaran",
    نفس: "nafas",
    نقره: "noghre",
    نگین: "negin",
    نو: "no",
    نوروز: "nowruz",
    نوزاد: "nozad",
    نوع: "noe",
    نیلوفر: "niloofar",
    و: "va",
    واحد: "vahed",
    ورزشی: "varzeshi",
    ورق: "varaq",
    وزن: "vazn",
    ویژگی: "vizhegi",
    هدیه: "hedie",
    هنر: "honar",
    هنری: "honari",
    یاس: "yas",
    یاقوت: "yaghoot",
    یزد: "yazd",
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

    /** «آوا», «آواز»: a "v" between two long vowels (the maddah is folded away before this point). */
    const openAva = letters[0] === "ا" && letters[1] === "و" && letters[2] === "ا";
    if (openAva && index < 2) return index === 0 ? "a" : "v";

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
