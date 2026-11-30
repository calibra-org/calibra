/**
 * Category ↔ lucide icon vocabulary, shared by the admin icon picker (suggestions + fa/en keyword
 * search) and the storefront (the default icon of a category the merchant has not picked one
 * for). Icon names are lucide kebab-case names; `apps/admin/src/icons/category-icons.test.ts`
 * fails if one of them is not in the installed lucide version.
 *
 * Keywords are lower-case and matched against a folded name (Arabic yeh/kaf → Persian, ZWNJ and
 * runs of spaces → one space), so «گوشی‌ موبایل», «گوشي موبايل» and "Mobile Phones" all hit.
 */

/** One icon and the fa + en words a category or a search for it is likely to use. */
export interface CategoryIconKeywords {
    icon: string;
    keywords: readonly string[];
}

/**
 * Ordered roughly from specific to generic. Where two entries match the same name, the keyword
 * that appears EARLIEST in the name wins («لوازم جانبی کالای دیجیتال» → accessories, «کامپیوتر
 * و تجهیزات جانبی» → computer), then the longer keyword, then table order.
 */
export const CATEGORY_ICON_KEYWORDS: readonly CategoryIconKeywords[] = [
    { icon: "smartphone", keywords: ["گوشی", "موبایل", "تلفن همراه", "phone", "mobile", "smartphone", "cell"] },
    { icon: "laptop", keywords: ["لپ تاپ", "لپتاپ", "نوت بوک", "laptop", "notebook", "ultrabook"] },
    { icon: "tablet", keywords: ["تبلت", "کتابخوان", "کتاب خوان", "tablet", "ipad", "e-reader", "ereader", "kindle"] },
    {
        icon: "headphones",
        keywords: ["هدفون", "هدست", "هندزفری", "ایرپاد", "headphone", "headset", "earbud", "earphone", "audio"],
    },
    { icon: "watch", keywords: ["ساعت", "مچ بند", "مچبند", "watch", "smartwatch", "wristband", "band"] },
    { icon: "monitor", keywords: ["کامپیوتر", "رایانه", "مانیتور", "computer", "desktop", "monitor", "pc"] },
    { icon: "cpu", keywords: ["قطعات", "پردازنده", "سخت افزار", "cpu", "processor", "hardware", "component"] },
    { icon: "keyboard", keywords: ["کیبورد", "صفحه کلید", "keyboard"] },
    { icon: "mouse", keywords: ["ماوس", "موس", "mouse"] },
    { icon: "printer", keywords: ["پرینتر", "چاپگر", "printer"] },
    { icon: "router", keywords: ["مودم", "روتر", "شبکه", "modem", "router", "network"] },
    { icon: "hard-drive", keywords: ["هارد", "ذخیره سازی", "فلش", "حافظه", "storage", "hard drive", "ssd", "flash"] },
    { icon: "speaker", keywords: ["اسپیکر", "بلندگو", "speaker"] },
    { icon: "tv", keywords: ["تلویزیون", "tv", "television"] },
    { icon: "camera", keywords: ["دوربین", "عکاسی", "camera", "photo"] },
    { icon: "gamepad-2", keywords: ["کنسول", "بازی", "گیم", "console", "gaming", "game", "playstation", "xbox"] },
    { icon: "battery-charging", keywords: ["پاوربانک", "شارژر", "باتری", "power bank", "powerbank", "charger", "battery"] },
    { icon: "cable", keywords: ["لوازم جانبی", "جانبی", "کابل", "دیجیتال", "accessor", "cable", "digital"] },
    { icon: "mic", keywords: ["میکروفون", "microphone", "mic"] },
    { icon: "lightbulb", keywords: ["لامپ", "روشنایی", "lamp", "bulb", "lighting", "light"] },
    { icon: "lamp-ceiling", keywords: ["لوستر", "آویز", "سقفی", "chandelier", "pendant", "ceiling"] },
    { icon: "lamp-wall-up", keywords: ["دیوارکوب", "دیوار کوب", "wall light", "sconce"] },
    { icon: "lamp-desk", keywords: ["چراغ مطالعه", "آباژور", "desk lamp", "reading lamp"] },
    { icon: "lamp", keywords: ["چراغ", "lantern", "fixture"] },
    { icon: "sparkles", keywords: ["ریسه", "نئون", "تزئینی", "string light", "fairy", "neon", "decorative"] },
    { icon: "projector", keywords: ["پروژکتور", "projector", "floodlight"] },
    { icon: "presentation", keywords: ["لایت بورد", "وایت بورد", "تخته", "light board", "lightboard", "whiteboard", "board"] },
    { icon: "venus", keywords: ["زنانه", "بانوان", "women", "woman", "ladies", "female"] },
    { icon: "mars", keywords: ["مردانه", "آقایان", "men", "man", "gents", "male"] },
    { icon: "baby", keywords: ["بچگانه", "کودک", "نوزاد", "بچه", "kids", "kid", "baby", "child", "children", "infant"] },
    { icon: "shirt", keywords: ["پوشاک", "لباس", "تیشرت", "پیراهن", "مد", "apparel", "clothing", "fashion", "shirt"] },
    { icon: "footprints", keywords: ["کفش", "کتانی", "shoe", "sneaker", "footwear"] },
    { icon: "backpack", keywords: ["کیف", "کوله", "bag", "backpack"] },
    { icon: "glasses", keywords: ["عینک", "glasses", "eyewear", "sunglasses"] },
    { icon: "gem", keywords: ["زیورآلات", "جواهر", "طلا", "jewelry", "jewellery", "gold"] },
    { icon: "droplets", keywords: ["مراقبت پوست", "پوست", "کرم", "skin", "skincare", "cream"] },
    { icon: "brush", keywords: ["آرایش", "آرایشی", "میکاپ", "makeup", "cosmetic", "beauty"] },
    { icon: "eye", keywords: ["چشم", "ریمل", "eye", "mascara"] },
    { icon: "heart", keywords: ["لب", "رژ", "lip", "lipstick"] },
    { icon: "hand", keywords: ["ناخن", "لاک", "nail", "manicure"] },
    { icon: "scissors", keywords: ["مو", "شامپو", "hair", "shampoo", "barber"] },
    { icon: "spray-can", keywords: ["عطر", "ادکلن", "اسپری", "perfume", "fragrance", "cologne", "spray"] },
    { icon: "soap-dispenser-droplet", keywords: ["بهداشت", "صابون", "شستشو", "hygiene", "soap", "bath", "body"] },
    { icon: "plug-zap", keywords: ["برقی", "اصلاح", "electric", "shaver", "trimmer", "appliance"] },
    { icon: "sofa", keywords: ["مبل", "مبلمان", "دکوراسیون", "sofa", "furniture", "decor"] },
    { icon: "bed", keywords: ["خواب", "تخت", "bed", "bedding", "sleep"] },
    { icon: "refrigerator", keywords: ["یخچال", "لوازم خانگی", "fridge", "refrigerator", "home appliance"] },
    { icon: "washing-machine", keywords: ["لباسشویی", "washing", "laundry"] },
    { icon: "cooking-pot", keywords: ["آشپزخانه", "آشپزی", "ظروف", "kitchen", "cookware", "cooking"] },
    { icon: "coffee", keywords: ["قهوه", "چای", "coffee", "tea"] },
    { icon: "shopping-basket", keywords: ["سوپرمارکت", "خوراکی", "مواد غذایی", "grocery", "groceries", "food", "supermarket"] },
    { icon: "book", keywords: ["کتاب", "book", "books"] },
    { icon: "pen-tool", keywords: ["قلم", "لوازم تحریر", "نوشت افزار", "تحریر", "stationery", "pen"] },
    { icon: "palette", keywords: ["هنر", "نقاشی", "art", "paint", "craft"] },
    { icon: "toy-brick", keywords: ["اسباب بازی", "toy", "toys", "lego"] },
    { icon: "dumbbell", keywords: ["ورزش", "ورزشی", "بدنسازی", "sport", "fitness", "gym"] },
    { icon: "bike", keywords: ["دوچرخه", "bike", "bicycle", "cycling"] },
    { icon: "tent", keywords: ["سفر", "کمپینگ", "کوهنوردی", "camping", "travel", "outdoor"] },
    { icon: "car", keywords: ["خودرو", "ماشین", "موتور", "car", "auto", "vehicle", "motor"] },
    { icon: "wrench", keywords: ["ابزار", "یراق", "tool", "tools", "hardware store"] },
    { icon: "sprout", keywords: ["باغ", "گل", "گیاه", "garden", "plant", "flower"] },
    { icon: "pill", keywords: ["دارو", "سلامت", "مکمل", "pharmacy", "health", "supplement", "medicine"] },
    { icon: "paw-print", keywords: ["حیوان", "حیوانات", "pet", "pets", "animal"] },
    { icon: "gift", keywords: ["هدیه", "کادو", "gift", "gifts"] },
    { icon: "package", keywords: ["متفرقه", "سایر", "other", "misc", "miscellaneous"] },
];

