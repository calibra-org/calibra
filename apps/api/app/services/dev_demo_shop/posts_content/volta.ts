import type { PostBlock, PostImageSize } from "@raayti/composer/post";

import {
    a,
    b,
    button,
    callout,
    code,
    codeBlock,
    type DemoPicture,
    gallery,
    h2,
    h3,
    hr,
    image,
    ol,
    p,
    productCard,
    productGrid,
    quote,
    table,
    toc,
    ul,
} from "#services/dev_demo_shop/posts_content/blocks";
import type {
    DemoCategorySpec,
    DemoCover,
    DemoPostKit,
    DemoPostSpec,
    DemoProduct,
    DemoTagSpec,
    DemoTopic,
    EditorialImage,
} from "#services/dev_demo_shop/posts_content/types";

/**
 * **LOCAL DEVELOPMENT ONLY.** The blog of Volta (ولتا), the electronics demo shop: Persian only,
 * written for the demo from scratch (no copied articles) about models the shop really sells. Every
 * spec in the prose and tables comes from the product pages of Volta's catalog (or is common
 * knowledge); prices are never written (the product cards show the live price).
 *
 * Products and photos are looked up by name at seed time (`kit.find`, the patterns in {@link M}).
 * On a shop that does not sell a model, its card, grid tile and photos drop out and the prose
 * still stands on its own, so the same content seeds the test catalog and other shops. Covers and
 * in-body photos are article photos from the magazines they credit ({@link E}), imported into the
 * shop's media library; one that cannot be imported falls back to the product's own photo.
 *
 * Together the posts cover every block but the video embed and every post state (pinned,
 * published, scheduled, draft, two with a later update), and one byline is the shop itself.
 */

export const VOLTA_POST_CATEGORIES: DemoCategorySpec[] = [
    {
        slug: "buying-guide",
        name: "راهنمای خرید",
        description: "پیش از خرید بخوانید: راهنماهای تیم ولتا برای انتخاب درست، با مشخصات واقعی همان مدل‌هایی که می‌فروشیم.",
    },
    {
        slug: "buying-guide-mobile",
        name: "موبایل",
        parent: "buying-guide",
        description: "راهنمای خرید گوشی هوشمند، از میان‌رده تا پرچم‌دار.",
    },
    {
        slug: "buying-guide-laptop",
        name: "لپ‌تاپ",
        parent: "buying-guide",
        description: "انتخاب و راه‌اندازی لپ‌تاپ برای درس و کار.",
    },
    {
        slug: "comparison",
        name: "مقایسه",
        description: "مقایسه‌های بی‌تعارف میان مدل‌هایی که بیشتر از همه درباره‌شان می‌پرسید.",
    },
    {
        slug: "how-to",
        name: "آموزش و ترفند",
        description: "ترفندهای ساده برای اینکه از وسایلتان بیشتر و بهتر استفاده کنید.",
    },
    {
        slug: "store-news",
        name: "اخبار فروشگاه",
        description: "جشنواره‌ها، خدمات تازه و خبرهای ولتا.",
    },
];

export const VOLTA_POST_TAGS: DemoTagSpec[] = [
    { slug: "iphone", name: "آیفون" },
    { slug: "samsung", name: "سامسونگ" },
    { slug: "charger", name: "شارژر" },
    { slug: "battery", name: "باتری" },
    { slug: "gaming", name: "گیمینگ" },
    { slug: "headphones", name: "هدفون" },
    { slug: "nowruz", name: "نوروز" },
    { slug: "yalda", name: "یلدا" },
    { slug: "powerbank", name: "پاوربانک" },
];

/**
 * Slugs the demo used to carry. Their posts are deleted on every run, so a shop seeded before the
 * rewrite does not keep a stale copy next to the new one.
 */
export const RETIRED_VOLTA_POST_SLUGS: readonly string[] = ["iphone-17-pro-vs-galaxy-s26", "mobile-gaming-accessories"];

/**
 * The exact models the posts talk about, as case-insensitive patterns over the Persian product name
 * (anchored on the product type, so a case or a charger «for Galaxy A56» is never the phone).
 */
const M = {
    galaxyA56: "^گوشی.*Galaxy A56(?!\\d)",
    galaxyA57: "^گوشی.*Galaxy A57(?!\\d)",
    galaxyA36: "^گوشی.*Galaxy A36(?!\\d)",
    galaxyA17: "^گوشی.*Galaxy A17(?!\\d)",
    redmiNote15Pro5g: "^گوشی.*Redmi Note 15 Pro 5G",
    pocoX7Pro: "^گوشی.*Poco X7 Pro",
    pocoX8Pro: "^گوشی.*Poco X8 Pro",
    iphone17ProMax: "^گوشی.*iPhone 17 Pro Max",
    iphone17: "^گوشی.*iPhone 17(?! Pro| Air)",
    galaxyS26Ultra: "^گوشی.*Galaxy S26 Ultra",
    samsung25w: "^شارژر.*EP-T2510",
    samsung45w: "^شارژر.*EP-T4511",
    apple20w: "^شارژر.*20 وات اپل",
    anker20w: "^شارژر.*A2149",
    anker45w: "^شارژر.*A121D",
    ankerCable: "^کابل.*A8752",
    lightningCable: "^کابل.*لایتنینگ به USB-C",
    qcy10k: "^پاوربانک.*PB10D",
    qcy20k: "^پاوربانک.*PB20A",
    anker25k: "^پاوربانک.*A1695",
    xiaomi33w: "^پاوربانک.*33 وات شیائومی",
    airpodsPro3: "^هدفون.*اپل مدل AirPods Pro 3",
    airpods4: "^هدفون.*اپل مدل AirPods 4 دارای",
    budsPro3: "^هدفون.*Galaxy Buds3 Pro",
    budsCore: "^هدفون.*Galaxy Buds Core",
    liberty5: "^هدفون.*Liberty 5",
    soundcoreP30i: "^هدفون.*Soundcore P30i",
    redmiBuds6Active: "^هدفون.*Redmi Buds 6 Active",
    qcyC2: "^هدفون.*QCY مدل C2",
    ankerU2i: "^هدفون.*Life U2i",
    ideapadSlim3: "^لپ.?تاپ.*IdeaPad Slim 3",
    logitechM185: "^ماوس.*M185",
    coolingPad: "^پایه خنک.?کننده لپ.?تاپ",
    myPassport1tb: "^هارد اکسترنال.*My Passport ظرفیت 1 ترابایت",
    laptopBag: "^کیف لپ.?تاپ",
    cruzerBlade64: "^فلش مموری 64 گیگابایت سن.?دیسک.*Cruzer Blade",
    dualDriveGo128: "^فلش مموری.*Dual Drive Go ظرفیت 128",
    ps5Slim: "^کنسول بازی سونی.*PlayStation 5 Slim",
    dualSense: "^دسته بازی پلی استیشن 5 سونی مدل DualSense",
    dualSenseDock: "^پایه شارژر دسته بازی سونی.*CFI-ZDS1",
    ps5Fan: "^فن خنک.?کننده پلی استیشن 5",
    ps5Bag: "^کیف حمل کنسول.*Velvet",
    blackSharkV2X: "^هدست گیمینگ.*BlackShark V2 X",
    galaxyWatch8: "^ساعت هوشمند 44.*Galaxy Watch 8 با",
    galaxyWatch8Classic: "^ساعت هوشمند.*Galaxy Watch 8 Classic",
    appleWatchSe3: "^ساعت هوشمند.*اپل مدل SE 3",
    appleWatchS11: "^ساعت هوشمند 46.*اپل مدل Series 11",
    jblCharge6: "^اسپیکر.*Charge 6",
} as const;

/** A zoomit / zoomg image at the size their own article pages request. */
const zoomit = (id: string): string => `https://api2.zoomit.ir/media/${id}?w=1920&q=75`;
const zoomg = (id: string): string => `https://api2.zoomg.ir/media/${id}?w=1920&q=75`;

/** Article pages the editorial photos come from. */
const A = {
    a56Review: "https://www.zoomit.ir/mobile-review/438094-samsung-galaxy-a56-review/",
    a56Digiato: "https://digiato.com/articles/samsung-galaxy-a56-review",
    pocoX8: "https://www.zoomit.ir/mobile/457929-poco-x8-pro-max-unveiled/",
    s26VsIphone: "https://www.zoomit.ir/mobile/457342-s26ultra-vs-iphone-17-pro-max-unpacked2026/",
    iphoneReview: "https://www.zoomit.ir/mobile-review/448957-apple-iphone-17-pro-max-review/",
    s26Review: "https://www.zoomit.ir/mobile-review/458878-samsung-galaxy-s26-ultra-review/",
    batteryTips: "https://www.digikala.com/mag/android-phone-battery-life-increase-tips/",
    batteryAndroid: "https://www.digikala.com/mag/9-tips-extend-androids-battery-life/",
    chargerGuide: "https://www.zoomit.ir/buying-guide/374891-smartphone-charger-cable-buying-guide/",
    fastCharging: "https://www.zoomit.ir/hardware/269054-fast-charging-how-does-it-work/",
    chargerDamage: "https://www.zoomit.ir/featured-articles/428109-can-chargers-damage-your-phone/",
    sportEarbuds: "https://www.zoomit.ir/buying-guide/361888-best-wireless-headphones-exercise/",
    liberty5: "https://www.zoomit.ir/headset/439142-anker-soundcore-liberty-5-wireless-earbuds-specs-price/",
    running: "https://www.digikala.com/mag/best-wireless-headphones-for-running-and-sport/",
    lenovoSetup: "https://www.digikala.com/mag/lenovo-laptop-setup-tutorial/",
    laptopGuide: "https://digiato.com/buying-guide/laptop-buyers-guide",
    a57Review: "https://www.zoomit.ir/mobile-review/471176-samsung-galaxy-a57-review/",
    a57Digiato: "https://digiato.com/mobile-review/galaxy-a57-samsung-review",
    ps5Review: "https://www.zoomg.ir/product-review/365111-playstation-5-slim-review/",
    watch8: "https://www.zoomit.ir/exhibition/443634-samsung-galaxy-watch-8-series-unpacked2025/",
    yaldaGifts: "https://www.digikala.com/mag/yalda-gift-for-men/",
    jbl: "https://www.zoomit.ir/av/436203-jbl-announced-two-new-portable-speakers/",
    fastPowerbanks: "https://www.zoomit.ir/buying-guide/416419-best-fast-charging-powerbanks/",
    powerbankGuide: "https://www.zoomit.ir/buying-guide/286413-power-bank-buying-guide/",
    powerbankDigiato: "https://digiato.com/buying-guide/power-bank-buy-guide",
    delivery: "https://www.digikala.com/mag/digikala-3-hour-delivery-guide/",
    iphoneReset: "https://www.zoomit.ir/mobile-learning/419898-how-factory-reset-iphone/",
    samsungReset: "https://www.digikala.com/mag/how-to-factory-reset-a-samsung-android-phone/",
} as const;

/**
 * The article photos the posts show: hands-on and lifestyle shots from the magazines' own reviews and
 * guides (not packshots), each used once. They are imported into the shop's media library by URL
 * (`editorial_images.ts`); one that cannot be fetched leaves the post on its product photos.
 */
const E = {
    a56Hand: {
        url: zoomit("samsung-galaxy-a56-lifestyle-6807e29e9a39f1aefa4840d2"),
        article: A.a56Review,
        credit: "زومیت",
        alt: "گلکسی A56 در دست",
        caption: "گلکسی A56 با قاب پشت سبز روشن",
    },
    a56Stand: {
        url: "https://static.digiato.com/digiato/2025/04/DigiPics-Samsung-Galaxy-A56-2.jpg",
        article: A.a56Digiato,
        credit: "دیجیاتو",
        alt: "گلکسی A56 روی پایه",
        caption: "صفحهٔ ۶٫۷ اینچی گلکسی A56",
    },
    pocoX8: {
        url: zoomit("poco-x8-pro-max-back-lifestyle-69b97449d864558a6615dea7"),
        article: A.pocoX8,
        credit: "زومیت",
        alt: "گوشی پوکو X8 پرو مکس در دست",
        caption: "پوکو X8 پرو مکس، بزرگ‌ترِ خانوادهٔ X8",
    },
    flagshipPair: {
        url: zoomit("S26UvsiPhone17promax-699f5735a466b8c055a5ab93"),
        article: A.s26VsIphone,
        credit: "زومیت",
        alt: "آیفون ۱۷ پرو مکس نارنجی کنار گلکسی S26 اولترا",
        caption: "آیفون ۱۷ پرو مکس و گلکسی S26 اولترا",
    },
    iphoneHand: {
        url: zoomit("iphone-17-pro-max-zoomit-photos3-68e2dcf65e7ae55a120eb569"),
        article: A.iphoneReview,
        credit: "زومیت",
        alt: "آیفون ۱۷ پرو مکس در دست",
        caption: "آیفون ۱۷ پرو مکس در دست",
    },
    s26Privacy: {
        url: zoomit("galaxy-s26-ultra-15-69ee13bd5a250b7e867c8363"),
        article: A.s26Review,
        credit: "زومیت",
        alt: "تنظیمات نمایشگر حریم خصوصی گلکسی S26 اولترا",
        caption: "نمایشگر حریم خصوصی، تازه‌ترین قابلیت گلکسی S26 اولترا",
    },
    s26Back: {
        url: zoomit("galaxy-s26-ultra-2-69ee13b25a250b7e867c82ff"),
        article: A.s26Review,
        credit: "زومیت",
        alt: "گلکسی S26 اولترا از پشت",
        caption: "گلکسی S26 اولترا و چهار دوربین پشتش",
    },
    batteryArt: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2026/03/1-3.webp",
        article: A.batteryTips,
        credit: "دیجی‌کالا مگ",
        alt: "دو گوشی در حال شارژ",
        caption: "شارژ گوشی؛ تصویرسازی",
    },
    batterySettings: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2023/10/Battery-use-android.jpg",
        article: A.batteryAndroid,
        credit: "دیجی‌کالا مگ",
        alt: "صفحهٔ تنظیمات باتری اندروید",
        caption: "صفحهٔ باتری در تنظیمات اندروید",
    },
    pocoCharging: {
        url: zoomit("poco-x8-pro-charging-69b97448d864558a6615de84"),
        article: A.pocoX8,
        credit: "زومیت",
        alt: "پوکو X8 پرو در حال شارژ",
        caption: "پوکو X8 پرو در حال شارژ",
    },
    chargers: {
        url: zoomit("Best-Charger-adapters-cables-671caf330a3fd9ed0af65cca"),
        article: A.chargerGuide,
        credit: "زومیت",
        alt: "چند شارژر و کابل USB-C",
        caption: "شارژرهای دیواری و کابل‌های USB-C",
    },
    fastCharging: {
        url: zoomit("fast-charging-tech-682bd03168460d806c1cf392"),
        article: A.fastCharging,
        credit: "زومیت",
        alt: "تصویرسازی شارژ سریع گوشی",
        caption: "شارژ سریع؛ تصویرسازی",
    },
    s24Charging: {
        url: zoomit("galaxy-s24-ultra-while-charging-65b3f825ad00028634ae50fa"),
        article: A.chargerDamage,
        credit: "زومیت",
        alt: "گوشی گلکسی در حال شارژ با کابل USB-C",
        caption: "گلکسی S24 اولترا در حال شارژ",
    },
    sportEarbuds: {
        url: zoomit("sport-earphones-65586e7aac3634182f48cf4e"),
        article: A.sportEarbuds,
        credit: "زومیت",
        alt: "چند ایرباد ورزشی",
        caption: "ایربادهای ورزشی، با قلاب و بی‌قلاب",
    },
    liberty5: {
        url: zoomit("anker-liberty-5-colors-design-case-68139ed90645427e2766485c"),
        article: A.liberty5,
        credit: "زومیت",
        alt: "ایربادهای انکر ساندکور لیبرتی ۵ در چند رنگ",
        caption: "ساندکور لیبرتی ۵ در رنگ‌های مختلف",
    },
    runner: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2023/04/Untitled-3-7.jpg",
        article: A.running,
        credit: "دیجی‌کالا مگ",
        alt: "دونده با ایرباد بی‌سیم",
        caption: "ایرباد بی‌سیم در دویدن",
    },
    lenovoDesk: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2024/08/lenovo-COVER.jpg",
        article: A.lenovoSetup,
        credit: "دیجی‌کالا مگ",
        alt: "لپ‌تاپ لنوو روشن روی میز",
        caption: "لپ‌تاپ لنوو پس از اولین روشن شدن",
    },
    laptops: {
        url: "https://static.digiato.com/digiato/2026/11/laptop-shopping-guide.jpg",
        article: A.laptopGuide,
        credit: "دیجیاتو",
        alt: "سه لپ‌تاپ در اندازه‌های مختلف",
        caption: "لپ‌تاپ‌ها در اندازه و کاربری‌های مختلف",
    },
    a57Board: {
        url: zoomit("samsung-galaxy-a57-smartphone-6afadbd42314debea39c08e7"),
        article: A.a57Review,
        credit: "زومیت",
        alt: "گلکسی A57 روی صفحهٔ بازی",
        caption: "گلکسی A57",
    },
    a57Cameras: {
        url: "https://static.digiato.com/digiato/2026/07/DigiPics-A57-1-1.jpg",
        article: A.a57Digiato,
        credit: "دیجیاتو",
        alt: "دوربین‌های پشت گلکسی A57",
        caption: "دوربین‌های پشت گلکسی A57",
    },
    ps5Desk: {
        url: zoomg("2023-11-ps5-slim-standard-perspective-desk-dark-min-66cc7d112b5676090d02d493"),
        article: A.ps5Review,
        credit: "زومجی",
        alt: "پلی‌استیشن ۵ اسلیم کنار تلویزیون",
        caption: "پلی‌استیشن ۵ اسلیم کنار تلویزیون",
    },
    ps5VsFat: {
        url: zoomg("2023-11-ps5-slim-fat-standard-min-66cc7d112b5676090d02d48c"),
        article: A.ps5Review,
        credit: "زومجی",
        alt: "پلی‌استیشن ۵ اسلیم کنار مدل اول",
        caption: "PS5 اسلیم (چپ) کنار مدل اول",
    },
    dualSense: {
        url: zoomg("2023-11-ps5-slim-dualsense-wire-min-66cc7d112b5676090d02d48a"),
        article: A.ps5Review,
        credit: "زومجی",
        alt: "دستهٔ DualSense و کابل‌های جعبهٔ PS5 اسلیم",
        caption: "دستهٔ DualSense و کابل‌های داخل جعبه",
    },
    ps5Play: {
        url: zoomg("2023-11-ps5-slim-standard-gameplay-eafc24-min-66cc7d112b5676090d02d492"),
        article: A.ps5Review,
        credit: "زومجی",
        alt: "بازی فوتبال روی پلی‌استیشن ۵ اسلیم",
        caption: "روز اول با کنسول",
    },
    watchWrist: {
        url: zoomit("galaxy-watch-8-on-hands-686e7b4bc56c073538b2a3e3"),
        article: A.watch8,
        credit: "زومیت",
        alt: "گلکسی واچ ۸ روی مچ",
        caption: "گلکسی واچ ۸ با بند صورتی",
    },
    watchModels: {
        url: zoomit("galaxy-watch-8-series-686e7742c56c073538b2a3c9"),
        article: A.watch8,
        credit: "زومیت",
        alt: "گلکسی واچ ۸ و واچ ۸ کلاسیک",
        caption: "گلکسی واچ ۸ و واچ ۸ کلاسیک",
    },
    yaldaGift: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2024/12/yalda_gift.jpg",
        article: A.yaldaGifts,
        credit: "دیجی‌کالا مگ",
        alt: "جعبهٔ هدیه با روبان قرمز و سبز",
        caption: "هدیهٔ شب یلدا",
    },
    charge6: {
        url: zoomit("jbl-charge6-67cee64c0d5f4c884d949675"),
        article: A.jbl,
        credit: "زومیت",
        alt: "اسپیکر JBL Charge 6 قرمز",
        caption: "اسپیکر JBL Charge 6",
    },
    yaldaCard: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2024/12/yalda-night-giftformen.jpg",
        article: A.yaldaGifts,
        credit: "دیجی‌کالا مگ",
        alt: "کارت تبریک شب یلدا کنار انار",
        caption: "کارت تبریک و هدیهٔ یلدا",
    },
    powerbanks: {
        url: zoomit("powerbank-2-65cb6e9a381b5915be4f3360"),
        article: A.fastPowerbanks,
        credit: "زومیت",
        alt: "سه پاوربانک کنار هم",
        caption: "پاوربانک‌های فست‌شارژ",
    },
    powerbankSizes: {
        url: zoomit("powerbank-64abdb485b731ab4999f8354"),
        article: A.powerbankGuide,
        credit: "زومیت",
        alt: "پاوربانک‌ها در اندازه‌های مختلف",
        caption: "پاوربانک‌ها در ظرفیت و اندازه‌های مختلف",
    },
    powerStation: {
        url: "https://static.digiato.com/digiato/2023/09/power.jpg",
        article: A.powerbankDigiato,
        credit: "دیجیاتو",
        alt: "پاوربانک کوچک، پاوربانک بزرگ و نیروگاه قابل حمل",
        caption: "از پاوربانک جیبی تا نیروگاه قابل حمل",
    },
    courier: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2026/05/digikala-3-hour-delivery-guide-1.jpeg",
        article: A.delivery,
        credit: "دیجی‌کالا مگ",
        alt: "پیک موتوری در خیابان",
        caption: "پیک موتوری در خیابان‌های شهر",
    },
    eraseIphone: {
        url: zoomit("iphone-erase-all-content-settings-6627598338477a35277faeda"),
        article: A.iphoneReset,
        credit: "زومیت",
        alt: "صفحهٔ پاک کردن آیفون",
        caption: "صفحهٔ Erase This iPhone",
    },
    galaxyPair: {
        url: "https://www.digikala.com/mag/wp-content/uploads/2022/10/Samsung-Reset-Factory-1.jpg",
        article: A.samsungReset,
        credit: "دیجی‌کالا مگ",
        alt: "دو گوشی گلکسی در دست",
        caption: "پیش از ریست، از هر دو گوشی بکاپ بگیرید",
    },
} as const satisfies Record<string, EditorialImage>;

