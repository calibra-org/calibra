/**
 * LOCAL-DEV ONLY. How each bulk demo leaf category (`bk-*`, see
 * `database/seed_modules/dev/bulk_catalog_taxonomy.ts`) is looked up on Digikala by
 * `node ace dev:demo-catalog-images`. This file is the only Digikala-specific data the repo holds —
 * search terms, never scraped products or image bytes (those live in the local cache outside the
 * repo).
 *
 * - `query` — the Persian search text sent to Digikala's public search. `{model}` is replaced by the
 *   demo product's model (for leaves whose model *is* the product type, e.g. stationery).
 * - `prefixes` — a candidate's normalised Persian title must start with one of these whole words
 *   (Digikala titles lead with the product type: "هدفون بلوتوثی …"). Empty → the first word of the
 *   demo product's model is used.
 * - `mustContain` / `exclude` — extra word gates (e.g. a men's fragrance must say "مردانه"; a
 *   shampoo must not be a car-body shampoo).
 * - `modelAliases` — for `{model}` leaves, the wording Digikala uses for a demo model
 *   ("ضبط خودرو" is listed as "پخش کننده خودرو").
 */
export interface CategorySearchTerms {
    query: string;
    prefixes: string[];
    mustContain?: string[];
    exclude?: string[];
    modelAliases?: Record<string, string>;
}