/** The generic glyph for a category nothing else fits. */
export const GENERIC_CATEGORY_ICON = "layout-grid";

/** Lower-case and fold Arabic letter variants, ZWNJ and space runs so fa/en names compare cleanly. */
export function foldCategoryText(text: string): string {
    return text.toLocaleLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[‌‏‎-]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Whether `keyword` occurs in `name` as a word start (so "men" does not match "women" and «مو»
 * does not match «موبایل»). Persian keywords may continue into a suffix («بچگانه‌ها»), English
 * ones into a plural ("phones"), but a short keyword (≤ 2 letters) must end at a word boundary.
 */
function keywordIndex(name: string, keyword: string): number {
    let from = 0;
    while (from <= name.length) {
        const at = name.indexOf(keyword, from);
        if (at === -1) return -1;
        const startsWord = at === 0 || name[at - 1] === " ";
        const next = name[at + keyword.length];
        const endsWord = next === undefined || next === " ";
        if (startsWord && (keyword.length > 2 || endsWord)) return at;
        from = at + 1;
    }
    return -1;
}

/**
 * Icons whose keywords appear in a category `name`, best first (earliest match in the name, then
 * longest keyword, then table order), without duplicates. Empty when nothing fits.
 */
export function suggestCategoryIcons(name: string, limit = 6): string[] {
    const folded = foldCategoryText(name);
    if (folded === "") return [];
    const hits: Array<{ icon: string; at: number; length: number; order: number }> = [];
    CATEGORY_ICON_KEYWORDS.forEach((entry, order) => {
        let best: { at: number; length: number } | null = null;
        for (const keyword of entry.keywords) {
            const at = keywordIndex(folded, foldCategoryText(keyword));
            if (at === -1) continue;
            if (best === null || at < best.at || (at === best.at && keyword.length > best.length)) {
                best = { at, length: keyword.length };
            }
        }
        if (best !== null) hits.push({ icon: entry.icon, ...best, order });
    });
    hits.sort((a, b) => a.at - b.at || b.length - a.length || a.order - b.order);
    return hits.slice(0, limit).map((hit) => hit.icon);
}

/** The name-based default icon of a category, or `null` when no keyword fits. */
export function defaultCategoryIcon(name: string | null | undefined): string | null {
    return suggestCategoryIcons(name ?? "", 1)[0] ?? null;
}

/**
 * Icon names whose keywords contain the (folded) `query`, for the picker's search — so «گوشی»
 * finds `smartphone` though the lucide name is English. Table order.
 */
export function iconsMatchingKeyword(query: string): string[] {
    const needle = foldCategoryText(query);
    if (needle === "") return [];
    const out: string[] = [];
    for (const entry of CATEGORY_ICON_KEYWORDS) {
        if (entry.keywords.some((keyword) => foldCategoryText(keyword).includes(needle)) && !out.includes(entry.icon)) {
            out.push(entry.icon);
        }
    }
    return out;
}