/** Every editorial photo, for the seeder to import before the posts are written. */
export const VOLTA_EDITORIAL_IMAGES: readonly EditorialImage[] = Object.values(E);

/**
 * An editorial photo as an image block, captioned with its credit; when it was not imported, the
 * `fallback` product photo with its own caption (nothing when that is missing too).
 */
function shot(
    kit: DemoPostKit,
    editorial: EditorialImage,
    fallback: DemoPicture | null,
    fallbackCaption: string,
    size: PostImageSize = "medium",
): PostBlock[] {
    const picture = kit.editorial(editorial);
    if (picture) return image(picture, `${editorial.caption} (عکس: ${editorial.credit})`, size);
    return image(fallback, fallbackCaption, size);
}

/** A post's cover: the `editorial` photo, else `photo` of the model `find` names, else the first photo of `topic`. */
const cover = (find: string, topic: DemoTopic, editorial?: EditorialImage, photo = 0): DemoCover => ({
    find,
    topic,
    photo,
    ...(editorial ? { editorial } : {}),
});

/** The `index`-th photo of a product (`null` when the shop lacks the product or that photo). */
const photo = (product: DemoProduct | null, index: number): DemoPicture | null => product?.photos[index] ?? null;

/** Gallery tiles: one photo per entry, captioned with its label; missing products and photos are skipped. */
function tiles(entries: Array<[DemoProduct | null, number, string]>): { pictures: DemoPicture[]; captions: string[] } {
    const pictures: DemoPicture[] = [];
    const captions: string[] = [];
    for (const [product, index, caption] of entries) {
        const picture = photo(product, index);
        if (!picture) continue;
        pictures.push(picture);
        captions.push(caption);
    }
    return { pictures, captions };
}

/** A gallery built from {@link tiles}. */
function tileGallery(entries: Array<[DemoProduct | null, number, string]>, layout: "grid" | "carousel" = "grid"): PostBlock[] {
    const { pictures, captions } = tiles(entries);
    return gallery(pictures, layout, captions);
}

/** The ids of the products the shop has, in order. */
const ids = (...products: Array<DemoProduct | null>): number[] =>
    products.filter((product): product is DemoProduct => product !== null).map((product) => product.id);

/** A pick card with its note (nothing when the shop lacks the product). */
const card = (product: DemoProduct | null, note?: string, layout: "horizontal" | "compact" = "horizontal"): PostBlock[] =>
    productCard(product?.id, note, layout);

/**
 * The pinned buying guide: three mid-range phones Volta sells, compared on the specs of their own
 * product pages, with a pick card each, two models above and below, and the questions buyers ask.
 */
function phoneGuide(kit: DemoPostKit): PostBlock[] {
    const a56 = kit.find(M.galaxyA56);
    const note = kit.find(M.redmiNote15Pro5g);
    const x7 = kit.find(M.pocoX7Pro);
    const a57 = kit.find(M.galaxyA57);
    const x8 = kit.find(M.pocoX8Pro);
    const a36 = kit.find(M.galaxyA36);
    const charger = kit.find(M.samsung45w);
    return [
        p(
            "بازار گوشی میان‌ردهٔ ۱۴۰۵ شلوغ‌تر از همیشه است و فاصلهٔ مدل‌ها روی کاغذ کم شده؛ همه صفحهٔ ۱۲۰ هرتز دارند، همه دوربین اصلی ۵۰ مگاپیکسل یا بیشتر و همه باتری دست‌کم ۵۰۰۰ میلی‌آمپرساعتی. تفاوت واقعی جای دیگری است: در پردازنده، در مقاومت بدنه، در سرعت شارژ و در اینکه سازنده چند سال گوشی را به‌روز نگه می‌دارد. در این راهنما سه گوشی‌ای را که این روزها بیشترین سؤال را درباره‌شان می‌شنویم، با مشخصات همان نسخه‌هایی که ",
            a("در ولتا موجودند", kit.categoryLink("phone", "گوشی")),
            " کنار هم گذاشته‌ایم.",
        ),
        toc(),
        h2("سه گوشی، سه نوع خریدار"),
        p(
            b("گلکسی A56"),
            " برای کسی است که گوشی را سه چهار سال نگه می‌دارد و بدنهٔ محکم و نرم‌افزار مرتب می‌خواهد. ",
            b("ردمی نوت ۱۵ پرو 5G"),
            " برای کسی است که شارژ کم می‌آورد و دوربین پرجزئیات می‌خواهد. ",
            b("پوکو X7 پرو"),
            " برای کسی است که بازی می‌کند و حافظهٔ زیاد لازم دارد. هر سه در بازهٔ قیمتی نزدیکی‌اند، اما هر کدام برای یک ویژگی پول می‌گیرد.",
        ),
        h2("مشخصات در یک نگاه"),
        table(
            ["مشخصه", "Galaxy A56", "Redmi Note 15 Pro 5G", "Poco X7 Pro"],
            [
                ["تراشه", "Exynos 1580 (۴ نانومتری)", "Dimensity 7400 Ultra (۴ نانومتری)", "Dimensity 8400 Ultra (۴ نانومتری)"],
                ["صفحه‌نمایش", "۶٫۷ اینچ Super AMOLED، ۱۲۰ هرتز", "۶٫۸۳ اینچ AMOLED، ۱۲۰ هرتز", "۶٫۶۷ اینچ AMOLED، ۱۲۰ هرتز"],
                ["روشنایی بیشینه", "۱۹۰۰ نیت", "۳۲۰۰ نیت", "۳۲۰۰ نیت"],
                ["دوربین اصلی", "۵۰ مگاپیکسل با OIS", "۲۰۰ مگاپیکسل با OIS", "۵۰ مگاپیکسل با OIS"],
                ["دوربین فوق‌عریض", "۱۲ مگاپیکسل", "۸ مگاپیکسل", "۸ مگاپیکسل"],
                ["باتری", "۵۰۰۰ mAh", "۶۵۸۰ mAh", "۶۰۰۰ mAh"],
                ["شارژ باسیم", "۴۵ وات", "۴۵ وات", "۹۰ وات"],
                ["مقاومت", "IP67", "IP68 و IP69K", "IP68"],
                ["حافظه و رم این نسخه", "۱۲۸ گیگ / ۸ گیگ", "۲۵۶ گیگ / ۱۲ گیگ", "۵۱۲ گیگ / ۱۲ گیگ"],
                ["وزن", "۱۹۸ گرم", "۲۱۰ گرم", "۱۹۵ تا ۱۹۸ گرم"],
            ],
        ),
        p(
            "هیچ‌کدام از این سه گوشی شیار کارت حافظه ندارند؛ پس حافظه‌ای را که امروز انتخاب می‌کنید، تا آخر عمر گوشی همراهتان است. هیچ‌کدام هم دوربین تله‌فوتو ندارند و زوم در هر سه دیجیتال است.",
        ),
        ...tileGallery([
            [a56, 2, "Galaxy A56"],
            [note, 2, "Redmi Note 15 Pro 5G"],
            [x7, 2, "Poco X7 Pro"],
        ]),
        h2("گلکسی A56: گوشی‌ای برای چند سال"),
        p(
            "نقطهٔ قوت A56 در جاهایی است که در برگهٔ مشخصات کمتر به چشم می‌آید. قاب جلو و پشت شیشهٔ Gorilla Glass Victus+ است و فریم کناری آلومینیومی؛ گواهی IP67 هم یعنی گرد و غبار و غوطه‌ور شدن کوتاه در آب تا عمق یک متر را تحمل می‌کند. سامسونگ برای این نسل از سری A شش سال به‌روزرسانی سیستم‌عامل و امنیتی وعده داده است؛ گوشی‌ای که امروز با Android 15 می‌خرید، تا سال‌ها اپلیکیشن‌های بانکی و پیام‌رسان‌ها را بی‌دردسر اجرا می‌کند.",
        ),
        p(
            "دوربین اصلی ۵۰ مگاپیکسلی لرزشگیر اپتیکال دارد و فیلم 4K با ۳۰ فریم می‌گیرد. رنگ‌ها کمی شاد و پرانرژی‌اند، همان سلیقهٔ همیشگی سامسونگ. جای کوتاه آمدن، سرعت شارژ است: ۴۵ وات فقط با شارژر سازگار با PPS و کابل ۵ آمپری به دست می‌آید و در جعبه هم شارژری نیست.",
        ),
        ...shot(kit, E.a56Stand, photo(a56, 1), "گلکسی A56؛ قاب پشت شیشه‌ای و سه دوربین"),
        ...card(a56, "بدنهٔ شیشه و آلومینیوم، IP67 و شش سال به‌روزرسانی؛ انتخاب کم‌ریسک برای چند سال."),
        h2("ردمی نوت ۱۵ پرو 5G: باتری بزرگ، بدنهٔ سخت‌جان"),
        p(
            "باتری ۶۵۸۰ میلی‌آمپرساعتی بزرگ‌ترین باتری این مقایسه است و برای کسی که صبح زود از خانه بیرون می‌رود و تا شب مسیریاب و تماس تصویری دارد، تفاوت را حس می‌کند. شیائومی برای بدنه هم سنگ تمام گذاشته: گواهی IP68 و IP69K، شیشهٔ Gorilla Glass Victus 2 روی صفحه و به گفتهٔ سازنده مقاومت در برابر سقوط از ارتفاع ۲٫۵ متر. قاب پشت پلاستیکی است و همین، وزن ۲۱۰ گرمی را کمی قابل‌تحمل‌تر می‌کند.",
        ),
        p(
            "دوربین ۲۰۰ مگاپیکسلی با سنسور ۱/۱٫۴ اینچی در نور روز جزئیات زیادی ثبت می‌کند و برای برش دادن عکس، دست شما را باز می‌گذارد. در تاریکی، لرزشگیر اپتیکال کمک می‌کند، اما معجزه نکنید؛ این هنوز یک گوشی میان‌رده است. پردازندهٔ Dimensity 7400 Ultra برای کارهای روزمره و بازی‌های سبک تا متوسط کافی است، اما بازی‌های سنگین را با تنظیمات پایین‌تر اجرا می‌کند.",
        ),
        ...image(photo(note, 1), "ردمی نوت ۱۵ پرو 5G", "medium"),
        ...card(note, "بزرگ‌ترین باتری و مقاوم‌ترین بدنهٔ این فهرست؛ برای روزهای طولانی بیرون از خانه."),
        h2("پوکو X7 پرو: برای بازی و حافظهٔ زیاد"),
        p(
            "پوکو X7 پرو قوی‌ترین تراشهٔ این مقایسه را دارد: Dimensity 8400 Ultra. اگر بازی‌های سنگین آنلاین بازی می‌کنید یا ویدیو را روی گوشی تدوین می‌کنید، این تفاوت را از روز اول می‌بینید. شارژ ۹۰ واتی هم سریع‌ترین شارژ این فهرست است، به شرطی که شارژر مخصوص شیائومی داشته باشید؛ با شارژرهای عمومی PD، گوشی کندتر پر می‌شود. نسخهٔ موجود در ولتا ۵۱۲ گیگابایت حافظه و ۱۲ گیگابایت رم دارد؛ برای کسی که فیلم و بازی زیادی روی گوشی نگه می‌دارد، ارزش واقعی همین‌جاست.",
        ),
        p(
            "در مقابل، دوربین فوق‌عریض ۸ مگاپیکسلی ضعیف‌ترین بخش گوشی است و قاب پشت پلاستیکی یا چرم مصنوعی است، نه شیشه. اگر بیشتر عکاسی می‌کنید تا بازی، یکی از دو گزینهٔ دیگر را جدی‌تر بگیرید.",
        ),
        ...card(x7, "قوی‌ترین پردازنده و شارژ ۹۰ وات؛ برای گیمرها و کسی که حافظهٔ زیاد می‌خواهد."),
        callout(
            "tip",
            "شارژر را هم حساب کنید",
            p(
                "جعبهٔ گلکسی A56 شارژر ندارد. برای رسیدن به سرعت ۴۵ وات، شارژری لازم است که از PPS پشتیبانی کند و کابلی که جریان ۵ آمپر را تحمل کند؛ شارژر ۴۵ وات خود سامسونگ با کابل همراهش همین ترکیب است.",
            ),
        ),
        ...card(charger, undefined, "compact"),
        h2("اگر بودجه کمی بالاتر یا پایین‌تر است"),
        ul(
            [
                b("گلکسی A57: "),
                "نسل تازه‌تر A56 با تراشهٔ Exynos 1680، گواهی IP68، Android 16 در زمان عرضه و وزن سبک‌تر ۱۷۹ گرم. اگر اختلاف قیمت برایتان مهم نیست، این مدل را به A56 ترجیح دهید.",
            ],
            [
                b("پوکو X8 پرو: "),
                "جانشین X7 پرو با Dimensity 8500 Ultra، باتری ۶۵۰۰ میلی‌آمپرساعتی، شارژ ۱۰۰ وات و گواهی IP68؛ بیشتر از قبل برای بازی ساخته شده است.",
            ],
            [
                b("گلکسی A36: "),
                "پایین‌تر از A56، با Snapdragon 6 Gen 3 و فریم پلاستیکی؛ همان صفحه‌نمایش ۶٫۷ اینچی ۱۲۰ هرتز و باتری ۵۰۰۰ میلی‌آمپرساعتی را دارد. نسخهٔ موجود ما شارژر ۴۵ وات را هم در بسته دارد.",
            ],
        ),
        ...shot(kit, E.pocoX8, null, ""),
        ...productGrid(ids(a57, x8, a36), "یک پله بالاتر یا پایین‌تر", 3),
        callout(
            "warning",
            "پیش از پرداخت",
            p(
                "هر گوشی ولتا با گارانتی ۱۸ ماههٔ معتبر و رجیستری‌شده تحویل می‌شود. اگر از جای دیگری می‌خرید، شناسهٔ IMEI را پیش از پرداخت در سامانهٔ همتا بررسی کنید تا گوشی بعد از چند روز آنتن را از دست ندهد.",
            ),
        ),
        h2("پرسش‌های پرتکرار"),
        h3("حافظهٔ ۱۲۸ گیگابایت کافی است؟"),
        p(
            "برای کسی که عکس‌ها را مرتب به فضای ابری یا لپ‌تاپ منتقل می‌کند، بله. اما پیام‌رسان‌ها با گذشت زمان چند ده گیگابایت فایل جمع می‌کنند و هیچ‌کدام از این گوشی‌ها کارت حافظه نمی‌پذیرند. اگر عادت به پاک کردن ندارید، نسخهٔ ۲۵۶ گیگابایتی را بگیرید.",
        ),
        h3("با گواهی IP68 می‌شود زیر آب عکس گرفت؟"),
        p(
            "گواهی IP یعنی گوشی در آزمون آزمایشگاهی با آب شیرین و برای مدت محدود سالم مانده است. افتادن در آب یا باران را تحمل می‌کند، اما آب دریا، آب داغ و استخر کلردار چیز دیگری است و آسیب ناشی از آب معمولاً شامل گارانتی نمی‌شود.",
        ),
        h3("برای بازی کدام بهتر است؟"),
        p(
            "پوکو X7 پرو، با فاصله. اگر بازی برایتان در اولویت است و بودجه اجازه می‌دهد، پوکو X8 پرو را هم ببینید. A56 و نوت ۱۵ پرو برای بازی‌های سبک و متوسط کافی‌اند.",
        ),
        hr(),
        p(
            "قیمت و موجودی کارت‌های این صفحه مستقیم از فروشگاه خوانده می‌شود. اگر بین دو مدل مردد ماندید، ",
            a("راهنمای انتخاب شارژر", kit.post("how-to-choose-a-charger")),
            " را هم بخوانید یا از پشتیبانی ولتا بپرسید.",
        ),
        ...button("دیدن همهٔ گوشی‌ها", kit.categoryLink("phone", "گوشی")),
        ...button(
            "مقایسهٔ پرچم‌داران: آیفون ۱۷ پرو مکس و گلکسی S26 اولترا",
            kit.post("iphone-17-pro-max-vs-galaxy-s26-ultra"),
            "secondary",
        ),
    ];
}