export const DEMO_CATEGORY_TERMS: Record<string, CategorySearchTerms> = {
    "bk-smartphones": { query: "گوشی موبایل", prefixes: ["گوشی موبایل"] },
    "bk-tablets": { query: "تبلت", prefixes: ["تبلت"] },
    "bk-phone-cases": { query: "کاور گوشی", prefixes: ["کاور", "قاب"] },
    "bk-chargers": { query: "شارژر دیواری", prefixes: ["شارژر دیواری", "شارژر", "کابل تبدیل"] },
    "bk-power-banks": { query: "پاوربانک", prefixes: ["پاوربانک", "شارژر همراه"] },
    "bk-laptops": { query: "لپ تاپ", prefixes: ["لپ تاپ"] },
    "bk-monitors": { query: "مانیتور", prefixes: ["مانیتور"] },
    "bk-keyboards": { query: "کیبورد", prefixes: ["کیبورد"] },
    "bk-mice": { query: "ماوس", prefixes: ["ماوس"] },
    "bk-tvs": { query: "تلویزیون", prefixes: ["تلویزیون"] },
    "bk-headphones": { query: "هدفون", prefixes: ["هدفون", "هدست"] },
    "bk-bluetooth-speakers": { query: "اسپیکر بلوتوثی", prefixes: ["اسپیکر"] },
    "bk-digital-cameras": { query: "دوربین دیجیتال", prefixes: ["دوربین دیجیتال", "دوربین عکاسی"] },
    "bk-action-cameras": { query: "دوربین ورزشی", prefixes: ["دوربین فیلم برداری ورزشی", "دوربین ورزشی"] },
    "bk-consoles": { query: "کنسول بازی", prefixes: ["کنسول بازی"] },
    "bk-controllers": { query: "دسته بازی", prefixes: ["دسته بازی"] },
    "bk-mens-tshirts": { query: "تی شرت مردانه", prefixes: ["تی شرت", "تیشرت"], mustContain: ["مردانه"] },
    "bk-mens-jeans": { query: "شلوار جین مردانه", prefixes: ["شلوار جین"], exclude: ["زنانه"] },
    "bk-mens-dress-shoes": { query: "کفش رسمی مردانه", prefixes: ["کفش مردانه", "کفش رسمی", "کفش"], mustContain: ["مردانه"] },
    "bk-mens-coats": { query: "کاپشن مردانه", prefixes: ["کاپشن", "پافر", "بارانی", "کت"], mustContain: ["مردانه"] },
    "bk-manteau": { query: "مانتو زنانه", prefixes: ["مانتو"] },
    "bk-womens-bags": { query: "کیف دستی زنانه", prefixes: ["کیف دستی", "کیف دوشی", "کیف رودوشی", "کیف زنانه"] },
    "bk-womens-shoes": { query: "کفش زنانه", prefixes: ["کفش"], mustContain: ["زنانه"] },
    "bk-scarves": { query: "روسری", prefixes: ["روسری", "شال"] },
    "bk-boys-clothing": { query: "ست لباس پسرانه", prefixes: ["ست", "تی شرت", "لباس", "شلوار"], mustContain: ["پسرانه"] },
    "bk-girls-clothing": { query: "ست لباس دخترانه", prefixes: ["ست", "پیراهن", "لباس", "سارافون"], mustContain: ["دخترانه"] },
    "bk-refrigerators": { query: "یخچال فریزر", prefixes: ["یخچال"] },
    "bk-washing-machines": { query: "ماشین لباسشویی", prefixes: ["ماشین لباسشویی"] },
    "bk-vacuums": { query: "جاروبرقی", prefixes: ["جاروبرقی", "جارو برقی"] },
    "bk-blenders": { query: "مخلوط کن", prefixes: ["مخلوط کن", "غذاساز"] },
    "bk-coffee-makers": { query: "قهوه ساز", prefixes: ["قهوه ساز", "اسپرسوساز", "اسپرسو ساز"] },
    "bk-pots-pans": { query: "سرویس پخت و پز", prefixes: ["سرویس پخت و پز", "سرویس قابلمه", "ست قابلمه"] },
    "bk-sofas": { query: "مبل راحتی", prefixes: ["مبل", "کاناپه"] },
    "bk-dining-tables": { query: "میز ناهارخوری", prefixes: ["میز و صندلی ناهارخوری", "میز ناهارخوری"] },
    "bk-moisturizers": { query: "کرم مرطوب کننده", prefixes: ["کرم مرطوب کننده", "کرم آبرسان", "ژل آبرسان"] },
    "bk-sunscreen": { query: "کرم ضد آفتاب", prefixes: ["کرم ضد آفتاب", "کرم ضدآفتاب", "فلوئید ضد آفتاب", "ضد آفتاب"] },
    "bk-lipstick": { query: "رژ لب", prefixes: ["رژ لب"] },
    "bk-mascara": { query: "ریمل", prefixes: ["ریمل"] },
    "bk-shampoo": { query: "شامپو مو", prefixes: ["شامپو"], exclude: ["خودرو", "بدنه", "فرش"] },
    "bk-mens-fragrance": {
        query: "ادو پرفیوم مردانه",
        prefixes: ["ادو پرفیوم", "ادو تویلت", "عطر", "ادکلن"],
        mustContain: ["مردانه"],
    },
    "bk-womens-fragrance": {
        query: "ادو پرفیوم زنانه",
        prefixes: ["ادو پرفیوم", "ادو تویلت", "عطر", "ادکلن"],
        mustContain: ["زنانه"],
    },
    "bk-novels": { query: "رمان", prefixes: ["کتاب"] },
    "bk-childrens-books": { query: "کتاب داستان کودک", prefixes: ["کتاب"] },
    "bk-stationery": { query: "{model}", prefixes: [] },
    "bk-yoga-mats": { query: "مت یوگا", prefixes: ["مت یوگا", "زیرانداز یوگا", "تشک یوگا", "مت ورزشی"] },
    "bk-dumbbells": { query: "دمبل", prefixes: ["دمبل"] },
    "bk-tents": { query: "چادر مسافرتی", prefixes: ["چادر"], exclude: ["نماز"] },
    "bk-hiking-backpacks": { query: "کوله پشتی کوهنوردی", prefixes: ["کوله پشتی"] },
    "bk-cycling": { query: "دوچرخه", prefixes: ["دوچرخه"], exclude: ["ثابت", "اسپینینگ"] },
    "bk-action-figures": { query: "اکشن فیگور", prefixes: ["اکشن فیگور", "فیگور"] },
    "bk-board-games": { query: "بازی فکری", prefixes: ["بازی فکری"] },
    "bk-diapers": { query: "پوشک بچه", prefixes: ["پوشک"] },
    "bk-strollers": { query: "کالسکه", prefixes: ["کالسکه", "ست کالسکه"] },
    "bk-engine-oil": { query: "روغن موتور خودرو", prefixes: ["روغن موتور"] },
    "bk-tires": { query: "لاستیک خودرو", prefixes: ["لاستیک خودرو", "لاستیک", "تایر"] },
    "bk-car-accessories": {
        query: "{model}",
        prefixes: [],
        mustContain: ["خودرو"],
        modelAliases: {
            "ضبط خودرو": "پخش کننده خودرو",
            "دوربین داشبورد": "دوربین خودرو",
            هواکش: "هواکش خودرو",
            "روکش صندلی": "روکش صندلی خودرو",
            "کابل باطری": "کابل باتری خودرو",
        },
    },
};

