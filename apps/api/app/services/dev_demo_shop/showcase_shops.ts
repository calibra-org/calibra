import type { DemoShopPreset, DemoShopQuality, DemoShopRoot } from "#services/dev_demo_shop/shops";

/**
 * LOCAL-DEV ONLY. One full demo shop per kind of shop the signup offers (`SHOP_KINDS`; the digital one is
 * `electro`): 200 products each over a real menu, held to {@link DemoShopQuality}. They are looked at and
 * approved here before anything is taken from them for a new shop's samples.
 */

type Palette = DemoShopPreset["palette"];

/** A light palette around one hue; only the accent is saturated. */
function palette(hue: number, accent: string): Palette {
    return {
        background: `oklch(99% 0.004 ${hue})`,
        foreground: `oklch(20% 0.025 ${hue})`,
        muted: `oklch(96% 0.01 ${hue})`,
        mutedForeground: `oklch(48% 0.02 ${hue})`,
        border: `oklch(90% 0.012 ${hue})`,
        accent,
        accentForeground: "oklch(99% 0 0)",
    };
}

type RootTuple = [code: string, titleEn: string, weight: number, icon: string, titleFa?: string];

/** The roots of one top-level menu entry. */
function under(group: NonNullable<DemoShopRoot["group"]>, roots: RootTuple[]): DemoShopRoot[] {
    return roots.map(([code, titleEn, weight, icon, titleFa]) => ({ code, titleEn, weight, icon, titleFa, group }));
}

/** Never in a demo shop: underwear, children's clothes, medical and tobacco goods, replicas, bundles and services. */
const EXCLUDE =
    /موتور ساعت|شمش|ساچمه|چاقو(?:ی)? (?:سفری|تاشو|شکاری|جیبی|ضامن|کوه)|عقربه|پارافین|لامپ خواب|قطعه|طرح (?:استار ?باکس|آدیداس)|ساقه|لباس زیر|سوتین|شورت|مایو|بیکینی|لباس خواب|نوزاد|بچگانه|پسرانه|دخترانه|کاندوم|جنسی|زناشویی|سیگار|تنباکو|قلیان|دخانیات|فندک|الکلی|طرح برند|های ?کپی|کارکرده|استوک|غیر ?اصل|تعمیر|یدکی|عمده|کارت هدیه/;

const QUALITY: DemoShopQuality = {
    minImages: 3,
    minRating: 70,
    exclude: EXCLUDE,
    cleanMainPhoto: true,
    maxPerLine: 2,
    skipCheapest: 0.4,
};

function shop(
    preset: Pick<DemoShopPreset, "slug" | "department" | "name" | "tagline" | "about" | "palette" | "roots"> &
        Partial<Pick<DemoShopPreset, "source" | "quality" | "rejected">>,
): DemoShopPreset {
    return {
        source: "digikala",
        ownerEmail: `admin@${preset.slug}.raayti.dev`,
        provision: true,
        quality: QUALITY,
        ownReviews: true,
        ...preset,
    };
}

const g = (code: string, titleFa: string, titleEn: string, icon: string) => ({ code: `g-${code}`, titleFa, titleEn, icon });