/** The two flagships Volta sells side by side: iPhone 17 Pro Max and Galaxy S26 Ultra. */
function flagshipComparison(kit: DemoPostKit): PostBlock[] {
    const iphone = kit.find(M.iphone17ProMax);
    const galaxy = kit.find(M.galaxyS26Ultra);
    return [
        p(
            "آیفون ۱۷ پرو مکس و گلکسی S26 اولترا گران‌ترین گوشی‌های ویترین ولتا هستند و تقریباً هر هفته کسی از ما می‌پرسد کدام را بخرد. هر دو صفحهٔ ۶٫۹ اینچی، بدنهٔ مقاوم IP68 و دوربین‌هایی دارند که در بیشتر شرایط از دوربین‌های جیبی بهترند؛ برای همین جواب درست به عادت‌های شما برمی‌گردد، نه به عددهای برگهٔ مشخصات. در این مقایسه همان نسخه‌هایی را کنار هم گذاشته‌ایم که در فروشگاه موجودند.",
        ),
        callout(
            "tip",
            "جواب کوتاه",
            ul(
                [b("آیفون ۱۷ پرو مکس "), "اگر ویدیو می‌سازید، مک یا آیپد دارید و گوشی را چند سال نگه می‌دارید."],
                [b("گلکسی S26 اولترا "), "اگر زوم دور، قلم، دو سیم‌کارت فیزیکی و شارژ سریع‌تر برایتان مهم است."],
            ),
        ),
        toc(),
        h2("مشخصات کنار هم"),
        table(
            ["مشخصه", "iPhone 17 Pro Max", "Galaxy S26 Ultra"],
            [
                ["تراشه", "Apple A19 Pro (۳ نانومتری)", "Snapdragon 8 Elite Gen 5"],
                ["صفحه‌نمایش", "۶٫۹ اینچ OLED، ۱۲۰ هرتز، ۳۰۰۰ نیت", "۶٫۹ اینچ Dynamic AMOLED 2X، ۱۲۰ هرتز، ۲۶۰۰ نیت"],
                ["دوربین اصلی", "۴۸ مگاپیکسل، سنسور ۱/۱٫۲۸ اینچ", "۲۰۰ مگاپیکسل، سنسور ۱/۱٫۳ اینچ"],
                ["تله‌فوتو", "۴۸ مگاپیکسل، فاصلهٔ کانونی ۱۰۰ میلی‌متر", "۱۰ مگاپیکسل (۳ برابر) و پریسکوپ ۵۰ مگاپیکسل (۱۱۱ میلی‌متر)"],
                ["فوق‌عریض", "۴۸ مگاپیکسل", "۵۰ مگاپیکسل"],
                ["فیلم‌برداری", "4K تا ۱۲۰ فریم، Dolby Vision", "8K تا ۳۰ فریم، 4K تا ۱۲۰ فریم"],
                ["باتری و شارژ", "۴۸۲۳ mAh، ۳۰ وات، بی‌سیم", "۵۰۰۰ mAh، ۶۰ وات، بی‌سیم"],
                ["سیم‌کارت", "یک نانو و eSIM", "دو نانو"],
                ["قلم", "ندارد", "S Pen داخل بدنه"],
                ["وزن", "۲۳۳ گرم", "۲۱۴ گرم"],
            ],
        ),
        h2("طراحی و حس در دست"),
        p(
            "تفاوت ۱۹ گرمی وزن روی کاغذ کوچک است، اما در دست حس می‌شود؛ آیفون ۱۷ پرو مکس با ۲۳۳ گرم از سنگین‌ترین گوشی‌های بازار است. S26 اولترا قاب جلو از Gorilla Armor 2 دارد که بازتاب نور را کم می‌کند و فریم آلومینیومی. هر دو گواهی IP68 دارند؛ اپل آزمون خود را تا عمق ۶ متر و سامسونگ تا ۱٫۵ متر اعلام کرده است. اگر گوشی را بیشتر با یک دست استفاده می‌کنید، پیش از خرید هر دو را در دست بگیرید.",
        ),
        ...shot(kit, E.iphoneHand, null, ""),
        ...shot(kit, E.s26Back, photo(galaxy, 1), "گلکسی S26 اولترا با قلم S Pen"),
        h2("دوربین: زوم یا ویدیو؟"),
        p(
            "اینجا دو فلسفهٔ متفاوت روبه‌روی هم‌اند. سامسونگ چهار دوربین پشتی گذاشته که دوتایشان برای زوم‌اند: یک تله‌فوتوی ۳ برابر برای پرتره و یک پریسکوپ ۵۰ مگاپیکسلی با فاصلهٔ کانونی ۱۱۱ میلی‌متر برای سوژه‌های دور، از صحنهٔ کنسرت تا جزئیات یک بنای تاریخی. اپل سه دوربین ۴۸ مگاپیکسلی دارد و تله‌فوتوی آن با فاصلهٔ کانونی ۱۰۰ میلی‌متر، در عمل به پریسکوپ سامسونگ نزدیک است.",
        ),
        p(
            "در ویدیو، آیفون هنوز معیار بازار است: فیلم 4K با ۱۲۰ فریم، Dolby Vision و هماهنگی رنگ میان دوربین‌ها هنگام زوم کردن. S26 اولترا 8K هم ضبط می‌کند، اما برای بیشتر کاربران 4K کافی است و فایل 8K حافظه را سریع پر می‌کند. اگر برای اینستاگرام و یوتیوب محتوا می‌سازید، کفهٔ ترازو به سمت آیفون می‌رود؛ اگر عکاس سفرید و زیاد زوم می‌کنید، به سمت گلکسی.",
        ),
        ...card(iphone, "برای فیلم‌برداری و کاربران مک و آیپد؛ تله‌فوتوی ۴۸ مگاپیکسلی و Dolby Vision."),
        h2("باتری و شارژ"),
        p(
            "روی کاغذ گلکسی با ۵۰۰۰ میلی‌آمپرساعت جلوتر است، اما مدیریت مصرف iOS فاصله را کم می‌کند و هر دو گوشی با استفادهٔ سنگین یک روز کامل دوام می‌آورند. تفاوت اصلی در سرعت شارژ است: S26 اولترا با شارژر ۶۰ وات و آیفون با ۳۰ وات. هر دو شارژ بی‌سیم و شارژ معکوس دارند و هیچ‌کدام شارژر در جعبه ندارند؛ پیش از خرید ",
            a("راهنمای انتخاب شارژر", kit.post("how-to-choose-a-charger")),
            " را ببینید.",
        ),
        ...card(galaxy, "برای زوم دور، قلم S Pen و دو سیم‌کارت فیزیکی؛ شارژ ۶۰ وات."),
        h2("قلم، نرم‌افزار و اکوسیستم"),
        p(
            "S Pen هنوز تنها قلم داخلی در یک گوشی پرچم‌دار است؛ برای یادداشت سریع روی صفحهٔ خاموش، امضای قرارداد یا ویرایش دقیق عکس، کسانی که به آن عادت کرده‌اند به‌سختی کنارش می‌گذارند. در طرف مقابل، اگر مک‌بوک، ایرپاد یا اپل واچ دارید، آیفون تجربه‌ای یکپارچه می‌دهد: کپی در گوشی و چسباندن در لپ‌تاپ، جابه‌جایی خودکار هدفون و پشتیبان‌گیری بی‌دردسر.",
        ),
        ...shot(kit, E.s26Privacy, null, ""),
        ...tileGallery([
            [iphone, 2, "iPhone 17 Pro Max"],
            [galaxy, 2, "Galaxy S26 Ultra"],
        ]),
        h2("نکته‌هایی که فقط در ایران مهم است"),
        ul(
            [
                b("سیم‌کارت دوم: "),
                "نسخهٔ موجود آیفون ۱۷ پرو مکس فقط یک جای سیم‌کارت فیزیکی دارد و خط دوم باید eSIM باشد. اگر دو خط فیزیکی دارید، پیش از خرید از اپراتورتان دربارهٔ eSIM بپرسید؛ گلکسی S26 اولترا دو جای نانوسیم دارد.",
            ],
            [
                b("رجیستری: "),
                "آیفون‌های ولتا «نات‌اکتیو» و با گارانتی ۱۸ ماهه عرضه می‌شوند، یعنی پیش از شما فعال نشده‌اند. شناسهٔ IMEI هر گوشی را می‌توانید در سامانهٔ همتا بررسی کنید.",
            ],
            [
                b("زبان فارسی: "),
                "هر دو رابط کاربری و صفحه‌کلید فارسی دارند؛ نسخهٔ ویتنام گلکسی هم فارسی را در فهرست زبان‌هایش دارد.",
            ],
        ),
        quote("بهترین پرچم‌دار آن است که لازم نباشد عادت‌هایتان را به خاطرش عوض کنید.", "تیم پشتیبانی ولتا"),
        h2("جمع‌بندی"),
        p(
            "اگر از آیفون می‌آیید و از آن راضی هستید، ۱۷ پرو مکس انتخاب بی‌دردسرتری است و ارزش آن هنگام فروش دوباره هم بهتر می‌ماند. اگر از اندروید می‌آیید، زوم و قلم برایتان مهم است یا دو خط فیزیکی دارید، S26 اولترا ناامیدتان نمی‌کند. هر کدام را انتخاب کنید، یک محافظ صفحه و قاب خوب را از روز اول فراموش نکنید؛ تعمیر صفحهٔ این گوشی‌ها گران است.",
        ),
        p("اگر بودجه‌تان به پرچم‌دار نمی‌رسد، ", a("راهنمای خرید گوشی میان‌رده", kit.post("phone-buying-guide-1405")), " را ببینید."),
    ];
}