/**
 * Persian spellings Digikala uses for the demo taxonomy's Latin brands. Its titles and its search
 * hits' brand field are Persian ("هدفون بلوتوثی بوز …"), so the matcher searches and compares with
 * these. A brand missing here is still searched by its Latin name; it just scores no brand bonus
 * unless the Latin name appears in the title.
 */
export const DEMO_BRAND_ALIASES: Record<string, string> = {
    ASUS: "ایسوس",
    Acer: "ایسر",
    Adidas: "آدیداس",
    Anker: "انکر",
    Apple: "اپل",
    Baseus: "باسئوس",
    Belkin: "بلکین",
    BenQ: "بنکیو",
    Bioderma: "بایودرما",
    Bosch: "بوش",
    Bose: "بوز",
    Bridgestone: "بریجستون",
    "Calvin Klein": "کلوین کلاین",
    Canon: "کانن",
    Castrol: "کاسترول",
    Cerave: "سراوی",
    Chicco: "چیکو",
    Coleman: "کلمن",
    Columbia: "کلمبیا",
    Corsair: "کورسیر",
    DJI: "دی جی آی",
    DeLonghi: "دلونگی",
    Dell: "دل",
    Dior: "دیور",
    Disney: "دیزنی",
    Dove: "داو",
    Dyson: "دایسون",
    Essence: "اسنس",
    Eucerin: "اوسرین",
    "Faber-Castell": "فابر کاستل",
    Fujifilm: "فوجی فیلم",
    Giant: "جاینت",
    GoPro: "گوپرو",
    HP: "اچ پی",
    Hankook: "هانکوک",
    Hisense: "هایسنس",
    Honor: "آنر",
    Huawei: "هوآوی",
    Huggies: "هاگیز",
    HyperX: "هایپرایکس",
    "Iran Tire": "ایران تایر",
    Iranol: "ایرانول",
    JBL: "جی بی ال",
    Korkmaz: "کرکماز",
    "L'Oreal": "لورآل",
    LG: "ال جی",
    "La Roche-Posay": "لاروش پوزای",
    Lenovo: "لنوو",
    Logitech: "لاجیتک",
    MSI: "ام اس آی",
    Marshall: "مارشال",
    Marvel: "مارول",
    Maybelline: "میبلین",
    Microsoft: "مایکروسافت",
    Molfix: "مولفیکس",
    Moulinex: "مولینکس",
    Nike: "نایکی",
    Nikon: "نیکون",
    Nillkin: "نیلکین",
    Nintendo: "نینتندو",
    Nivea: "نیوآ",
    Nokia: "نوکیا",
    OPPO: "اوپو",
    Pampers: "پمپرز",
    Panasonic: "پاناسونیک",
    Pantene: "پنتن",
    Parker: "پارکر",
    "Pars Khazar": "پارس خزر",
    Philips: "فیلیپس",
    Pilot: "پایلوت",
    Puma: "پوما",
    Quechua: "کچوا",
    Razer: "ریزر",
    Realme: "ریلمی",
    Reebok: "ریباک",
    Samsung: "سامسونگ",
    Schwarzkopf: "شوارتزکوف",
    Sennheiser: "سنهایزر",
    Snowa: "اسنوا",
    Sony: "سونی",
    Spigen: "اسپیگن",
    Stabilo: "استابیلو",
    TCL: "تی سی ال",
    Tefal: "تفال",
    UGREEN: "یوگرین",
    Xiaomi: "شیائومی",
    "Yazd Tire": "یزد تایر",
};
