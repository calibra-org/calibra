import { foldSearchText } from "./text";

/**
 * Cross-script spellings of the same word. Iranian shops write brand and model names in Latin
 * letters inside Persian titles («گوشی موبایل اپل مدل iPhone 16»), and merchants and shoppers type
 * them either way («آیفون», «samsung»). Folding cannot bridge two scripts, so search treats every
 * spelling in a group as the same word: a query word that equals one of them matches text holding
 * any of them.
 *
 * Only transliterations of names and loanwords belong here, never translations («دوربین» is not
 * "camera"), and never a short or common Persian word that would match unrelated text («دل», «ال»,
 * «بند»). Multi-word Persian spellings are covered word by word: «پلی» → play and «استیشن» → station
 * both sit inside "playstation". Spellings are stored as typed; {@link searchAlternates} folds them.
 */
const GROUPS: readonly (readonly string[])[] = [
    ["apple", "اپل"],
    ["iphone", "آیفون", "ایفون"],
    ["ipad", "آیپد", "ایپد"],
    ["macbook", "مکبوک", "مک‌بوک"],
    ["imac", "آیمک", "ایمک"],
    ["airpods", "airpod", "ایرپاد", "ایرپادز", "ایرپادس"],
    ["samsung", "سامسونگ"],
    ["galaxy", "گلکسی", "گالاکسی", "گلاکسی"],
    ["xiaomi", "شیائومی", "شیاومی", "شیامی"],
    ["redmi", "ردمی"],
    ["poco", "پوکو"],
    ["huawei", "هواوی"],
    ["honor", "آنر"],
    ["nokia", "نوکیا"],
    ["motorola", "موتورولا"],
    ["realme", "ریلمی"],
    ["oneplus", "وان‌پلاس", "وانپلاس"],
    ["tecno", "تکنو"],
    ["infinix", "اینفینیکس"],
    ["google", "گوگل"],
    ["pixel", "پیکسل"],
    ["sony", "سونی"],
    ["playstation", "پلی‌استیشن", "پلیاستیشن"],
    ["play", "پلی"],
    ["station", "استیشن"],
    ["xbox", "ایکس‌باکس", "ایکسباکس"],
    ["box", "باکس"],
    ["nintendo", "نینتندو"],
    ["switch", "سوییچ", "سوئیچ"],
    ["asus", "ایسوس"],
    ["lenovo", "لنوو"],
    ["acer", "ایسر"],
    ["logitech", "لاجیتک"],
    ["anker", "انکر"],
    ["philips", "فیلیپس"],
    ["canon", "کانن"],
    ["nikon", "نیکون"],
    ["garmin", "گارمین"],
    ["amazfit", "امیزفیت", "آمازفیت"],
    ["haylou", "هایلو"],
    ["baseus", "باسئوس", "بیسوس"],
    ["ugreen", "یوگرین"],
    ["pro", "پرو"],
    ["max", "مکس"],
    ["ultra", "اولترا", "آلترا"],
    ["plus", "پلاس"],
    ["mini", "مینی"],
    ["lite", "لایت"],
    ["note", "نوت"],
    ["watch", "واچ"],
    ["buds", "بادز"],
    ["tab", "تب"],
    ["laptop", "لپتاپ", "لپ‌تاپ"],
    ["lap", "لپ"],
    ["top", "تاپ"],
    ["tablet", "تبلت"],
    ["monitor", "مانیتور"],
    ["keyboard", "کیبورد"],
    ["mouse", "ماوس"],
    ["speaker", "اسپیکر"],
    ["headphone", "headphones", "هدفون"],
    ["headset", "هدست"],
    ["handsfree", "هندزفری"],
    ["powerbank", "پاوربانک"],
    ["charger", "شارژر"],
    ["console", "کنسول"],
    ["gaming", "گیمینگ"],
    ["bluetooth", "بلوتوث"],
    ["hdmi", "اچ‌دی‌ام‌آی"],
];

const INDEX = new Map<string, readonly string[]>();
for (const group of GROUPS) {
    const folded = [...new Set(group.map((spelling) => foldSearchText(spelling)))];
    for (const spelling of folded) INDEX.set(spelling, folded);
}

/**
 * The spellings a folded query word stands for: itself first, then its other-script spellings
 * (folded). A word with no known counterpart answers only itself.
 */
export function searchAlternates(token: string): string[] {
    const group = INDEX.get(token);
    if (!group) return [token];
    return [token, ...group.filter((spelling) => spelling !== token)];
}