/** Battery habits and settings, with the two diagnostic codes that are real on Android phones. */
function batteryTips(kit: DemoPostKit): PostBlock[] {
    const x8 = kit.find(M.pocoX8Pro);
    const charger = kit.find(M.samsung25w);
    const bank = kit.find(M.qcy10k);
    return [
        p(
            "باتری گوشی‌های امروز بزرگ‌تر از همیشه است؛ پوکو X8 پرو ۶۵۰۰ و ردمی نوت ۱۵ پرو 5G حتی ۶۵۸۰ میلی‌آمپرساعت ظرفیت دارند. با این حال هنوز بیشترین مراجعهٔ مشتریان به پشتیبانی ولتا دربارهٔ شارژی است که تا عصر تمام می‌شود. خبر خوب این است که بیشتر وقت‌ها مشکل از خود باتری نیست و با چند تنظیم ساده حل می‌شود. این نوشته دو بخش دارد: کارهایی که شارژ روزانه را بیشتر می‌کند و کارهایی که عمر باتری را در سال‌های بعد حفظ می‌کند.",
        ),
        toc(),
        h2("اول ببینید چه چیزی شارژ را می‌خورد"),
        p(
            "در تنظیمات، بخش «باتری» فهرست برنامه‌ها را به ترتیب مصرف نشان می‌دهد. اگر برنامه‌ای که کمتر از آن استفاده می‌کنید بالای فهرست است، مشکل همان‌جاست. در بیشتر گوشی‌های اندرویدی، این کد را در صفحهٔ شماره‌گیر بزنید تا منوی «اطلاعات آزمایشی» باز شود و دما و وضعیت باتری را ببینید:",
        ),
        codeBlock(null, "*#*#4636#*#*"),
        p(
            "در گوشی‌های سامسونگ، این کد وضعیت و ولتاژ باتری را نشان می‌دهد. اگر سازندهٔ گوشی‌تان آن را غیرفعال کرده باشد، اتفاقی نمی‌افتد و آسیبی هم نمی‌رسد:",
        ),
        codeBlock(null, "*#0228#"),
        p("در آیفون، مسیر «تنظیمات › باتری › سلامت باتری و شارژ» درصد ظرفیت باقی‌مانده را نسبت به روز اول نشان می‌دهد."),
        ...shot(kit, E.batterySettings, null, ""),
        h2("هفت تنظیم برای شارژ بیشتر در طول روز"),
        ol(
            [
                b("روشنایی خودکار را روشن بگذارید. "),
                "صفحه‌نمایش پرمصرف‌ترین بخش گوشی است و حسگر نور بهتر از دست شما آن را تنظیم می‌کند.",
            ],
            [b("حالت تیره را امتحان کنید. "), "روی صفحه‌های OLED و AMOLED، پیکسل سیاه تقریباً برقی مصرف نمی‌کند."],
            [b("نرخ نوسازی را تطبیقی کنید. "), "صفحهٔ ۱۲۰ هرتز روان است، اما حالت تطبیقی در صفحه‌های ثابت فرکانس را پایین می‌آورد."],
            [b("موقعیت مکانی را «فقط هنگام استفاده» بدهید. "), "دسترسی همیشگی به موقعیت، باتری را بی‌صدا خالی می‌کند."],
            [b("اعلان‌های بی‌فایده را ببندید. "), "هر اعلان یعنی روشن شدن صفحه و بیدار شدن پردازنده."],
            [
                b("در آنتن ضعیف وای‌فای را ترجیح دهید. "),
                "گوشی برای نگه داشتن سیگنال ضعیف موبایل انرژی زیادی صرف می‌کند؛ در زیرزمین یا مترو این اثر چشمگیر است.",
            ],
            [
                b("5G را در جای بی‌پوشش خاموش کنید. "),
                "جایی که پوشش 5G ناپایدار است، جابه‌جا شدن مداوم میان شبکه‌ها مصرف را بالا می‌برد.",
            ],
        ),
        ...shot(kit, E.pocoCharging, photo(x8, 1), "پوکو X8 پرو با باتری ۶۵۰۰ میلی‌آمپرساعتی"),
        h2("سه عادت برای عمر بیشتر باتری"),
        p(
            "باتری لیتیومی با هر چرخهٔ شارژ کمی فرسوده می‌شود، اما سرعت این فرسودگی دست خود شماست. سه عامل بیشترین اثر را دارند: گرما، ماندن طولانی در صد درصد و خالی شدن کامل.",
        ),
        ul(
            [
                b("سقف ۸۰ درصد: "),
                "سامسونگ در تنظیمات باتری گزینهٔ «محافظت از باتری» با سقف ۸۰ درصد دارد و آیفون‌های تازه هم همین گزینه را دارند. اگر گوشی شب‌ها به شارژ است، روشنش کنید.",
            ],
            [b("دوری از گرما: "), "شارژ زیر آفتاب پشت شیشهٔ ماشین، زیر بالش یا هنگام بازی سنگین، بزرگ‌ترین دشمن سلامت باتری است."],
            [
                b("زیر ۲۰ درصد نروید: "),
                "خالی شدن کامل برای باتری‌های امروزی مفید نیست؛ این توصیه مال باتری‌های نیکل‌کادمیوم قدیمی بود.",
            ],
        ),
        callout(
            "warning",
            "شارژر بی‌نام، باتری را پیر می‌کند",
            p(
                "شارژر و کابل بی‌کیفیت ممکن است ولتاژ ناپایدار بدهد و به‌مرور به باتری و مدار شارژ آسیب بزند. شارژری بخرید که توان و استانداردش (مثلاً PD) روی بدنه نوشته شده و گارانتی دارد.",
            ),
        ),
        ...card(charger, "شارژر ۲۵ وات سامسونگ با استاندارد PD 3.0؛ ساده، سبک و مطمئن.", "compact"),
        h2("سه باور غلط"),
        ul(
            [
                b("«شارژ شبانه باتری را خراب می‌کند.» "),
                "گوشی‌های امروزی پس از پر شدن شارژ را قطع می‌کنند و با شارژ بهینه، صد درصد را به ساعت بیدار شدن شما موکول می‌کنند.",
            ],
            [
                b("«بستن برنامه‌ها شارژ را نگه می‌دارد.» "),
                "باز کردن دوبارهٔ برنامه از ادامه دادن آن پرهزینه‌تر است؛ فقط برنامه‌ای را ببندید که گیر کرده است.",
            ],
            [
                b("«شارژر قوی‌تر گوشی را می‌سوزاند.» "),
                "گوشی فقط به اندازه‌ای که پشتیبانی می‌کند توان می‌گیرد؛ شارژر ۴۵ وات به گوشی ۲۵ واتی آسیبی نمی‌زند.",
            ],
        ),
        h2("کی وقت تعویض باتری است؟"),
        p(
            "اگر سلامت باتری زیر ۸۰ درصد آمده، گوشی با ۱۵ یا ۲۰ درصد شارژ ناگهان خاموش می‌شود، یا بدنه هنگام شارژ داغ و برآمده شده، تعویض را عقب نیندازید. باتری باد کرده خطرناک است؛ آن را شارژ نکنید و به تعمیرکار مجاز بسپارید.",
        ),
        p(
            "برای روزهای طولانی، یک پاوربانک سبک بهترین بیمه است. اگر نمی‌دانید چه ظرفیتی لازم دارید، ",
            a("مقایسهٔ پاوربانک ۱۰ هزار و ۲۰ هزار", kit.post("powerbank-10000-vs-20000")),
            " را بخوانید.",
        ),
        ...card(bank, "پاوربانک ۱۰ هزار و ۲۲٫۵ واتی، ۲۵۰ گرم؛ کوچک‌ترین همراه برای روزهای بیرون از خانه."),
    ];
}

/** Watts, PD and cables, on the chargers Volta sells (each phone's own charging power from its page). */
function chargerGuide(kit: DemoPostKit): PostBlock[] {
    const apple = kit.find(M.apple20w);
    const anker20 = kit.find(M.anker20w);
    const samsung25 = kit.find(M.samsung25w);
    const samsung45 = kit.find(M.samsung45w);
    const anker45 = kit.find(M.anker45w);
    const cable = kit.find(M.ankerCable);
    return [
        p(
            "جعبهٔ تقریباً هیچ گوشی تازه‌ای شارژر ندارد و همین، خرید شارژر را به سؤالی تبدیل کرده که هر روز در پشتیبانی ولتا می‌شنویم: چند وات بخرم؟ PD یعنی چه؟ کابل هم مهم است؟ جواب کوتاه این است که شارژر را باید از روی گوشی انتخاب کنید، نه از روی عدد بزرگ‌تر. جواب بلند را با مثال همان شارژرها و گوشی‌هایی که در فروشگاه داریم، در ادامه می‌خوانید.",
        ),
        toc(),
        h2("گوشی شما چند وات می‌گیرد؟"),
        p(
            "وات نشان می‌دهد شارژر در هر لحظه چقدر انرژی می‌تواند بدهد، اما گوشی فقط به اندازه‌ای که خودش پشتیبانی می‌کند می‌گیرد. شارژر ۴۵ واتی به گوشی‌ای که ۲۵ وات می‌پذیرد آسیبی نمی‌زند، فقط سریع‌ترش هم نمی‌کند. توان شارژ چند گوشی پرفروش ولتا، طبق صفحهٔ محصولشان:",
        ),
        ul(
            [b("آیفون ۱۷ پرو مکس: "), "۳۰ وات؛ هر شارژر PD بیست واتی یا بیشتر، آن را سریع شارژ می‌کند."],
            [b("گلکسی A56 و A57: "), "۴۵ وات، به شرط شارژر PPS و کابل ۵ آمپری."],
            [b("گلکسی S26 اولترا: "), "۶۰ وات."],
            [b("ردمی نوت ۱۵ پرو 5G: "), "۴۵ وات."],
            [b("پوکو X7 پرو: "), "۹۰ وات، فقط با شارژر مخصوص شیائومی؛ با شارژرهای عمومی کندتر پر می‌شود."],
        ),
        ...shot(kit, E.fastCharging, null, ""),
        h2("PD، PPS و QC به زبان ساده"),
        p(
            "این‌ها زبان‌هایی‌اند که شارژر و گوشی با آن دربارهٔ ولتاژ و جریان توافق می‌کنند. ",
            b("USB Power Delivery"),
            " یا PD استاندارد عمومی درگاه USB-C است و آیفون، گلکسی و بیشتر لپ‌تاپ‌ها با آن کار می‌کنند. ",
            b("PPS"),
            " بخشی از PD 3.0 است که ولتاژ را قدم‌به‌قدم تنظیم می‌کند و شارژ فوق‌سریع سامسونگ به آن نیاز دارد. ",
            b("Quick Charge"),
            " یا QC فناوری کوالکام است که در برخی گوشی‌ها و پاوربانک‌ها دیده می‌شود. اگر شک دارید، شارژری بخرید که PD داشته باشد؛ تقریباً با همه‌چیز سازگار است.",
        ),
        h2("پنج شارژر، کنار هم"),
        table(
            ["مشخصه", "Apple 20W", "Anker A2149", "Samsung EP-T2510", "Anker A121D"],
            [
                ["توان", "۲۰ وات", "۲۰ وات", "۲۵ وات", "۴۵ وات"],
                ["درگاه", "یک USB-C", "یک USB-C", "یک USB-C", "یک USB-C"],
                ["استاندارد", "PD", "PD", "PD 3.0", "PD، شارژ لپ‌تاپ"],
                ["وزن", "حدود ۸۰ گرم", "۴۵ گرم", "۵۲ گرم", "۷۵ گرم"],
                ["مناسب برای", "آیفون", "آیفون و گوشی‌های کم‌مصرف", "گلکسی و بیشتر اندرویدی‌ها", "گوشی، تبلت و لپ‌تاپ سبک"],
            ],
        ),
        p(
            "شارژر ۴۵ وات خود سامسونگ (EP-T4511) هم در این فهرست جای دارد، با یک تفاوت مهم: کابل USB-C یک متر و هشتاد سانتی‌متری‌اش در بسته است، همان کابلی که برای رسیدن به ۴۵ وات لازم دارید.",
        ),
        ...card(samsung25, "برای گلکسی‌های سری A و بیشتر گوشی‌های اندرویدی؛ PD 3.0 و ۵۲ گرم.", "compact"),
        ...card(samsung45, "برای A56، A57 و پرچم‌داران سامسونگ؛ با کابل ۵ آمپری در بسته."),
        h2("شارژر GaN چه فرقی دارد؟"),
        p(
            "شارژرهای GaN با نیمه‌رسانای نیترید گالیم ساخته می‌شوند و در اندازهٔ کوچک‌تر توان بیشتری می‌دهند و کمتر داغ می‌شوند. انکر A121D نمونه‌اش است: ۴۵ وات در ۷۵ گرم، با یک نمایشگر کوچک که توان لحظه‌ای را نشان می‌دهد و می‌تواند لپ‌تاپ‌های سبک را هم شارژ کند. اگر زیاد سفر می‌کنید و می‌خواهید یک شارژر برای گوشی و لپ‌تاپ ببرید، هزینهٔ بیشترش را دارد.",
        ),
        ...image(photo(anker45, 1), "شارژر ۴۵ وات انکر با نمایشگر توان", "medium"),
        ...card(anker45, "GaN، ۴۵ وات و نمایشگر توان؛ یک شارژر برای گوشی و لپ‌تاپ سبک."),
        ...shot(kit, E.s24Charging, null, ""),
        h2("کابل را دست‌کم نگیرید"),
        p(
            "کابل هم باید جریان را تحمل کند. کابل‌های معمولی USB-C به USB-C تا ۳ آمپر (۶۰ وات) را می‌برند و برای بیشتر گوشی‌ها کافی‌اند؛ برای ۴۵ وات سامسونگ و هر چیز بالای ۶۰ وات، کابل ۵ آمپری لازم است. کابل ارزان و نازک ممکن است شارژ سریع را عملاً غیرفعال کند یا هنگام شارژ داغ شود. اگر هنوز کابل USB-A دارید، با شارژر USB-C جور نمی‌شود و مبدل گذاشتن میانشان شارژ سریع را از بین می‌برد.",
        ),
        ...card(cable, "کابل USB-C به USB-C انکر با روکش کنفی، یک متر.", "compact"),
        callout(
            "tip",
            "خلاصه برای عجله‌ای‌ها",
            ol(
                "توان شارژ گوشی‌تان را از صفحهٔ محصول پیدا کنید.",
                "شارژری با PD و توانی برابر یا کمی بیشتر بخرید؛ برای سامسونگ‌های ۴۵ واتی، PPS را هم چک کنید.",
                "کابلی بگیرید که توانش با شارژر جور باشد.",
            ),
        ),
        h2("اشتباه‌های رایج"),
        ul(
            "خرید شارژر خیلی ارزان با برچسب «اورجینال» از فروشنده‌ای که فاکتور و گارانتی نمی‌دهد.",
            "شارژ گوشی زیر بالش یا روی تخت، جایی که گرما بیرون نمی‌رود.",
            "انتظار ۹۰ وات از گوشی شیائومی با یک شارژر عمومی؛ شارژ فوق‌سریع شیائومی شارژر خودش را می‌خواهد.",
        ),
        ...productGrid(ids(apple, anker20, samsung25, anker45), "شارژرهای این راهنما", 4),
        p(
            "همهٔ شارژرهای ولتا اصل و دارای گارانتی‌اند. اگر نگران سلامت باتری هم هستید، ",
            a("ترفندهای بیشتر ماندن شارژ", kit.post("phone-battery-tips")),
            " را از دست ندهید.",
        ),
        ...button("دیدن شارژرها و کابل‌ها", kit.categoryLink("charger", "شارژر")),
    ];
}

/** Earbuds for sport, compared on the IP ratings and battery figures of their product pages. */
function sportHeadphones(kit: DemoPostKit): PostBlock[] {
    const pro3 = kit.find(M.airpodsPro3);
    const buds = kit.find(M.budsPro3);
    const liberty = kit.find(M.liberty5);
    const p30i = kit.find(M.soundcoreP30i);
    const active = kit.find(M.redmiBuds6Active);
    const c2 = kit.find(M.qcyC2);
    const u2i = kit.find(M.ankerU2i);
    return [
        p(
            "هدفون ورزشی باید سه کار را خوب انجام دهد: در گوش بماند، عرق و باران را تحمل کند و وسط تمرین خاموش نشود. کیفیت صدا مهم است، اما اگر هدفون هنگام دویدن از گوش بیفتد، بهترین صدای دنیا هم کمکی نمی‌کند. در این راهنما هدفون‌هایی از ویترین ولتا را که برای باشگاه و دویدن مناسب‌اند، با عددهای همان صفحهٔ محصولشان مقایسه کرده‌ایم.",
        ),
        toc(),
        h2("رتبهٔ IP را درست بخوانید"),
        p(
            "رقم دوم رتبهٔ IP مقاومت در برابر آب را نشان می‌دهد. ",
            b("IPX4"),
            " یعنی پاشش آب و عرق را تحمل می‌کند و برای باشگاه کافی است. ",
            b("IP54 و IP55"),
            " یک قدم بالاترند و گرد و غبار را هم حساب می‌کنند. ",
            b("IP57"),
            " یعنی غوطه‌ور شدن کوتاه در آب شیرین را هم تحمل کرده است. هیچ‌کدام از این‌ها برای شنا ساخته نشده‌اند و آب شور و کلر، داستان دیگری است.",
        ),
        h2("چهار ایرباد با حذف نویز"),
        table(
            ["مشخصه", "AirPods Pro 3", "Galaxy Buds3 Pro", "Soundcore Liberty 5", "Soundcore P30i"],
            [
                ["مقاومت", "IP57", "IP57", "IP55", "IP54"],
                [
                    "پخش با یک شارژ",
                    "تا ۱۰ ساعت",
                    "۶ ساعت با ANC، ۷ بدون آن",
                    "۸ ساعت با ANC، ۱۲ بدون آن",
                    "۷ ساعت با ANC، ۱۰ بدون آن",
                ],
                ["با قاب شارژ", "تا ۲۴ ساعت", "-", "تا ۴۸ ساعت", "تا ۴۵ ساعت"],
                ["ویژگی ورزشی", "حسگر ضربان قلب", "شارژ بی‌سیم", "سنسور تشخیص گوش", "اتصال هم‌زمان به دو دستگاه"],
                ["مناسب برای", "کاربران آیفون", "کاربران گلکسی", "همه", "بودجهٔ محدودتر"],
            ],
        ),
        ...tileGallery([
            [liberty, 1, "Soundcore Liberty 5"],
            [pro3, 1, "AirPods Pro 3"],
            [buds, 1, "Galaxy Buds3 Pro"],
        ]),
        h3("AirPods Pro 3 برای کاربر آیفون"),
        p(
            "نسل سوم ایرپاد پرو حسگر ضربان قلب دارد و تمرین را بدون ساعت هوشمند هم ثبت می‌کند. باتری ۱۰ ساعته برای طولانی‌ترین تمرین‌ها هم کافی است و حالت شنیدن صدای محیط، دویدن در خیابان را امن‌تر می‌کند. با اندروید هم وصل می‌شود، اما بیشتر قابلیت‌هایش در کنار آیفون کار می‌کند.",
        ),
        ...card(pro3, "حسگر ضربان قلب، ۱۰ ساعت پخش و IP57؛ برای ورزشکاری که آیفون دارد."),
        h3("Galaxy Buds3 Pro برای کاربر گلکسی"),
        p(
            "برای کسی که گوشی سامسونگ دارد، Buds3 Pro همان کاری را می‌کند که ایرپاد برای آیفون: جفت شدن فوری، تنظیمات کامل در گوشی و جابه‌جایی خودکار میان دستگاه‌ها. گواهی IP57 دارد و قاب شارژش بی‌سیم پر می‌شود.",
        ),
        ...card(buds, "IP57 و حذف نویز فعال؛ هماهنگ با گوشی‌های گلکسی."),
        h3("Soundcore Liberty 5، انتخاب همه‌کاره"),
        p(
            "اگر به اکوسیستم خاصی وابسته نیستید، لیبرتی ۵ انکر بیشترین شارژ این فهرست را دارد: ۱۲ ساعت بدون حذف نویز و تا ۴۸ ساعت با قاب. هر گوشی ۴٫۶ گرم است و ده دقیقه شارژ، چند ساعت پخش می‌دهد؛ همان چیزی که وقتی دیر به باشگاه رسیده‌اید لازم دارید.",
        ),
        ...shot(kit, E.liberty5, null, ""),
        ...card(liberty, "۱۲ ساعت پخش، IP55 و گوشی‌های سبک؛ برای اندروید و آیفون."),
        ...shot(kit, E.runner, null, ""),
        h2("ایرباد یا گردنی؟"),
        p(
            "ایربادها کوچک‌اند، در جیب جا می‌شوند و حذف نویز بهتری دارند، اما اگر شکل گوش شما با سرگوشی‌ها جور نشود، در دویدن جابه‌جا می‌شوند. هدفون گردنی دو گوشی را با یک کابل نرم به هم وصل می‌کند و باتری را در بخش دور گردن جا می‌دهد؛ برای همین باتری بزرگ‌تری دارد و هیچ‌وقت گم نمی‌شود. برای دویدن طولانی و دوچرخه‌سواری، گردنی هنوز انتخاب منطقی‌ای است؛ برای باشگاه و رفت‌وآمد، ایرباد راحت‌تر است.",
        ),
        h2("گزینه‌های اقتصادی"),
        p(
            "برای ورزش لازم نیست گران‌ترین مدل را بخرید. ردمی بادز ۶ اکتیو با گواهی IPX4 و شش ساعت پخش، برای باشگاه کافی است. اگر می‌ترسید ایرباد در حین دویدن از گوش بیفتد، هدفون‌های گردنی راه‌حل قدیمی و مطمئنی‌اند: اگر یک طرف بیفتد، دور گردن می‌ماند. QCY C2 با IPX4 تا ۱۸ ساعت و Soundcore Life U2i انکر با ۲۲ گرم وزن تا ۲۴ ساعت پخش دارند.",
        ),
        ...productGrid(ids(active, c2, u2i, p30i), "ارزان‌تر و همچنان مقاوم", 4),
        callout(
            "tip",
            "تمیز نگه داشتن",
            p(
                "بعد از هر تمرین، هدفون و سرگوشی را با دستمال خشک پاک کنید و قاب را چند دقیقه باز بگذارید تا رطوبت بیرون برود. هدفون خیس را هرگز در قاب شارژ نگذارید.",
            ),
        ),
        h2("پرسش‌های پرتکرار"),
        h3("حذف نویز در خیابان خطرناک نیست؟"),
        p(
            "هست. هنگام دویدن یا دوچرخه‌سواری در شهر، حالت شنیدن صدای محیط را روشن کنید یا از هدفون گردنی با یک گوش آزاد استفاده کنید. حذف نویز را برای باشگاه شلوغ و مسیر مترو نگه دارید.",
        ),
        h3("سرگوشی مناسب را چطور پیدا کنم؟"),
        p(
            "سرگوشی‌های داخل جعبه را یکی‌یکی امتحان کنید. اندازهٔ درست هم صدای بم بهتری می‌دهد و هم ایرباد را در گوش نگه می‌دارد؛ بیشتر شکایت‌ها از افتادن هدفون با یک سایز بزرگ‌تر حل می‌شود.",
        ),
        p("اگر هدفون را برای هدیه می‌خرید، ", a("پیشنهادهای هدیهٔ یلدا", kit.post("yalda-gift-ideas")), " را هم ببینید."),
    ];
}