export const SHOWCASE_SHOPS: DemoShopPreset[] = [
    shop({
        slug: "avan",
        source: "digistyle",
        department: "apparel",
        name: { fa: "آوان", en: "Avan" },
        tagline: { fa: "استایلی که مال خودت است", en: "Style that is your own" },
        about: {
            fa: "آوان فروشگاه مد و پوشاک زنانه و مردانه است: لباس، کفش، کیف و اکسسوری، با راهنمای سایز و تعویض آسان.",
            en: "Avan sells women's and men's clothing, shoes, bags and accessories, with size help and easy exchanges.",
        },
        palette: palette(10, "oklch(42% 0.14 15)"),
        quality: { ...QUALITY, cleanMainPhoto: false, minRating: 60 },
        roots: [
            ...under(g("women-clothes", "لباس زنانه", "Women's Clothing", "shirt"), [
                ["women-coat-", "Women's Coats", 9, "shirt"],
                ["women-shirt", "Women's Shirts & Blouses", 9, "shirt"],
                ["women-tee-shirts", "Women's T-Shirts", 7, "shirt"],
                ["women-hoodies-collection", "Women's Hoodies", 6, "shirt"],
                ["women-clothing", "More Women's Clothing", 16, "shirt", "سایر لباس‌های زنانه"],
            ]),
            ...under(g("men-clothes", "لباس مردانه", "Men's Clothing", "shirt"), [
                ["men-shirts", "Men's Shirts", 8, "shirt"],
                ["men-tee-shirts", "Men's T-Shirts", 7, "shirt"],
                ["men-knitwear", "Men's Knitwear", 6, "shirt"],
                ["men-jeans", "Men's Jeans", 7, "shirt"],
                ["men-warm-jacket", "Men's Jackets", 6, "shirt"],
                ["men-polo-shirt", "Men's Polo Shirts", 5, "shirt"],
            ]),
            ...under(g("shoes", "کفش", "Shoes", "footprints"), [
                ["casual-shoes-for-women", "Women's Casual Shoes", 7, "footprints"],
                ["women-heeled-shoes", "Women's Heels", 6, "footprints"],
                ["women-sport-shoes-", "Women's Sneakers", 6, "footprints"],
                ["casual-shoes-for-men", "Men's Casual Shoes", 7, "footprints"],
                ["men-formal-shoes", "Men's Formal Shoes", 6, "footprints"],
                ["men-ankle-boots", "Men's Boots", 5, "footprints"],
            ]),
            ...under(g("bags", "کیف", "Bags", "shopping-bag"), [
                ["women-bags", "Women's Bags", 10, "shopping-bag"],
                ["men-bags", "Men's Bags", 5, "briefcase"],
                ["uni-bags", "Backpacks", 5, "backpack"],
                ["uni-wallets-bags", "Wallets", 4, "wallet"],
            ]),
            ...under(g("fashion-accessories", "اکسسوری", "Accessories", "glasses"), [
                ["uni-eyewear", "Sunglasses", 7, "glasses"],
                ["women-analouge-watches", "Women's Watches", 6, "watch"],
                ["men-analouge-watches", "Men's Watches", 6, "watch"],
                ["men-belts", "Belts", 4, "briefcase"],
            ]),
        ],
    }),
    shop({
        slug: "rozha",
        department: "personal-appliance",
        name: { fa: "روژا", en: "Rozha" },
        tagline: { fa: "زیبایی، هر روز و ساده", en: "Everyday beauty, made simple" },
        about: {
            fa: "روژا فروشگاه آرایشی و مراقبتی است: مراقبت پوست و مو، آرایش، عطر و ابزار آرایشی، اصل و با تاریخ مصرف معتبر.",
            en: "Rozha sells skin and hair care, make-up, fragrance and beauty tools, authentic and in date.",
        },
        palette: palette(350, "oklch(56% 0.17 0)"),
        rejected: [10479648, 9700139],
        quality: { ...QUALITY, plainTopCorners: true },
        roots: [
            ...under(g("skin", "مراقبت پوست", "Skin Care", "droplets"), [
                ["skin-serum", "Serums", 10, "droplets"],
                ["moisturizing-cream", "Moisturisers", 10, "droplets"],
                ["sunscreen-cream", "Sunscreen", 8, "sun"],
                ["facial-cleanser-&-face-wash", "Cleansers", 8, "droplets"],
                ["face-toner", "Toners", 5, "droplets"],
                ["eye-cream-1", "Eye Creams", 5, "eye"],
            ]),
            ...under(g("makeup", "آرایش", "Make-up", "brush"), [
                ["lip-stick", "Lipsticks", 11, "heart"],
                ["foundation", "Foundation", 8, "brush"],
                ["blush", "Blush", 6, "brush"],
                ["mascara", "Mascara", 7, "eye"],
                ["eyeshadow", "Eyeshadow", 7, "palette"],
                ["eye-liner", "Eyeliner", 5, "pencil"],
                ["nail-care", "Nails", 6, "hand"],
            ]),
            ...under(g("fragrance", "عطر", "Fragrance", "spray-can"), [
                ["women-perfume", "Women's Perfume", 12, "spray-can"],
                ["perfume", "Men's Perfume", 12, "spray-can"],
                ["body-splash", "Body Mists", 6, "spray-can"],
            ]),
            ...under(g("hair-body", "مو و بدن", "Hair & Body", "scissors"), [
                ["hair-shampoo", "Shampoo", 8, "scissors"],
                ["hair-oil", "Hair Oils", 6, "droplets"],
                ["body-oil-and-lotion", "Body Lotions", 7, "droplets"],
                ["soap", "Soaps", 5, "soap-dispenser-droplet"],
                ["lip-cream", "Lip Balms", 5, "heart"],
            ]),
            ...under(g("beauty-tools", "ابزار آرایشی", "Beauty Tools", "sparkles"), [
                ["makeup-brush", "Make-up Brushes", 7, "brush"],
                ["makeup-mirrors", "Mirrors", 4, "circle"],
                ["brush", "Hair Brushes", 5, "sparkles"],
            ]),
        ],
    }),
    shop({
        slug: "khaneno",
        department: "home-and-kitchen",
        name: { fa: "خانهٔ نو", en: "Khaneh No" },
        tagline: { fa: "خانه‌ای که دوستش دارید", en: "A home you love" },
        about: {
            fa: "خانهٔ نو همه چیز خانه را یک‌جا دارد: دکور و روشنایی، ظرف‌های آشپزخانه و پذیرایی، خواب و حمام.",
            en: "Khaneh No has the whole home in one place: decor and lighting, kitchen and tableware, bed and bath.",
        },
        palette: palette(130, "oklch(48% 0.1 135)"),
        rejected: [
            16000300, 17532956, 18764340, 18711607, 4202873, 9979349, 8247892, 10349732, 15431583, 6565367, 7989529, 17479341,
            13906178, 4446948, 6352215, 6091453, 4334349, 16198398, 13696777, 9726162, 10011864, 330843, 15723592,
        ],
        roots: [
            ...under(g("decor", "دکوراسیون", "Decor", "flower-2"), [
                ["flower-pot", "Vases & Pots", 11, "flower-2"],
                ["clocks", "Wall Clocks", 9, "clock"],
                ["desk-clock", "Table Clocks", 5, "alarm-clock"],
                ["ha-photo-frame", "Photo Frames", 6, "image"],
                ["candle", "Candles", 8, "flame"],
                ["candlestick", "Candle Holders", 6, "flame"],
                ["decorative-fruit-flowers", "Decorative Flowers", 5, "flower"],
            ]),
            ...under(g("lighting", "روشنایی", "Lighting", "lamp"), [
                ["decorativelamp", "Table & Night Lamps", 12, "lamp"],
                ["light", "Desk Lamps", 7, "lamp-desk"],
            ]),
            ...under(g("cookware", "پخت‌وپز", "Cookware", "cooking-pot"), [
                ["cooking-dishes", "Pots & Pans", 14, "cooking-pot"],
                ["cooking-tools", "Kitchen Tools", 9, "utensils"],
                ["kettlteapot", "Kettles", 7, "coffee"],
                ["teapot", "Teapots", 5, "coffee"],
            ]),
            ...under(g("serving-g", "سرو و پذیرایی", "Tableware", "utensils"), [
                ["mug", "Mugs", 10, "coffee"],
                ["cupandmug", "Glasses & Cups", 9, "cup-soda"],
                ["bowl", "Bowls", 7, "soup"],
                ["spoonforkknifeset", "Cutlery", 7, "utensils"],
            ]),
            ...under(g("bed-bath", "خواب و حمام", "Bed & Bath", "bed"), [
                ["towel", "Towels", 9, "bath"],
                ["blankets", "Blankets", 8, "bed"],
                ["pillowscover", "Pillowcases", 5, "bed"],
                ["sofa-shawl", "Sofa Throws", 6, "sofa"],
                ["clothbasket", "Laundry Baskets", 5, "shopping-basket"],
            ]),
        ],
    }),
    shop({
        slug: "banooch",
        department: "food-beverage",
        name: { fa: "بنوچ", en: "Banooch" },
        tagline: { fa: "طعم‌های خوب، تازه به دستتان می‌رسد", en: "Good flavours, delivered fresh" },
        about: {
            fa: "بنوچ فروشگاه خوراکی است: آجیل و خشکبار، عسل و صبحانه، قهوه و چای، شکلات و شیرینی، تازه و با بسته‌بندی سالم.",
            en: "Banooch sells nuts and dried fruit, honey and breakfast, coffee and tea, chocolate and sweets, fresh and well packed.",
        },
        palette: palette(65, "oklch(60% 0.15 50)"),
        rejected: [3353054, 5888949],
        quality: { ...QUALITY, minImages: 2, plainTopCorners: true },
        roots: [
            ...under(g("nuts-g", "آجیل و خشکبار", "Nuts & Dried Fruit", "nut"), [
                ["pistachio", "Pistachios", 9, "nut"],
                ["almond", "Almonds", 7, "nut"],
                ["walnut", "Walnuts", 6, "nut"],
                ["cashew", "Cashews", 6, "nut"],
                ["nuts", "Mixed Nuts", 9, "nut", "آجیل مخلوط و مغزها"],
                ["raisins", "Raisins", 5, "grape"],
                ["dried-fruits-nuts", "Dried Fruit & Dates", 10, "cherry", "میوهٔ خشک و خرما"],
            ]),
            ...under(g("breakfast-g", "صبحانه", "Breakfast", "egg-fried"), [
                ["honey", "Honey", 12, "droplets"],
                ["halva-arde-sesame", "Halva & Tahini", 8, "cookie"],
                ["homemade-jam", "Jams", 7, "cherry"],
            ]),
            ...under(g("coffee-g", "قهوه", "Coffee", "coffee"), [
                ["coffee-bean", "Coffee Beans", 11, "bean"],
                ["espresso-coffee", "Espresso", 9, "coffee"],
                ["coffee", "More Coffee", 9, "coffee", "سایر قهوه‌ها"],
            ]),
            ...under(g("tea-g", "چای و دمنوش", "Tea", "leaf"), [
                ["black-tea", "Black Tea", 9, "leaf"],
                ["green-tea", "Green Tea", 6, "leaf"],
                ["black-tea-bag", "Tea Bags", 6, "leaf"],
                ["herbal-tea", "Herbal Teas", 9, "leaf"],
            ]),
            ...under(g("sweets", "شکلات و شیرینی", "Chocolate & Sweets", "candy"), [
                ["dark-chocolate", "Dark Chocolate", 9, "candy"],
                ["chocolates", "Chocolates", 11, "candy"],
                ["cookies", "Cakes & Cookies", 8, "cookie"],
                ["biscuits-wafers", "Biscuits & Wafers", 8, "cookie"],
                ["gaz-sohan-polaki", "Gaz & Sohan", 9, "gift"],
            ]),
            ...under(g("spices", "زعفران و ادویه", "Saffron & Spices", "flower"), [
                ["seasoning-spices", "Saffron & Spices", 9, "flower"],
            ]),
        ],
    }),
    shop({
        slug: "zarnab",
        department: "gold-silver",
        name: { fa: "زرناب", en: "Zarnab" },
        tagline: { fa: "طلایی برای لحظه‌های ماندگار", en: "Gold for moments that last" },
        about: {
            fa: "زرناب فروشگاه طلا و نقره است: انگشتر، گردنبند، دستبند، گوشواره و نیم‌ست، با فاکتور رسمی و وزن دقیق.",
            en: "Zarnab sells gold and silver rings, necklaces, bracelets, earrings and sets, with a proper invoice and exact weight.",
        },
        palette: palette(160, "oklch(42% 0.09 165)"),
        quality: { ...QUALITY, minImages: 2, minRating: 0, maxPerLine: 200, leadWithin: 1 },
        rejected: [21961725, 21995063, 21938982, 9846216, 2029765, 20167625, 22371779, 11697654],
        roots: [
            ...under(g("gold", "طلای زنانه", "Women's Gold", "gem"), [
                ["women-gold-ring", "Gold Rings", 22, "gem"],
                ["women-gold-necklace", "Gold Necklaces", 18, "gem"],
                ["women-gold-pendants", "Gold Pendants", 16, "gem"],
                ["women-gold-earrings", "Gold Earrings", 20, "gem"],
                ["women-gold-bracelet", "Gold Bracelets", 18, "gem"],
                ["women-gold-bangle", "Gold Bangles", 10, "gem"],
                ["women-gold-chain", "Gold Chains", 8, "gem"],
                ["women-gold-anklet", "Gold Anklets", 6, "gem"],
                ["women-gold-jewelry-sets", "Gold Sets", 12, "gem"],
            ]),
            ...under(g("silver", "نقرهٔ زنانه", "Women's Silver", "sparkles"), [
                ["women-silver-ring", "Silver Rings", 14, "sparkles"],
                ["women-silver-earrings", "Silver Earrings", 12, "sparkles"],
                ["women-silver-bracelet", "Silver Bracelets", 12, "sparkles"],
                ["women-silver-jewelry-sets", "Silver Sets", 10, "sparkles"],
            ]),
            ...under(g("men", "مردانه", "Men", "gem"), [
                ["men-gold-jewelry", "Men's Gold", 8, "gem"],
                ["men-silver-jewelry", "Men's Silver", 14, "sparkles"],
            ]),
        ],
    }),
    shop({
        slug: "honarkade",
        department: "handicraft",
        name: { fa: "هنرکده", en: "Honarkadeh" },
        tagline: { fa: "ساختهٔ دست، با دل", en: "Made by hand, with heart" },
        about: {
            fa: "هنرکده فروشگاه صنایع‌دستی ایرانی است: سفال و میناکاری، گلیم و گبه، چوب و حصیر، خاتم، مس و بافتنی.",
            en: "Honarkadeh sells Iranian handicraft: pottery and enamel, kilims and gabbeh, wood and wicker, khatam, copper and textiles.",
        },
        palette: palette(255, "oklch(46% 0.13 255)"),
        quality: { ...QUALITY, minRating: 0 },
        rejected: [20897055, 8057448, 22431197],
        roots: [
            ...under(g("pottery", "سفال و سرامیک", "Pottery", "amphora"), [
                ["clay-and-ceramic", "Pottery & Ceramics", 22, "amphora"],
                ["rural-dishes", "Traditional Dishes", 14, "soup"],
                ["rural-flower-pot", "Handmade Vases", 12, "flower-2"],
            ]),
            ...under(g("metal", "مس، مینا و فیروزه", "Copper & Enamel", "gem"), [
                ["enamels", "Enamel", 14, "gem"],
                ["copper-products", "Copper", 14, "cooking-pot"],
                ["turquoise-tattoo", "Turquoise Inlay", 10, "gem"],
            ]),
            ...under(g("wood", "چوب، خاتم و حصیر", "Wood & Wicker", "tree-pine"), [
                ["inlay", "Khatam", 12, "grid-3x3"],
                ["woodturning", "Woodturning", 10, "tree-pine"],
                ["mat-weaving", "Wicker", 14, "shopping-basket"],
                ["rural-chess", "Chess & Backgammon", 6, "dices"],
            ]),
            ...under(g("textiles", "بافته‌ها", "Textiles", "layers"), [
                ["rural-carpets-and-rugs", "Kilims & Gabbeh", 20, "layers"],
                ["knitwear", "Woven Wall Hangings", 12, "layers"],
                ["rural-cushion", "Cushions", 12, "sofa"],
                ["traditional-tablecloth-and-under-plate", "Tablecloths", 14, "layers"],
            ]),
            ...under(g("handmade-decor", "دکور دست‌ساز", "Handmade Decor", "lamp"), [
                ["rural-sculpture", "Figures", 8, "palette"],
                ["tableau", "Wall Art", 8, "image"],
                ["rural-mirror", "Mirrors", 6, "circle"],
                ["rural-bedside-lamp-and-table-lamp", "Lamps", 8, "lamp"],
            ]),
        ],
    }),
    shop({
        slug: "hamechiz",
        department: "general",
        name: { fa: "همه‌چیز", en: "Hamechiz" },
        tagline: { fa: "هر چه لازم دارید، یک‌جا", en: "Everything you need, in one place" },
        about: {
            fa: "همه‌چیز فروشگاهی برای خرید روزمره است: خانه، هدیه، گجت، سرگرمی، سفر و اکسسوری.",
            en: "Hamechiz is a shop for everyday buys: home, gifts, gadgets, games, travel and accessories.",
        },
        palette: palette(295, "oklch(52% 0.19 295)"),
        rejected: [
            18140995, 3452295, 2665166, 20218470, 393941, 11928355, 11927088, 12005062, 10504102, 12068244, 14150938, 15431583,
            3289817, 4960423, 2395562, 17479341,
        ],
        roots: [
            ...under(g("gifts", "هدیه", "Gifts", "gift"), [
                ["musical-globe-and-box", "Music Boxes", 7, "eighth-notes"],
                ["doll", "Soft Toys", 8, "gift"],
                ["key-holder", "Key Rings", 6, "key-round"],
                ["candle", "Candles", 7, "flame"],
            ]),
            ...under(g("gadgets", "گجت", "Gadgets", "headphones"), [
                ["headphone", "Headphones", 11, "headphones"],
                ["speaker", "Speakers", 9, "speaker"],
                ["power-bank", "Power Banks", 8, "battery-charging"],
                ["smart-watch", "Smartwatches", 8, "watch"],
                ["instant-camera", "Instant Cameras", 5, "camera"],
            ]),
            ...under(g("home-g", "خانه", "Home", "house"), [
                ["mug", "Mugs", 9, "coffee"],
                ["decorativelamp", "Lamps", 9, "lamp"],
                ["flower-pot", "Vases", 8, "flower-2"],
                ["blankets", "Blankets", 6, "bed"],
                ["kitchen-weighing-scale", "Kitchen Scales", 4, "scale"],
            ]),
            ...under(g("fun", "سرگرمی و نوشت‌افزار", "Games & Stationery", "puzzle"), [
                ["intellectual-game", "Board Games", 12, "dices"],
                ["puzzle", "Puzzles", 9, "puzzle"],
                ["notebook", "Notebooks", 8, "notebook"],
                ["color-pencil", "Coloured Pencils", 6, "pencil"],
            ]),
            ...under(g("travel", "سفر", "Travel", "backpack"), [
                ["bag-and-backpack", "Travel Bags", 10, "backpack"],
                ["umbrella-1", "Umbrellas", 5, "umbrella"],
                ["flashlight", "Torches", 6, "flashlight"],
                ["camping-accessories", "Camping", 10, "tent"],
            ]),
            ...under(g("wear", "اکسسوری", "Accessories", "glasses"), [
                ["unisex-eyewear", "Sunglasses", 8, "glasses"],
                ["uni-watches", "Watches", 8, "watch"],
                ["uni-wallets-bags", "Wallets & Bags", 8, "wallet"],
            ]),
        ],
    }),
];