/**
 * The first hour with a new laptop, written around the one Volta sells: Lenovo's IdeaPad Slim 3
 * ships without an operating system, so the how-to starts with installing Windows.
 */
function laptopSetup(kit: DemoPostKit): PostBlock[] {
    const laptop = kit.find(M.ideapadSlim3);
    const flash = kit.find(M.cruzerBlade64);
    const mouse = kit.find(M.logitechM185);
    const pad = kit.find(M.coolingPad);
    const drive = kit.find(M.myPassport1tb);
    const bag = kit.find(M.laptopBag);
    return [
        p(
            "بسیاری از لپ‌تاپ‌هایی که در ایران فروخته می‌شوند، بدون سیستم‌عامل از جعبه بیرون می‌آیند؛ لپ‌تاپ IdeaPad Slim 3 لنوو که در ولتا موجود است هم همین‌طور است. یعنی ساعت اول با لپ‌تاپ تازه، به‌جای چند کلیک «بعدی»، نصب ویندوز و درایورهاست. این چک‌لیست را قدم‌به‌قدم برای همین وضعیت نوشته‌ایم؛ اگر لپ‌تاپ شما ویندوز نصب‌شده دارد، از قدم سوم شروع کنید.",
        ),
        toc(),
        h2("قدم اول: پیش از روشن کردن"),
        ul(
            "جعبه و فاکتور را نگه دارید؛ برای گارانتی ۱۸ ماهه لازم می‌شوند.",
            "شماره سریال زیر دستگاه را با برچسب جعبه مقایسه کنید.",
            "بدنه، لولا و صفحه را زیر نور ببینید؛ هر ایرادی را همان روز اول گزارش کنید.",
            "شارژر را وصل کنید تا نصب سیستم‌عامل وسط کار قطع نشود.",
        ),
        ...shot(kit, E.laptops, photo(laptop, 1), "لنوو IdeaPad Slim 3 با نمایشگر ۱۵٫۶ اینچی Full HD"),
        h2("قدم دوم: نصب ویندوز ۱۱"),
        p(
            "برای نصب ویندوز یک فلش‌مموری دست‌کم ۸ گیگابایتی لازم دارید. روی یک کامپیوتر دیگر، ابزار رسمی Media Creation Tool مایکروسافت را اجرا کنید تا فلش را به دیسک نصب تبدیل کند. بعد فلش را به لپ‌تاپ تازه بزنید و هنگام روشن شدن، منوی بوت را باز کنید؛ در لپ‌تاپ‌های لنوو معمولاً کلید F12 (گاهی همراه Fn) این کار را می‌کند. از منو، فلش را انتخاب کنید و مراحل نصب را دنبال کنید.",
        ),
        ...card(flash, "فلش ۶۴ گیگابایتی سن‌دیسک؛ برای ساختن دیسک نصب ویندوز کافی است.", "compact"),
        callout(
            "info",
            "حساب مایکروسافت یا حساب محلی؟",
            p(
                "حساب مایکروسافت پشتیبان‌گیری و بازیابی رمز را ساده‌تر می‌کند؛ حساب محلی وابستگی کمتری به اینترنت دارد. هر کدام را انتخاب کردید، یک PIN یا رمز محکم بگذارید.",
            ),
        ),
        h2("قدم سوم: درایورها و به‌روزرسانی"),
        p(
            "پس از اولین ورود، Windows Update بیشتر درایورها را خودش پیدا می‌کند. برای بقیه، به صفحهٔ پشتیبانی لنوو بروید و مدل دقیق (15IRU8) را جست‌وجو کنید، یا برنامهٔ Lenovo Vantage را نصب کنید که درایور و به‌روزرسانی BIOS را یک‌جا مدیریت می‌کند. اگر ترجیح می‌دهید از خط فرمان کار کنید، PowerShell را با دسترسی مدیر باز کنید و برنامه‌های نصب‌شده را یک‌جا به‌روز کنید:",
        ),
        codeBlock("plaintext", "winget upgrade\nwinget upgrade --all --accept-package-agreements"),
        p(
            "دستور ",
            code("winget"),
            " مدیر بستهٔ رسمی ویندوز است و برنامه‌ها را از منبع سازنده نصب و به‌روز می‌کند. پس از آن یک بار دستگاه را دوباره راه‌اندازی کنید.",
        ),
        h2("قدم چهارم: باتری را بشناسید"),
        p(
            "ویندوز گزارش کاملی از باتری می‌سازد: ظرفیت طراحی، ظرفیت فعلی و تاریخچهٔ مصرف. این دستور را در PowerShell بزنید و فایل HTML ساخته‌شده را باز کنید. همین گزارش را چند ماه بعد دوباره بگیرید تا ببینید باتری چقدر افت کرده است:",
        ),
        codeBlock("plaintext", 'powercfg /batteryreport /output "$HOME\\battery-report.html"'),
        p(
            "اگر لپ‌تاپ بیشتر وقت به برق وصل است، در Lenovo Vantage گزینهٔ حفاظت از باتری را روشن کنید تا شارژ پیش از صد درصد متوقف شود.",
        ),
        h2("قدم پنجم: بدانید چه خریده‌اید"),
        p(
            "IdeaPad Slim 3 این نسخه یک لپ‌تاپ درسی و اداری است: پردازندهٔ Core i3-1315U نسل ۱۳ اینتل با ۶ هسته، ۸ گیگابایت رم LPDDR5، حافظهٔ SSD ۲۵۶ گیگابایتی و نمایشگر ۱۵٫۶ اینچی Full HD با روکش مات. وزنش ۱٫۶۲ کیلوگرم است و کیبوردش نور پس‌زمینه ندارد. دو نکته را از همین روز اول بدانید:",
        ),
        ul(
            [
                b("رم قابل ارتقا نیست. "),
                "رم LPDDR5 روی برد لحیم شده است. برای وب‌گردی، آفیس و کلاس آنلاین کافی است، اما برای فتوشاپ سنگین یا بازی ساخته نشده است.",
            ],
            [
                b("نمایشگر TN است. "),
                "زاویهٔ دید آن از نمایشگرهای IPS محدودتر است؛ لپ‌تاپ را روبه‌روی خودتان بگذارید و زاویهٔ صفحه را طوری تنظیم کنید که رنگ‌ها کم‌رنگ دیده نشوند.",
            ],
        ),
        ...card(laptop, "Core i3 نسل ۱۳، رم ۸ گیگ و SSD ۲۵۶ گیگ؛ برای درس، کار اداری و کلاس آنلاین."),
        h2("قدم ششم: امنیت و پشتیبان‌گیری"),
        ol(
            "Windows Security (همان Defender) برای بیشتر کاربران کافی است؛ مطمئن شوید روشن است.",
            "رمزگذاری دستگاه یا BitLocker را فعال کنید و کلید بازیابی را جایی امن نگه دارید.",
            "یک هارد اکسترنال برای پشتیبان‌گیری خودکار با File History تنظیم کنید.",
        ),
        p(
            "بیشتر کسانی که اطلاعاتشان را از دست می‌دهند، می‌خواستند «از هفتهٔ بعد» پشتیبان بگیرند. یک هارد اکسترنال یک ترابایتی کوچک برای پشتیبان‌گیری از یک لپ‌تاپ ۲۵۶ گیگابایتی بیش از کافی است.",
        ),
        ...card(drive, "هارد اکسترنال یک ترابایتی وسترن دیجیتال، ۱۴۱ گرم؛ برای پشتیبان‌گیری خودکار."),
        callout(
            "warning",
            "لپ‌تاپ را روی پتو کار نکنید",
            p(
                "دریچه‌های هوای این لپ‌تاپ زیر بدنه‌اند. روی تخت و پتو بسته می‌شوند و لپ‌تاپ داغ می‌شود و سرعتش افت می‌کند. یک پایهٔ خنک‌کننده یا حتی یک سطح سخت، مشکل را حل می‌کند.",
            ),
        ),
        h2("لوازم جانبی که روز اول به کار می‌آیند"),
        p(
            "ماوس بی‌سیم لاجیتک M185 با یک باتری تا ۱۲ ماه کار می‌کند و برای کار با اکسل از تاچ‌پد راحت‌تر است. پایهٔ خنک‌کننده لپ‌تاپ را بالاتر می‌آورد و هم به گردن کمک می‌کند و هم به جریان هوا. کیف ۱۵٫۶ اینچی هم دقیقاً اندازهٔ این لپ‌تاپ است.",
        ),
        ...productGrid(ids(mouse, pad, bag, drive), "همراه لپ‌تاپ تازه", 4),
        ...image(photo(laptop, 2), "لنوو IdeaPad Slim 3 از نمای کنار", "small"),
        p(
            "اگر در روزهای اول کندی دیدید، معمولاً ویندوز هنوز در حال به‌روزرسانی و نمایه‌سازی فایل‌هاست؛ یکی دو ساعت به برق وصل و روشن بگذاریدش. اگر مشکل ماند، برنامه‌های اجرای خودکار را در Task Manager بررسی کنید یا با پشتیبانی ولتا تماس بگیرید.",
        ),
    ];
}

/** Buying a PS5 Slim (the European disc edition Volta sells, with a second controller) and what to add. */
function ps5Guide(kit: DemoPostKit): PostBlock[] {
    const ps5 = kit.find(M.ps5Slim);
    const pad = kit.find(M.dualSense);
    const dock = kit.find(M.dualSenseDock);
    const fan = kit.find(M.ps5Fan);
    const bag = kit.find(M.ps5Bag);
    const headset = kit.find(M.blackSharkV2X);
    return [
        p(
            "پلی‌استیشن ۵ اسلیم نسخهٔ کوچک‌تر و سبک‌تر PS5 است که سونی در ۲۰۲۳ معرفی کرد؛ همان پردازنده و گرافیک نسخهٔ اول را دارد و همان بازی‌ها را با رزولوشن 4K اجرا می‌کند. نسخه‌ای که در ولتا موجود است، مدل استاندارد دیسک‌خور با ریجن اروپا و حافظهٔ SSD یک ترابایتی است و دو دسته در بسته دارد. در این راهنما می‌گوییم این بسته برای چه کسی مناسب است، چه چیزهایی در کنارش ارزش خرید دارند و کدام لوازم را می‌توانید نخرید.",
        ),
        toc(),
        h2("دیسک‌خور یا دیجیتال؟"),
        p(
            "نسخهٔ دیسک‌خور یعنی می‌توانید بازی را به‌صورت دیسک بخرید، بعد از تمام کردن بفروشید یا با دوستانتان عوض کنید. در ایران که بازار دیسک دست‌دوم فعال است و دانلود بازی‌های ۱۰۰ گیگابایتی با اینترنت معمولی چند روز طول می‌کشد، این مزیت کمی نیست. بازی‌های دیسکی هم معمولاً بعد از نصب، به‌روزرسانی دانلود می‌کنند؛ پس اینترنت پایدار را همچنان لازم دارید.",
        ),
        ...shot(kit, E.ps5VsFat, photo(ps5, 1), "پلی‌استیشن ۵ اسلیم استاندارد"),
        h2("ریجن اروپا در ایران مشکلی ندارد؟"),
        p(
            "نه. بازی‌های PS5 محدودیت منطقه ندارند و دیسک هر منطقه‌ای روی این کنسول اجرا می‌شود. دوشاخهٔ نسخهٔ اروپا هم با پریزهای خانه‌های ایران جور است و برق ۲۲۰ ولت را بدون مبدل می‌پذیرد. تنها چیزی که به منطقه مربوط است، حساب کاربری PlayStation Network است که هنگام راه‌اندازی می‌سازید.",
        ),
        ...card(ps5, "PS5 اسلیم دیسک‌خور با SSD یک ترابایتی و دو دسته در بسته."),
        ...shot(kit, E.dualSense, null, ""),
        h2("چک‌لیست لوازم"),
        table(
            ["وسیله", "به درد چه کسی می‌خورد", "ضروری؟"],
            [
                ["دستهٔ DualSense اضافه", "خانواده‌هایی که سه یا چهار نفره بازی می‌کنند", "نه؛ دو دسته در بسته هست"],
                ["پایهٔ شارژ DualSense سونی", "هر کسی که دو دسته دارد", "بسیار کاربردی"],
                ["هدست باسیم", "بازی آنلاین تیمی و شب‌های خانه", "برای بازی آنلاین، بله"],
                ["فن خنک‌کنندهٔ جانبی", "اتاق‌های گرم و جای کم‌تهویه", "معمولاً نه"],
                ["کیف حمل", "کسی که کنسول را جابه‌جا می‌کند", "فقط برای سفر"],
            ],
        ),
        h3("پایهٔ شارژ: کوچک اما پرکاربرد"),
        p(
            "پایهٔ شارژ رسمی سونی دو دستهٔ DualSense را هم‌زمان شارژ می‌کند و دیگر لازم نیست دسته‌ها را با کابل به درگاه‌های جلوی کنسول وصل کنید. وقتی دو دسته دارید، این همان وسیله‌ای است که بعد از یک هفته می‌گویید چرا زودتر نخریدم.",
        ),
        ...card(dock, "شارژ هم‌زمان دو دسته، بدون اشغال درگاه‌های کنسول.", "compact"),
        h3("هدست: لازم نیست بی‌سیم باشد"),
        p(
            "دستهٔ DualSense جک ۳٫۵ میلی‌متری دارد؛ هر هدست باسیمی را مستقیم به دسته بزنید، صدا و میکروفون کار می‌کنند. ریزر BlackShark V2 X با ۲۴۰ گرم وزن و میکروفون با حذف نویز، برای ساعت‌ها بازی آنلاین راحت است و به شارژ هم نیاز ندارد.",
        ),
        ...card(headset, "هدست باسیم ۲۴۰ گرمی با جک ۳٫۵ میلی‌متری؛ مستقیم به دستهٔ PS5 وصل می‌شود."),
        h3("فن جانبی را بخریم؟"),
        p(
            "PS5 اسلیم سیستم خنک‌کنندهٔ خودش را دارد و در اتاقی با تهویهٔ معمولی، به فن جانبی نیاز ندارد. اگر کنسول در کمد بسته یا اتاقی گرم است، اول جایش را عوض کنید: دست‌کم ده سانتی‌متر فضای خالی پشت و کنار کنسول. فن سه‌فنی Dobe برای اسلیم سه سرعت دارد و در تابستان‌های گرم به کار می‌آید، اما جای تهویهٔ درست را نمی‌گیرد.",
        ),
        ...tileGallery([
            [pad, 1, "DualSense"],
            [dock, 1, "پایهٔ شارژ DualSense"],
            [fan, 1, "فن خنک‌کنندهٔ Dobe برای PS5 اسلیم"],
        ]),
        ...shot(kit, E.ps5Play, null, ""),
        h2("روز اول با کنسول"),
        ol(
            "کنسول را با کابل شبکه به مودم وصل کنید؛ دانلود به‌روزرسانی‌ها با کابل پایدارتر از وای‌فای است.",
            "پیش از هر چیز، به‌روزرسانی سیستم را نصب کنید.",
            "در تنظیمات، حالت استراحت (Rest Mode) را برای شارژ دسته‌ها و دانلود شبانه تنظیم کنید.",
            "برای بچه‌ها، کنترل والدین را از همان روز اول فعال کنید.",
        ),
        callout(
            "tip",
            "دستهٔ PS4 دارید؟",
            p(
                "دستهٔ DualShock 4 روی PS5 فقط برای بازی‌های PS4 کار می‌کند. بازی‌های مخصوص PS5 به DualSense نیاز دارند، چون از لرزش هپتیک و ماشه‌های تطبیقی آن استفاده می‌کنند.",
            ),
        ),
        h2("پرسش‌های پرتکرار"),
        h3("یک ترابایت چند بازی جا می‌دهد؟"),
        p(
            "بخشی از حافظه را سیستم‌عامل برمی‌دارد و بازی‌های بزرگ امروزی هر کدام ده‌ها گیگابایت جا می‌گیرند. در عمل چند بازی بزرگ را هم‌زمان نصب نگه می‌دارید و بقیه را بعد از تمام کردن پاک می‌کنید. نسخهٔ دیسکی بازی هم این مزیت را دارد که نصب دوباره‌اش دانلود کامل نمی‌خواهد.",
        ),
        h3("کیف حمل لازم است؟"),
        p(
            "فقط اگر کنسول را زیاد جابه‌جا می‌کنید. کیف مخملی Velvet برای اسلیم و پرو ساخته شده و کنسول را از خط و ضربه‌های کوچک در مسیر نگه می‌دارد.",
        ),
        ...card(bag, undefined, "compact"),
        ...productGrid(ids(pad, dock, headset, fan), "لوازم پیشنهادی برای PS5 اسلیم", 4),
    ];
}

/** The scheduled festival announcement (dates, delivery and returns), with a few of its featured models. */
function nowruzFestival(kit: DemoPostKit): PostBlock[] {
    const a57 = kit.find(M.galaxyA57);
    const airpods = kit.find(M.airpods4);
    const speaker = kit.find(M.jblCharge6);
    const watch = kit.find(M.galaxyWatch8);
    return [
        p(
            "جشنوارهٔ نوروزی ولتا امسال هم برمی‌گردد. در این نوشته همهٔ چیزهایی را که پیش از خرید عید باید بدانید یک‌جا آورده‌ایم: زمان جشنواره، آخرین روز ارسال پیش از تحویل سال، بسته‌بندی هدیه و مهلت تمدیدشدهٔ بازگشت کالا.",
        ),
        h2("زمان جشنواره"),
        p(
            "جشنواره از ",
            b("۲۰ اسفند"),
            " شروع می‌شود و تا ",
            b("۱۰ فروردین"),
            " ادامه دارد. پیشنهادهای ویژهٔ هر روز ساعت ۱۰ صبح در صفحهٔ پیشنهادها قرار می‌گیرند و تعدادشان محدود است. برای کالاهایی که در نظر دارید، از همین حالا در صفحهٔ محصول «اطلاع از تخفیف» را روشن کنید تا با شروع پیشنهاد پیامک بگیرید.",
        ),
        callout(
            "info",
            "ارسال در روزهای تعطیل",
            p(
                "سفارش‌هایی که تا ۲۵ اسفند ثبت شوند، پیش از تحویل سال به دستتان می‌رسند. از ۲۶ اسفند تا ۴ فروردین، ارسال در تهران ادامه دارد، اما ارسال به شهرهای دیگر پس از تعطیلات انجام می‌شود.",
            ),
        ),
        h2("پرسش‌های عیدی ما"),
        p(
            "هر سال پرتکرارترین خریدهای عید چهار دسته‌اند: گوشی تازه برای خودمان، هدفون برای جوان‌ترها، اسپیکر برای دورهمی‌ها و ساعت هوشمند برای کسی که همه‌چیز دارد. چند مدلی که امسال در جشنواره داریم:",
        ),
        ...shot(kit, E.a57Cameras, null, ""),
        ...productGrid(ids(a57, airpods, speaker, watch), "در جشنوارهٔ نوروزی", 4),
        h2("پیش از جشنواره چه کنیم؟"),
        p(
            "روزهای جشنواره پیشنهادها سریع تمام می‌شوند و فرصت مقایسهٔ دقیق نیست. پیش از ۲۰ اسفند فهرستتان را آماده کنید: مدل دقیق، حافظه و رنگی که می‌خواهید. اگر دنبال گوشی هستید، مشخصات را از همین حالا با هم مقایسه کنید تا روز تخفیف فقط دکمهٔ خرید را بزنید. نشانی و اطلاعات حساب کاربری‌تان را هم به‌روز کنید تا پرداخت وسط شلوغی روزهای آخر اسفند معطل نماند.",
        ),
        h2("شیوه‌های پرداخت"),
        p(
            "در جشنواره همهٔ درگاه‌های بانکی فعال‌اند. برای خریدهای بزرگ، پیش از پرداخت سقف خرید روزانهٔ کارتتان را بررسی کنید تا پرداخت وسط کار قطع نشود. اگر پرداخت ناموفق بود و مبلغ از حسابتان کسر شد، بانک آن را حداکثر تا ۷۲ ساعت برمی‌گرداند و سفارش شما هم تا آن زمان در سبد خرید می‌ماند.",
        ),
        h2("هدیهٔ عید"),
        p(
            "برای سفارش‌هایی که هدیه‌اند، گزینهٔ «بسته‌بندی هدیه» را در سبد خرید انتخاب کنید. فاکتور قیمت‌دار داخل بسته گذاشته نمی‌شود و کارت تبریک دست‌نویس هم رایگان است.",
        ),
        h2("بازگشت کالا"),
        p(
            "مهلت بازگشت کالاهای خریداری‌شده در جشنواره تا ",
            b("۲۰ فروردین"),
            " تمدید شده است تا هدیه‌هایی که رنگ یا مدلشان مناسب نبود، بدون عجله عوض شوند. کالا باید سالم و در بسته‌بندی اصلی باشد.",
        ),
        ul(
            "گوشی و لپ‌تاپ: در صورت باز نشدن پلمب، بازگشت کامل.",
            "هدفون و لوازم جانبی: تعویض با مدل دیگر یا بازگشت وجه.",
            "کالای معیوب: طبق گارانتی، در هر زمان.",
        ),
        h2("پرسش‌های پرتکرار"),
        h3("می‌شود تخفیف جشنواره را با کد تخفیف جمع کرد؟"),
        p("کدهای تخفیف روی کالاهای جشنواره اعمال نمی‌شوند، مگر اینکه در متن کد صریحاً آمده باشد."),
        h3("اگر قیمت بعد از خرید پایین‌تر آمد چه؟"),
        p("اگر قیمت همان کالا در طول جشنواره پایین‌تر آمد، با پشتیبانی تماس بگیرید تا مابه‌التفاوت به کیف پول ولتای شما برگردد."),
        h3("کالای جشنواره گارانتی دارد؟"),
        p("بله. همهٔ کالاهای جشنواره همان کالاهای همیشگی فروشگاه‌اند، با همان گارانتی و همان خدمات پس از فروش."),
        p(
            "اگر دنبال گوشی هستید، پیش از جشنواره ",
            a("راهنمای خرید گوشی میان‌رده", kit.post("phone-buying-guide-1405")),
            " را بخوانید تا روز تخفیف مردد نمانید.",
        ),
        ...button("دیدن پیشنهادهای ویژه", { v: 1, kind: "deals" }),
        p("سال نو پیشاپیش مبارک."),
    ];
}

/** The unfinished smartwatch review (a draft). */
function smartwatchDraft(kit: DemoPostKit): PostBlock[] {
    const watch8 = kit.find(M.galaxyWatch8);
    const classic = kit.find(M.galaxyWatch8Classic);
    const se3 = kit.find(M.appleWatchSe3);
    const s11 = kit.find(M.appleWatchS11);
    return [
        p(
            "ساعت هوشمند پیش از هر چیز به گوشی شما بستگی دارد: اپل واچ فقط با آیفون کار می‌کند و گلکسی واچ با گوشی‌های اندرویدی. در این بررسی چهار ساعت پرفروش ولتا را از نظر عمر باتری، راحتی بند و دقت حسگرها در استفادهٔ روزمره کنار هم می‌گذاریم.",
        ),
        h2("چه چیزی را بررسی می‌کنیم؟"),
        ul(
            "گلکسی واچ ۸ (۴۴ میلی‌متری، بدنهٔ آلومینیوم، ۳۴ گرم) و نسخهٔ کلاسیک با بدنهٔ فولادی و قاب چرخان.",
            "اپل واچ SE 3 (۴۰ میلی‌متری، ۲۶ گرم) و سری ۱۱ (۴۶ میلی‌متری).",
            "عمر باتری در یک هفتهٔ کاری واقعی، با اعلان‌ها و یک تمرین روزانه.",
            "ثبت خواب و ضربان قلب در مقایسه با یک کمربند قلبی.",
        ),
        callout("info", "یادداشت نویسنده", p("نتیجهٔ آزمون باتری و عکس‌های بند هنوز اضافه نشده‌اند.")),
        ...shot(kit, E.watchModels, null, ""),
        ...productGrid(ids(watch8, classic, se3, s11), "ساعت‌هایی که بررسی می‌کنیم", 4),
    ];
}

/** Yalda gift ideas by budget and person; the second version adds the later delivery note and a watch. */
function yaldaGifts(kit: DemoPostKit, updated: boolean): PostBlock[] {
    const speaker = kit.find(M.jblCharge6);
    const bank = kit.find(M.qcy10k);
    const cable = kit.find(M.ankerCable);
    const budsCore = kit.find(M.budsCore);
    const airpods = kit.find(M.airpods4);
    const redmiBuds = kit.find(M.redmiBuds6Active);
    const watch = kit.find(M.galaxyWatch8);
    const blocks: PostBlock[] = [
        p(
            "شب یلدا بهانهٔ خوبی است برای اینکه به عزیزانمان بگوییم به یادشان هستیم. هدیهٔ خوب لازم نیست گران باشد؛ کافی است به کار بیاید و هر بار که از آن استفاده می‌شود، یادآور شما باشد. تیم ولتا برای چند نوع گیرنده و چند بودجه پیشنهاد آماده کرده است؛ همه از کالاهایی که همین حالا در انبار داریم.",
        ),
        toc("پیشنهادها"),
        h2("هدیه‌های کوچک که همه لازم دارند"),
        p(
            "کابل خوب و پاوربانک جیبی چیزهایی‌اند که همه لازم دارند و کمتر کسی برای خودش می‌خرد. پاوربانک ۱۰ هزار QCY با ۲۵۰ گرم وزن در جیب کاپشن جا می‌شود و با خروجی ۲۲٫۵ وات، گوشی را سریع شارژ می‌کند. کابل USB-C انکر با روکش کنفی هم از آن هدیه‌هایی است که سال‌ها دوام می‌آورد و هر بار که شارژر را وصل می‌کنند، یادشان می‌آید چه کسی داده است.",
        ),
        ...productGrid(ids(bank, cable), "کوچک و کاربردی", 2),
        h2("برای اهل موسیقی"),
        p(
            "هدفون بی‌سیم محبوب‌ترین هدیهٔ یلدای هر سال است. اگر گیرنده گوشی سامسونگ دارد، Galaxy Buds Core با حذف نویز فعال و تا ۳۵ ساعت پخش (با قاب و حذف نویز خاموش) انتخاب مطمئنی است. برای کاربر آیفون، AirPods 4 نسخهٔ دارای حذف نویز هماهنگ‌ترین گزینه است. اگر بودجه محدودتر است، ردمی بادز ۶ اکتیو با گواهی IPX4 برای هر گوشی‌ای مناسب است.",
        ),
        ...card(budsCore, "برای کاربران گلکسی: حذف نویز فعال و باتری طولانی."),
        ...card(airpods, "برای کاربران آیفون: حذف نویز، شارژ بی‌سیم قاب و جفت شدن فوری."),
        ...card(redmiBuds, undefined, "compact"),
        h2("برای دورهمی‌های خانوادگی"),
        p(
            "اسپیکر بلوتوثی JBL Charge 6 هدیه‌ای است که در خود شب یلدا هم به کار می‌آید: بدنهٔ مقاوم، صدای بلند برای یک اتاق پر از مهمان و حمل آسان به سفر و پیک‌نیک. وزنش حدود ۱٫۳ کیلوگرم است، پس بیشتر یک اسپیکر خانه و سفر است تا جیبی.",
        ),
        ...shot(kit, E.charge6, photo(speaker, 1), "اسپیکر JBL Charge 6"),
        ...card(speaker, "صدای بلند برای مهمانی و بدنهٔ مقاوم برای سفر."),
        h2("برای دانشجوها"),
        p(
            "دانشجو بیشتر از همه به شارژ و صدا نیاز دارد: پاوربانکی که یک روز کامل کلاس و کتابخانه را دوام بیاورد و هدفونی که در سالن مطالعه سروصدای اطراف را کم کند. ترکیب پاوربانک ۱۰ هزار QCY و یک ایرباد با حذف نویز، هدیه‌ای است که هر روز استفاده می‌شود و از بودجهٔ یک گوشی تازه خیلی کمتر است. اگر می‌دانید گیرنده لپ‌تاپ دارد، یک ماوس بی‌سیم ساده هم کار با جزوه و اکسل را راحت‌تر می‌کند.",
        ),
        h2("برای گیمرها"),
        p(
            "اگر گیرندهٔ هدیه پلی‌استیشن ۵ دارد، لازم نیست دنبال بازی تازه بگردید و نگران باشید که آن را قبلاً بازی کرده یا نه. پایهٔ شارژ رسمی دستهٔ DualSense یا یک هدست باسیم که مستقیم به جک دسته وصل می‌شود، هدیه‌هایی‌اند که هر گیمری استفاده می‌کند. فهرست کامل را در ",
            a("راهنمای خرید PS5 اسلیم", kit.post("ps5-slim-buying-guide")),
            " آورده‌ایم.",
        ),
        h2("برای پدر و مادرها"),
        p(
            "برای پدر و مادرها، سادگی از همه‌چیز مهم‌تر است. یک شارژر و کابل خوب کنار تخت که دیگر لازم نباشد دنبالش بگردند، یا اسپیکری که با یک دکمه به گوشی وصل شود. اگر گوشی تازه هدیه می‌دهید، تنظیم اولیه، انتقال مخاطبان و نصب پیام‌رسان‌ها را هم خودتان انجام دهید؛ این بخش از هدیه گاهی از خود گوشی ارزشمندتر است. برای انتقال اطلاعات از گوشی قدیمی، ",
            a("چک‌لیست پشتیبان‌گیری ولتا", kit.post("phone-backup-before-selling")),
            " را دنبال کنید.",
        ),
        h2("چند نکته برای انتخاب هدیه"),
        ol(
            "بپرسید گیرندهٔ هدیه آیفون دارد یا اندروید؛ ایرپاد و گلکسی بادز هر کدام کنار گوشی هم‌برند خودشان کامل‌ترند.",
            "رنگ را از نزدیکانش بپرسید، نه از خودش؛ غافلگیری را خراب نکنید.",
            "فاکتور را نگه دارید تا اگر لازم شد، هدیه بدون دردسر عوض شود.",
        ),
        hr(),
        ...shot(kit, E.yaldaCard, null, ""),
        h2("بسته‌بندی و ارسال"),
        p(
            "در سبد خرید گزینهٔ «بسته‌بندی هدیه» را انتخاب کنید تا سفارش با کاغذ کادو و بدون فاکتور قیمت‌دار ارسال شود. سفارش‌هایی که تا ساعت ۱۲ روز ۲۹ آذر ثبت شوند، در تهران پیش از شب یلدا تحویل داده می‌شوند.",
        ),
    ];
    if (!updated) return blocks;
    return [
        ...blocks,
        callout(
            "info",
            "به‌روزرسانی",
            p(
                "به درخواست شما، ارسال پیش از یلدا به کرج، اصفهان و شیراز هم اضافه شد؛ برای این شهرها سفارش را تا ۲۸ آذر ثبت کنید.",
            ),
        ),
        h2("برای کسی که همه‌چیز دارد"),
        p(
            "ساعت هوشمند هدیهٔ بزرگ‌تری است و بهتر است با هماهنگی گیرنده انتخاب شود، چون به گوشی‌اش بستگی دارد. گلکسی واچ ۸ برای کاربران اندروید، با بدنهٔ آلومینیومی ۳۴ گرمی در نسخهٔ ۴۴ میلی‌متری، هم برای ورزش مناسب است و هم برای استفادهٔ روزمره.",
        ),
        ...card(watch, "هدیه‌ای که هر روز به مچ است؛ برای کاربران اندروید."),
    ];
}

/** Power banks by capacity, compared on the three models' own pages, with the rule of thumb for flights. */
function powerbankComparison(kit: DemoPostKit, updated: boolean): PostBlock[] {
    const small = kit.find(M.qcy10k);
    const medium = kit.find(M.qcy20k);
    const large = kit.find(M.anker25k);
    const cabled = kit.find(M.xiaomi33w);
    const blocks: PostBlock[] = [
        p(
            "پاوربانک ۱۰ هزار میلی‌آمپرساعتی سبک است و در جیب جا می‌شود؛ مدل ۲۰ هزار دو برابر انرژی دارد اما سنگین‌تر است و مدل‌های ۲۵ هزار به بالا حتی لپ‌تاپ را هم شارژ می‌کنند. کدام به کار شما می‌آید؟ جواب به این بستگی دارد که روزتان چقدر طول می‌کشد و چه چیزهایی را با خودتان می‌برید. سه پاوربانک ولتا را که هر کدام نمایندهٔ یکی از این گروه‌هاست، با مشخصات صفحهٔ محصولشان کنار هم گذاشته‌ایم.",
        ),
        toc(),
        h2("در یک نگاه"),
        table(
            ["مشخصه", "QCY PB10D", "QCY PB20A", "Anker A1695"],
            [
                ["ظرفیت اسمی", "۱۰٬۰۰۰ mAh", "۲۰٬۰۰۰ mAh", "۲۵٬۰۰۰ mAh"],
                ["انرژی تقریبی", "حدود ۳۶ Wh", "حدود ۷۲ Wh", "حدود ۹۰ Wh"],
                ["بیشترین توان یک درگاه", "۲۲٫۵ وات", "۴۵ وات", "۱۰۰ وات"],
                ["خروجی‌ها", "USB-A و USB-C", "USB-A و USB-C", "چهار درگاه، با دو کابل USB-C"],
                ["ورودی", "USB-C", "USB-C", "USB-C"],
                ["وزن", "۲۵۰ گرم", "۳۷۰ گرم", "۵۹۵ گرم"],
                ["نمایش شارژ", "-", "درصدی", "LED"],
            ],
        ),
        p("انرژی را با ضرب ظرفیت در ولتاژ اسمی سلول (حدود ۳٫۶ ولت) حساب کرده‌ایم؛ همین عدد است که برای پرواز اهمیت دارد."),
        ...shot(kit, E.powerbankSizes, null, ""),
        h2("چند بار گوشی را پر می‌کند؟"),
        p(
            "عدد روی جعبه همهٔ ماجرا نیست؛ بخشی از انرژی در تبدیل ولتاژ و گرما هدر می‌رود و در عمل حدود دو سوم ظرفیت اسمی به گوشی می‌رسد. پس یک پاوربانک ۱۰ هزار، گوشی‌ای با باتری ۵۰۰۰ میلی‌آمپرساعتی مثل گلکسی A56 را کمی بیش از یک بار پر می‌کند و مدل ۲۰ هزار، حدود دو تا سه بار.",
        ),
        h2("۱۰ هزار: همراه هر روز"),
        p(
            "اگر بیشتر روز در شهر هستید و فقط می‌خواهید گوشی تا شب دوام بیاورد، QCY PB10D کافی است. ۲۵۰ گرم وزن دارد، با خروجی ۲۲٫۵ وات گوشی را سریع شارژ می‌کند و هم USB-C دارد و هم USB-A برای هدفون یا ساعت.",
        ),
        ...card(small, "۱۰ هزار و ۲۵۰ گرم؛ برای رفت‌وآمد روزانه."),
        h2("۲۰ هزار: برای سفر و روزهای طولانی"),
        p(
            "برای سفر چندروزه یا روزهایی که چند وسیله را با هم شارژ می‌کنید، ظرفیت بیشتر ارزش ۱۲۰ گرم وزن اضافه را دارد. QCY PB20A با خروجی ۴۵ وات، گلکسی‌های ۴۵ واتی را با سرعت کامل شارژ می‌کند، درصد شارژ را دقیق نشان می‌دهد و طبق مشخصاتش با یک آداپتور ۳۰ واتی حدود یک ساعت و نیم پر می‌شود.",
        ),
        ...card(medium, "۲۰ هزار و ۴۵ وات؛ برای سفر و شارژ سریع گلکسی‌ها."),
        h2("توان خروجی را با گوشی‌تان جور کنید"),
        p(
            "ظرفیت می‌گوید چند بار گوشی را پر می‌کند و توان خروجی می‌گوید با چه سرعتی. پاوربانکی که فقط ۱۰ وات خروجی دارد، گوشی ۴۵ واتی را چند برابر کندتر از شارژر دیواری پر می‌کند. برای آیفون ۱۷ پرو مکس که ۳۰ وات می‌گیرد، هر سه مدل این مقایسه به سرعت کامل نزدیک‌اند؛ برای گلکسی‌های ۴۵ واتی، QCY PB20A و انکر A1695 سرعت کامل را می‌دهند و PB10D با ۲۲٫۵ وات کمی کندتر است. پاوربانک را هم با همان شارژر و کابل گوشی پر کنید؛ هر سه ورودی USB-C دارند.",
        ),
        h2("۲۵ هزار و ۱۰۰ وات: وقتی لپ‌تاپ هم دارید"),
        p(
            "انکر A1695 یک ایستگاه شارژ همراه است: چهار درگاه، بیشترین توان ۱۰۰ وات از یک درگاه و دو کابل USB-C در بسته. با این توان، لپ‌تاپ‌هایی که از USB-C شارژ می‌شوند را هم پر می‌کند. هزینه‌اش وزن است: ۵۹۵ گرم، تقریباً اندازهٔ یک بطری آب.",
        ),
        ...image(photo(large, 1), "پاوربانک ۲۵ هزار انکر با دو کابل USB-C", "medium"),
        ...card(large, "۱۰۰ وات و چهار درگاه؛ برای گوشی، تبلت و لپ‌تاپ در سفر."),
        callout(
            "warning",
            "پاوربانک در هواپیما",
            p(
                "پاوربانک را فقط در کیف دستی ببرید، نه در چمدانی که تحویل می‌دهید. بیشتر ایرلاین‌ها پاوربانک تا ۱۰۰ وات‌ساعت را بدون مجوز می‌پذیرند؛ هر سه مدل این مقایسه زیر این سقف‌اند. پیش از سفر، قوانین ایرلاین خودتان را هم ببینید.",
            ),
        ),
        ...shot(kit, E.powerStation, null, ""),
        h2("نگهداری درست، عمر بیشتر"),
        p(
            "پاوربانک را کاملاً خالی نگه ندارید؛ اگر چند هفته از آن استفاده نمی‌کنید، تا حدود نیمه شارژش کنید و در جای خنک بگذارید. در ماشین زیر آفتاب جا نگذاریدش و اگر هنگام شارژ بیش از حد داغ شد یا بدنه‌اش باد کرد، دیگر از آن استفاده نکنید.",
        ),
        h2("جمع‌بندی"),
        p(
            "برای بیشتر آدم‌ها مدل ۱۰ هزار انتخاب درست‌تری است، چون همیشه همراهشان می‌ماند؛ پاوربانک سنگینی که در خانه جا بماند به کاری نمی‌آید. اگر زیاد سفر می‌کنید، ۲۰ هزار و اگر لپ‌تاپ را هم باید شارژ کنید، انکر ۲۵ هزار را بگیرید. برای شارژ خود پاوربانک هم ",
            a("راهنمای انتخاب شارژر", kit.post("how-to-choose-a-charger")),
            " به کارتان می‌آید.",
        ),
    ];
    if (!updated) return blocks;
    return [
        ...blocks,
        callout(
            "info",
            "به‌روزرسانی",
            p(
                "چند نفر پرسیده بودند پاوربانکی هست که کابل جداگانه نخواهد. پاوربانک ۲۰ هزار و ۳۳ واتی شیائومی کابل USB-C سرخود دارد و یک درگاه USB-A هم برای وسیلهٔ دوم.",
            ),
        ),
        ...card(cabled, "کابل USB-C سرخود و ۳۳ وات؛ بدون کابل اضافه در کیف.", "compact"),
    ];
}

/** The shop's same-day delivery announcement (its byline is the shop itself). */
function sameDayDelivery(kit: DemoPostKit): PostBlock[] {
    const charger = kit.find(M.samsung25w);
    const cable = kit.find(M.ankerCable);
    const bank = kit.find(M.qcy10k);
    return [
        p(
            "از امروز سفارش‌هایی که در تهران تا ساعت ۱۴ ثبت شوند، همان روز تحویل داده می‌شوند. این خدمت برای همهٔ کالاهای موجود در انبار تهران فعال است و هزینه‌اش با ارسال عادی یکی است.",
        ),
        h2("چرا این کار را کردیم؟"),
        p(
            "در یک سال گذشته پرتکرارترین پرسشی که پشتیبانی ولتا شنید این بود: «اگر الان سفارش بدهم، کی می‌رسد؟» خیلی از خریدهای ما فوری‌اند: شارژری که در سفر جا مانده، گوشی‌ای که صبح از دست افتاده و صفحه‌اش شکسته، یا هدیه‌ای که باید همان شب برسد. برای همین انبار تهران را بزرگ‌تر کردیم، ساعت کار بسته‌بندی را تا عصر بردیم و با یک شبکهٔ پیک محلی قرارداد بستیم تا سفارش‌های ظهر، پیش از شب به دستتان برسد.",
        ),
        h2("چطور کار می‌کند؟"),
        p(
            "در صفحهٔ پرداخت، اگر نشانی شما در محدودهٔ ارسال همان‌روزه باشد، گزینهٔ «امروز» را کنار بازه‌های زمانی می‌بینید. پیک ولتا پیش از رسیدن با شما تماس می‌گیرد و می‌توانید هنگام تحویل، کالا را باز کنید و ببینید.",
        ),
        h2("کدام محله‌ها؟"),
        p(
            "در این مرحله همهٔ مناطق ۲۲گانهٔ تهران پوشش داده می‌شوند. ارسال همان‌روزه به کرج و پردیس از ماه آینده اضافه می‌شود و خبرش را همین‌جا در مجلهٔ ولتا می‌دهیم. برای شهرهای دیگر هم در حال بررسی انبارهای منطقه‌ای هستیم.",
        ),
        callout("info", "جمعه‌ها و تعطیلات", p("ارسال همان‌روزه در روزهای تعطیل فعال نیست؛ سفارش‌های جمعه، شنبه صبح ارسال می‌شوند.")),
        h2("بسته‌بندی و تحویل امن"),
        p(
            "سرعت نباید به قیمت سلامت کالا تمام شود. سفارش‌های همان‌روزه همان بسته‌بندی سفارش‌های عادی را دارند: جعبهٔ اصلی پلمب‌شده، لایهٔ ضربه‌گیر و برچسب «شکستنی» برای گوشی و لپ‌تاپ. پیک‌ها کالای گران‌قیمت را فقط به خود گیرنده یا کسی که هنگام سفارش معرفی کرده‌اید تحویل می‌دهند و برای سفارش‌های بالای یک سقف مشخص، کد تأیید پیامکی می‌پرسند تا بسته به دست اشتباهی نرسد.",
        ),
        h2("سفارشم کجاست؟"),
        p(
            "از لحظه‌ای که سفارش بسته‌بندی می‌شود، در صفحهٔ «سفارش‌های من» وضعیتش را می‌بینید: آماده‌سازی، تحویل به پیک و در راه. وقتی پیک حرکت کرد، پیامکی با نام و شمارهٔ او برایتان می‌فرستیم و می‌توانید مستقیم با خودش هماهنگ کنید که کالا را به نگهبانی ساختمان یا همسایه بسپارد.",
        ),
        p(
            "اگر تا ساعت ۲۱ سفارش به دستتان نرسید، با پشتیبانی تماس بگیرید. در هفته‌های اول این خدمت، هر سفارشی که دیرتر از وعده برسد، کد تخفیف خرید بعدی را می‌گیرد؛ این‌طوری خودمان را به قولی که داده‌ایم پایبند نگه می‌داریم.",
        ),
        h2("پرسش‌های پرتکرار"),
        h3("هزینهٔ ارسال همان‌روزه چقدر است؟"),
        p(
            "هیچ هزینهٔ اضافه‌ای ندارد. هزینهٔ ارسال همان است که برای ارسال عادی در سبد خرید می‌بینید و اگر سفارش شما ارسال رایگان دارد، ارسال همان‌روزه هم رایگان است.",
        ),
        h3("اگر خانه نباشم چه می‌شود؟"),
        p(
            "پیک پیش از حرکت با شما تماس می‌گیرد. اگر در دسترس نباشید، یک بار دیگر تا ساعت ۲۱ همان روز تلاش می‌کند و در غیر این صورت، سفارش فردا صبح دوباره ارسال می‌شود. می‌توانید هنگام سفارش نشانی محل کار را هم بدهید.",
        ),
        h3("همهٔ کالاها شامل این خدمت می‌شوند؟"),
        p(
            "هر کالایی که در صفحه‌اش برچسب «موجود در انبار تهران» دارد، همان‌روزه ارسال می‌شود. اگر سبد شما ترکیبی باشد، در صفحهٔ پرداخت زمان هر بخش را جدا می‌بینید.",
        ),
        h3("می‌توانم سفارش را هنگام تحویل باز کنم؟"),
        p(
            "بله. پیش از امضای رسید، بسته را باز کنید و سالم بودن کالا را ببینید. اگر مشکلی بود، همان‌جا آن را به پیک برگردانید تا هزینه‌اش بی‌درنگ به حسابتان بازگردد.",
        ),
        h2("همان چیزهایی که بیشتر فوری سفارش داده می‌شوند"),
        p(
            "در هفته‌های آزمایشی این خدمت، بیشترین سفارش‌های فوری شارژر، کابل و پاوربانک بود؛ همان چیزهایی که تا گم نشوند، کسی به فکرشان نیست.",
        ),
        ...productGrid(ids(charger, cable, bank), "پرسفارش‌ترین‌های فوری", 3),
        p(
            "اگر گوشی تازه می‌خرید و عجله دارید، ",
            a("راهنمای خرید گوشی میان‌رده", kit.post("phone-buying-guide-1405")),
            " را بخوانید تا همان امروز با خیال راحت سفارش بدهید.",
        ),
    ];
}

/** Backing up and wiping a phone before selling it, with the one dialer code every phone answers (*#06#). */
function phoneBackup(kit: DemoPostKit): PostBlock[] {
    const iphone = kit.find(M.iphone17);
    const flash = kit.find(M.dualDriveGo128);
    const drive = kit.find(M.myPassport1tb);
    const lightning = kit.find(M.lightningCable);
    return [
        p(
            "پیش از فروش یا تعویض گوشی، مهم‌ترین کار پشتیبان‌گیری است؛ عکس‌ها، مخاطبان و گفتگوهایی که یک بار از دست بروند، دیگر برنمی‌گردند. خوشبختانه این کار امروز ساده‌تر از همیشه است و کمتر از یک ساعت وقت می‌گیرد. این چک‌لیست را به ترتیب انجام دهید.",
        ),
        toc(),
        h2("۱. شناسهٔ گوشی را یادداشت کنید"),
        p("این کد را در صفحهٔ شماره‌گیر هر گوشی‌ای، آیفون یا اندروید، بزنید تا شناسهٔ IMEI نمایش داده شود:"),
        codeBlock(null, "*#06#"),
        p(
            "از صفحه عکس بگیرید و جایی نگه دارید. اگر بعدها لازم شد ثابت کنید گوشی را فروخته‌اید، یا خریدار بخواهد وضعیت رجیستری را در سامانهٔ همتا بررسی کند، همین شماره به کار می‌آید.",
        ),
        h2("۲. عکس‌ها و ویدیوها"),
        p(
            "عکس‌ها بیشترین حجم را دارند. اگر فضای ابری کافی ندارید، آن‌ها را به لپ‌تاپ یا هارد اکسترنال منتقل کنید و یک نسخهٔ دوم هم جای دیگری نگه دارید؛ یک نسخه هیچ‌وقت کافی نیست. فلش‌های دوسر USB-C و USB-A راه سریع‌تری‌اند: مستقیم به گوشی وصل می‌شوند و بعد به هر کامپیوتری.",
        ),
        ...card(flash, "فلش ۱۲۸ گیگابایتی سن‌دیسک با دو سر USB-C و USB-A؛ مستقیم از گوشی به لپ‌تاپ.", "compact"),
        ...card(drive, "هارد اکسترنال یک ترابایتی؛ برای نسخهٔ دوم عکس‌ها و ویدیوها.", "compact"),
        h2("۳. مخاطبان و پیام‌رسان‌ها"),
        p(
            "مخاطبان را با حساب گوگل یا اپل همگام کنید تا در گوشی تازه خودبه‌خود برگردند. هر پیام‌رسان پشتیبان‌گیری خودش را دارد؛ پیش از پاک کردن گوشی، در تنظیمات هر کدام یک پشتیبان تازه بگیرید و مطمئن شوید رمز حساب و شمارهٔ تأیید دومرحله‌ای را به یاد دارید.",
        ),
        h2("۴. برنامه‌های بانکی و رمز پویا"),
        p(
            "برنامه‌های رمز یک‌بارمصرف به گوشی گره خورده‌اند. پیش از تعویض، آن‌ها را به گوشی تازه منتقل کنید یا در برنامهٔ بانک غیرفعالشان کنید؛ وگرنه ممکن است چند روز به حساب خودتان دسترسی نداشته باشید. برنامه‌های احراز هویت دومرحله‌ای مثل Google Authenticator هم گزینهٔ انتقال حساب دارند؛ پیش از پاک کردن، از آن استفاده کنید.",
        ),
        callout(
            "warning",
            "پیش از فروش، از حساب‌ها خارج شوید",
            p(
                "پیش از بازنشانی کارخانه‌ای، از حساب گوگل یا Apple ID خارج شوید و در آیفون «Find My» را خاموش کنید. وگرنه قفل فعال‌سازی، گوشی را برای خریدار بعدی غیرقابل‌استفاده می‌کند.",
            ),
        ),
        h2("۵. راه‌اندازی گوشی تازه"),
        p(
            "در مراحل اولیهٔ راه‌اندازی، با همان حساب گوگل یا اپل وارد شوید و بازگردانی از پشتیبان را انتخاب کنید. اگر گوشی قدیمی هنوز در دسترس است، انتقال مستقیم سریع‌تر است: آیفون به آیفون با «شروع سریع» و گلکسی به گلکسی با Smart Switch، که با کابل یا بی‌سیم برنامه‌ها، تنظیمات و حتی صفحهٔ اصلی را همان‌طور که بود برمی‌گرداند.",
        ),
        p(
            "اگر از آیفون‌های قدیمی‌تر با درگاه لایتنینگ به آیفون ۱۷ مهاجرت می‌کنید، برای انتقال باسیم یک کابل لایتنینگ به USB-C لازم دارید؛ گوشی تازه درگاه USB-C دارد.",
        ),
        ...image(photo(iphone, 1), "آیفون ۱۷ با درگاه USB-C", "medium"),
        ...card(lightning, "کابل لایتنینگ به USB-C؛ برای انتقال باسیم از آیفون قدیمی به آیفون تازه.", "compact"),
        p(
            "بعد از بازگردانی، یکی‌یکی پیام‌رسان‌ها، برنامه‌های بانکی و رمز پویا را باز کنید و مطمئن شوید درست کار می‌کنند. تا وقتی همه‌چیز را در گوشی تازه نیازموده‌اید، گوشی قدیمی را پاک نکنید؛ یکی دو روز صبر ارزش آرامش خیالش را دارد.",
        ),
        h2("فضای ابری یا هارد؟"),
        p(
            "هر دو، اگر می‌توانید. فضای ابری گوگل یا iCloud همگام‌سازی خودکار دارد و اگر گوشی گم شود هم عکس‌ها می‌مانند، اما فضای رایگانش محدود است و آپلود چند ده گیگابایت عکس با اینترنت معمولی ساعت‌ها طول می‌کشد. هارد اکسترنال یک بار هزینه دارد، سریع است و به اینترنت وابسته نیست، اما باید یادتان بماند که مرتب به‌روزش کنید. قاعدهٔ ساده‌ای که ما در ولتا توصیه می‌کنیم: یک نسخه روی گوشی، یک نسخه روی هارد و اگر شد، یک نسخه در فضای ابری.",
        ),
        h2("۶. پیش از تحویل به خریدار"),
        p(
            "گوشی را تمیز کنید، محافظ صفحه‌ای را که خط افتاده عوض کنید و جعبه، کابل و فاکتور خرید را اگر دارید کنارش بگذارید؛ همین جزئیات قیمت فروش را بالا می‌برند. از وضعیت سلامت باتری در تنظیمات هم عکس بگیرید تا خریدار بداند گوشی چقدر کار کرده است.",
        ),
        ...shot(kit, E.galaxyPair, null, ""),
        h2("۷. بازنشانی"),
        p(
            "وقتی از پشتیبان‌ها مطمئن شدید، گوشی را به تنظیمات کارخانه برگردانید و سیم‌کارت و کارت حافظه را بیرون بیاورید. حالا گوشی برای فروش آماده است. اگر گوشی تازه را از ولتا می‌خرید، ",
            a("راهنمای خرید گوشی میان‌رده", kit.post("phone-buying-guide-1405")),
            " یا ",
            a("مقایسهٔ آیفون ۱۷ پرو مکس و گلکسی S26 اولترا", kit.post("iphone-17-pro-max-vs-galaxy-s26-ultra")),
            " را ببینید.",
        ),
        ...card(iphone, "آیفون ۱۷ با تراشهٔ A19 و صفحهٔ ۶٫۳ اینچی ۱۲۰ هرتز."),
    ];
}

/** Volta's demo posts, in the order they are written (link targets are found by slug, any order). */
export const VOLTA_POSTS: DemoPostSpec[] = [
    {
        slug: "phone-buying-guide-1405",
        title: "راهنمای خرید گوشی میان‌رده در ۱۴۰۵: گلکسی A56، ردمی نوت ۱۵ پرو یا پوکو X7 پرو؟",
        excerpt:
            "سه گوشی میان‌رده‌ای که بیشترین سؤال را درباره‌شان می‌شنویم، با مشخصات واقعی همان نسخه‌هایی که در ولتا موجودند: پردازنده، باتری، مقاومت بدنه، دوربین و اینکه هر کدام برای چه کسی است.",
        seoTitle: "راهنمای خرید گوشی میان‌رده ۱۴۰۵: Galaxy A56، Redmi Note 15 Pro، Poco X7 Pro | ولتا",
        seoDescription:
            "مقایسهٔ گلکسی A56، ردمی نوت ۱۵ پرو 5G و پوکو X7 پرو: تراشه، صفحه، دوربین، باتری، شارژ و مقاومت IP، با گزینه‌های بالاتر و پایین‌تر.",
        focusKeyword: "خرید گوشی میان‌رده",
        categories: ["buying-guide-mobile", "buying-guide"],
        tags: ["samsung", "battery"],
        author: "owner",
        state: "published",
        days: 3,
        pinned: true,
        cover: cover(M.galaxyA56, "phone", E.a56Hand),
        body: phoneGuide,
    },
    {
        slug: "iphone-17-pro-max-vs-galaxy-s26-ultra",
        title: "آیفون ۱۷ پرو مکس یا گلکسی S26 اولترا؟ مقایسهٔ بی‌تعارف",
        excerpt:
            "دوربین، زوم، فیلم‌برداری، باتری، قلم و نکته‌هایی که فقط در ایران مهم‌اند؛ دو پرچم‌دار ویترین ولتا را کنار هم گذاشتیم تا بگوییم هر کدام برای چه کسی است.",
        seoDescription:
            "مقایسهٔ آیفون ۱۷ پرو مکس و گلکسی S26 اولترا: تراشه، صفحه، دوربین و زوم، ویدیو، باتری و شارژ، سیم‌کارت و eSIM.",
        focusKeyword: "آیفون یا سامسونگ",
        categories: ["comparison", "buying-guide-mobile"],
        tags: ["iphone", "samsung"],
        author: "staff",
        state: "published",
        days: 10,
        cover: cover(M.iphone17ProMax, "iphone", E.flagshipPair),
        body: flagshipComparison,
    },
    {
        slug: "phone-battery-tips",
        title: "شارژ گوشی تا شب دوام بیاورد: تنظیم‌ها و عادت‌هایی که واقعاً اثر دارند",
        excerpt:
            "اول ببینید چه چیزی شارژ را می‌خورد، بعد هفت تنظیم برای شارژ بیشتر در طول روز و سه عادت برای عمر بیشتر باتری؛ به‌اضافهٔ سه باور غلط که بهتر است کنار بگذارید.",
        seoDescription:
            "ترفندهای افزایش شارژ باتری گوشی و حفظ سلامت آن: تنظیمات اندروید و آیفون، سقف ۸۰ درصد و کدهای بررسی باتری.",
        focusKeyword: "شارژ باتری گوشی",
        categories: ["how-to"],
        tags: ["battery", "charger"],
        author: "owner",
        state: "published",
        days: 20,
        cover: cover(M.pocoX8Pro, "phone", E.batteryArt),
        body: batteryTips,
    },
    {
        slug: "how-to-choose-a-charger",
        title: "چطور شارژر مناسب گوشی را انتخاب کنیم؟ وات، PD و PPS به زبان ساده",
        excerpt:
            "گوشی شما چند وات می‌گیرد، PD و PPS یعنی چه و کابل چه نقشی دارد؛ با مقایسهٔ پنج شارژر اپل، انکر و سامسونگ که در ولتا موجودند.",
        seoTitle: "راهنمای انتخاب شارژر گوشی: وات، PD و PPS | ولتا",
        seoDescription: "راهنمای انتخاب شارژر گوشی: توان شارژ هر گوشی، استانداردهای PD، PPS و QC، کابل ۵ آمپری و شارژرهای GaN.",
        focusKeyword: "خرید شارژر",
        categories: ["buying-guide", "how-to"],
        tags: ["charger"],
        author: "staff",
        state: "published",
        days: 25,
        cover: cover(M.anker45w, "charger", E.chargers),
        body: chargerGuide,
    },
    {
        slug: "best-wireless-sport-headphones",
        title: "هدفون بی‌سیم برای ورزش: از ایرپاد پرو ۳ تا هدفون‌های گردنی",
        excerpt:
            "هدفون ورزشی باید در گوش بماند، عرق را تحمل کند و وسط تمرین خاموش نشود. رتبهٔ IP، باتری و حذف نویز هفت مدل ولتا را کنار هم گذاشته‌ایم.",
        seoDescription:
            "راهنمای خرید هدفون بی‌سیم ورزشی: رتبهٔ IP، عمر باتری، حذف نویز و مقایسهٔ AirPods Pro 3، Galaxy Buds3 Pro و Soundcore.",
        focusKeyword: "هدفون ورزشی",
        categories: ["buying-guide"],
        tags: ["headphones"],
        author: "owner",
        state: "published",
        days: 15,
        cover: cover(M.liberty5, "headphone", E.sportEarbuds),
        body: sportHeadphones,
    },
    {
        slug: "new-laptop-setup",
        title: "لپ‌تاپ بدون سیستم‌عامل خریدید؟ راه‌اندازی قدم‌به‌قدم در ساعت اول",
        excerpt:
            "نصب ویندوز ۱۱ از فلش، درایورها، گزارش باتری، امنیت و پشتیبان‌گیری؛ چک‌لیست ساعت اول با لپ‌تاپ تازه، نوشته‌شده روی IdeaPad Slim 3 لنوو.",
        seoDescription: "راه‌اندازی لپ‌تاپ نو بدون سیستم‌عامل: نصب ویندوز ۱۱، درایورهای لنوو، winget، گزارش باتری و پشتیبان‌گیری.",
        focusKeyword: "راه اندازی لپ تاپ",
        categories: ["how-to", "buying-guide-laptop"],
        tags: [],
        author: "staff",
        state: "published",
        days: 30,
        cover: cover(M.ideapadSlim3, "laptop", E.lenovoDesk),
        body: laptopSetup,
    },
    {
        slug: "volta-nowruz-festival",
        title: "جشنوارهٔ نوروزی ولتا: آنچه باید بدانید",
        excerpt:
            "زمان جشنوارهٔ نوروزی، آخرین روز ارسال پیش از تحویل سال، بسته‌بندی هدیه و مهلت تمدیدشدهٔ بازگشت کالا؛ هر آنچه پیش از خرید عید باید بدانید.",
        seoDescription: "همه‌چیز دربارهٔ جشنوارهٔ نوروزی ولتا: زمان‌بندی، ارسال پیش از عید و شرایط بازگشت کالا.",
        categories: ["store-news"],
        tags: ["nowruz"],
        author: "owner",
        state: "scheduled",
        days: 7,
        cover: cover(M.galaxyA57, "phone", E.a57Board),
        body: nowruzFestival,
    },
    {
        slug: "ps5-slim-buying-guide",
        title: "پلی‌استیشن ۵ اسلیم بخریم؟ هر آنچه پیش از خرید و در روز اول لازم دارید",
        excerpt:
            "نسخهٔ دیسک‌خور یا دیجیتال، ریجن اروپا در ایران، کدام لوازم ارزش خرید دارند و کدام را می‌توانید نخرید؛ راهنمای PS5 اسلیم با دو دسته.",
        seoDescription: "راهنمای خرید PS5 اسلیم: نسخهٔ دیسک‌خور، ریجن اروپا، پایهٔ شارژ DualSense، هدست و فن خنک‌کننده.",
        focusKeyword: "خرید پلی استیشن ۵",
        categories: ["buying-guide"],
        tags: ["gaming"],
        author: "staff",
        state: "published",
        days: 7,
        cover: cover(M.ps5Slim, "gaming", E.ps5Desk),
        body: ps5Guide,
    },
    {
        slug: "smartwatch-review",
        title: "پیش‌نویس: گلکسی واچ ۸ یا اپل واچ؟",
        excerpt:
            "عمر باتری، دقت حسگرها و سازگاری با گوشی؛ بررسی چهار ساعت هوشمند پرفروش ولتا از نگاه کسانی که چند هفته هر روز به مچ بسته‌اندشان.",
        seoDescription: "بررسی گلکسی واچ ۸ و اپل واچ SE 3 و سری ۱۱ از نظر باتری، حسگرها و سازگاری.",
        categories: ["comparison"],
        tags: [],
        author: "staff",
        state: "draft",
        days: 0,
        cover: cover(M.galaxyWatch8, "watch", E.watchWrist),
        body: smartwatchDraft,
    },
    {
        slug: "yalda-gift-ideas",
        title: "پیشنهادهای ولتا برای هدیهٔ شب یلدا",
        excerpt:
            "از پاوربانک جیبی و کابل خوب تا هدفون، اسپیکر برای دورهمی و ساعت هوشمند؛ هدیه‌های کاربردی برای چند نوع گیرنده، با بسته‌بندی هدیه و ارسال پیش از یلدا.",
        seoDescription: "ایده‌های هدیهٔ یلدا از ولتا: پاوربانک، هدفون، اسپیکر JBL و ساعت هوشمند، با ارسال پیش از شب یلدا.",
        focusKeyword: "هدیه یلدا",
        categories: ["store-news", "buying-guide"],
        tags: ["yalda", "headphones", "charger"],
        author: "owner",
        state: "published",
        days: 12,
        cover: cover(M.jblCharge6, "headphone", E.yaldaGift),
        body: (kit) => yaldaGifts(kit, true),
        earlier: (kit) => yaldaGifts(kit, false),
    },
    {
        slug: "powerbank-10000-vs-20000",
        title: "پاوربانک ۱۰ هزار، ۲۰ هزار یا ۲۵ هزار میلی‌آمپر؟",
        excerpt:
            "سه پاوربانک ولتا، سه اندازه: چند بار گوشی را پر می‌کنند، چقدر وزن دارند، کدام لپ‌تاپ را هم شارژ می‌کند و کدام را می‌شود به هواپیما برد.",
        seoDescription: "مقایسهٔ پاوربانک ۱۰ هزار، ۲۰ هزار و ۲۵ هزار میلی‌آمپر: توان خروجی، وزن، تعداد شارژ و قانون پرواز.",
        focusKeyword: "خرید پاوربانک",
        categories: ["comparison"],
        tags: ["battery", "charger", "powerbank"],
        author: "staff",
        state: "published",
        days: 18,
        cover: cover(M.qcy20k, "powerbank", E.powerbanks),
        body: (kit) => powerbankComparison(kit, true),
        earlier: (kit) => powerbankComparison(kit, false),
    },
    {
        slug: "same-day-delivery-tehran",
        title: "ارسال همان‌روزه در تهران، از امروز",
        excerpt:
            "سفارش امروز، تحویل همین امروز: ولتا در هر ۲۲ منطقهٔ تهران همان روز به در خانه می‌آورد، بی‌هزینهٔ اضافه. ساعت پایان ثبت سفارش، تعطیلات و برنامهٔ کرج و پردیس را بخوانید.",
        seoDescription: "ارسال همان‌روزه ولتا در تهران: سفارش تا ساعت ۱۴، تحویل همان روز، با هزینهٔ ارسال عادی.",
        categories: ["store-news"],
        tags: [],
        author: "owner",
        byline: "shop",
        state: "published",
        days: 2,
        cover: cover(M.samsung25w, "charger", E.courier),
        body: sameDayDelivery,
    },
    {
        slug: "phone-backup-before-selling",
        title: "پیش از فروش گوشی، از همه‌چیز پشتیبان بگیرید",
        excerpt:
            "شناسهٔ IMEI، عکس‌ها، مخاطبان، پیام‌رسان‌ها و رمز پویای بانک؛ چک‌لیست هفت‌مرحله‌ای پشتیبان‌گیری و پاک کردن امن گوشی پیش از فروش، تا هیچ چیز مهمی جا نماند و خریدار هم قفل نشود.",
        seoDescription: "چک‌لیست پشتیبان‌گیری پیش از فروش گوشی: IMEI، عکس‌ها، مخاطبان، پیام‌رسان‌ها، رمز پویا و بازنشانی امن.",
        focusKeyword: "پشتیبان گیری گوشی",
        categories: ["how-to"],
        tags: ["iphone", "samsung"],
        author: "owner",
        state: "published",
        days: 5,
        cover: cover(M.iphone17, "iphone", E.eraseIphone),
        body: phoneBackup,
    },
];
